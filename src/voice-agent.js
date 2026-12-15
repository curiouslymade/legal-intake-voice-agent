import Anthropic from "@anthropic-ai/sdk";
import { callContext, VOICE_SYSTEM_PROMPT } from "./prompts.js";

const FALLBACK_LINE = "Sorry, I'm having a little trouble at my end. Could you say that again?";
const REFUSAL_LINE = "I'm sorry, I can't help with that on this line. Is there anything else about your legal matter I can note down?";
const MAX_TOOL_ROUNDS = 4;
// Room for a full submit_instruction form. Spoken replies are far shorter.
const MAX_OUTPUT_TOKENS = 4096;

// Conversation Relay does not document whether "end" waits for queued speech.
// So wait for about as long as the goodbye takes to say, plus a margin.
const MS_PER_SPOKEN_CHARACTER = 70;
const GOODBYE_MARGIN_MS = 2000;
export const goodbyeDelay = (spoken) => spoken.length * MS_PER_SPOKEN_CHARACTER + GOODBYE_MARGIN_MS;

// One live phone call. System 1: streams the spoken reply for each caller turn.
//
// The history is append-only: an interruption never edits earlier turns. The
// words the caller actually heard are added as a note on their next turn, which
// keeps the prompt cache valid.
export class CallSession {
  constructor({ callSid, from, send, anthropic, config, log, tools = [], endDelay = goodbyeDelay }) {
    this.callSid = callSid;
    this.from = from;
    this.send = send;
    this.anthropic = anthropic;
    this.config = config;
    this.log = log;
    this.tools = new Map(tools.map((tool) => [tool.definition.name, tool]));
    this.endDelay = endDelay;
    this.system = [
      { type: "text", text: VOICE_SYSTEM_PROMPT, cache_control: { type: "ephemeral" } },
      { type: "text", text: callContext({ firmName: config.firmName, from }) },
    ];
    this.messages = [];
    this.active = null;
    this.lastTurn = Promise.resolve();
    this.endTimer = null;
    this.heardBeforeInterrupt = null;
  }

  // A new prompt replaces the turn in progress. It waits for that turn to stop
  // first, so a tool call always has its result before the next caller message.
  handlePrompt(voicePrompt) {
    this.cancelActiveTurn();
    const turn = { cancelled: false, stream: null, spoken: "", endCall: false, startedAt: performance.now() };
    this.active = turn;
    const run = this.lastTurn.then(() => this.startTurn(turn, voicePrompt));
    this.lastTurn = run.catch(() => {});
    return run;
  }

  async startTurn(turn, voicePrompt) {
    const note = this.heardBeforeInterrupt
      ? `[You were interrupted. The caller heard only: "${this.heardBeforeInterrupt}"]\n\n`
      : "";
    this.heardBeforeInterrupt = null;
    this.messages.push({ role: "user", content: note + voicePrompt });
    try {
      if (!turn.cancelled) await this.runTurn(turn);
    } finally {
      if (this.active === turn) this.active = null;
    }
  }

  handleInterrupt(utteranceUntilInterrupt) {
    this.cancelActiveTurn();
    if (utteranceUntilInterrupt) this.heardBeforeInterrupt = utteranceUntilInterrupt;
  }

  close() {
    this.cancelActiveTurn();
  }

  // Also keeps the line open if the caller speaks over the goodbye.
  cancelActiveTurn() {
    clearTimeout(this.endTimer);
    const turn = this.active;
    if (!turn) return;
    turn.cancelled = true;
    turn.stream?.abort();
    this.active = null;
  }

  requestParams() {
    const params = {
      model: this.config.voiceModel,
      max_tokens: MAX_OUTPUT_TOKENS,
      system: this.system,
      messages: [...this.messages],
      output_config: { effort: this.config.voiceEffort },
      thinking: { type: this.config.voiceThinking === "disabled" ? "disabled" : "adaptive" },
    };
    if (this.tools.size) params.tools = [...this.tools.values()].map((tool) => tool.definition);
    return params;
  }

  async runTurn(turn) {
    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      const stream = this.anthropic.messages.stream(this.requestParams());
      turn.stream = stream;
      let spoken = ""; // this round only: earlier rounds are already in the history

      let message;
      try {
        for await (const event of stream) {
          if (turn.cancelled) break;
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            if (!turn.spoken) {
              this.log.info({ callSid: this.callSid, ttftMs: Math.round(performance.now() - turn.startedAt) }, "first token");
            } else if (!spoken) {
              this.speak(turn, " "); // keep words apart across a tool call
            }
            spoken += event.delta.text;
            this.speak(turn, event.delta.text);
          }
        }
        if (turn.cancelled) return this.recordSpoken(spoken);
        message = await stream.finalMessage();
      } catch (err) {
        if (turn.cancelled || err instanceof Anthropic.APIUserAbortError) return this.recordSpoken(spoken);
        this.log.error({ callSid: this.callSid, err }, "voice model request failed");
        return this.speakAndEnd(turn, spoken, FALLBACK_LINE);
      }

      if (message.stop_reason === "refusal") {
        this.log.warn({ callSid: this.callSid, stopDetails: message.stop_details }, "voice model refused");
        return this.speakAndEnd(turn, spoken, REFUSAL_LINE);
      }
      if (message.stop_reason === "max_tokens") {
        // A form cut off half way is not safe to run, so keep only the speech.
        this.log.warn({ callSid: this.callSid }, "voice model reached the output limit");
        return this.speakAndEnd(turn, spoken, FALLBACK_LINE);
      }

      if (message.content.length) this.messages.push({ role: "assistant", content: message.content });
      if (message.stop_reason !== "tool_use") {
        // Never leave the caller in silence.
        if (!turn.spoken) return this.speakAndEnd(turn, spoken, FALLBACK_LINE);
        return this.finishTurn(turn);
      }

      this.messages.push({ role: "user", content: await this.runTools(turn, message.content) });
      if (turn.cancelled) return;
      if (turn.endCall && turn.spoken) return this.finishTurn(turn);
    }
    this.log.warn({ callSid: this.callSid }, "too many tool calls in one turn");
    this.speakAndEnd(turn, "", FALLBACK_LINE);
  }

  finishTurn(turn) {
    if (turn.cancelled) return;
    this.send({ type: "text", token: "", last: true });
    if (!turn.endCall) return;
    this.endTimer = setTimeout(() => this.send({ type: "end" }), this.endDelay(turn.spoken));
  }

  async runTools(turn, content) {
    const results = [];
    const context = { callSid: this.callSid, from: this.from, endCall: () => (turn.endCall = true) };
    for (const block of content) {
      if (block.type !== "tool_use") continue;
      const tool = this.tools.get(block.name);
      try {
        if (!tool) throw new Error(`Unknown tool: ${block.name}`);
        const output = await tool.run(block.input, context);
        results.push({ type: "tool_result", tool_use_id: block.id, content: JSON.stringify(output) });
      } catch (err) {
        this.log.warn({ callSid: this.callSid, tool: block.name, reason: err.message }, "tool returned an error");
        results.push({ type: "tool_result", tool_use_id: block.id, content: String(err.message), is_error: true });
      }
    }
    return results;
  }

  speak(turn, token) {
    turn.spoken += token;
    this.send({ type: "text", token, last: false });
  }

  // Keep what was already spoken, so that the history stays in order.
  recordSpoken(spoken) {
    if (spoken.trim()) this.messages.push({ role: "assistant", content: spoken });
  }

  speakAndEnd(turn, spoken, line) {
    if (turn.cancelled) return this.recordSpoken(spoken);
    this.send({ type: "text", token: (turn.spoken ? " " : "") + line, last: true });
    this.messages.push({ role: "assistant", content: `${spoken} ${line}`.trim() });
  }
}
