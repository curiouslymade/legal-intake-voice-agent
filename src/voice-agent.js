import Anthropic from "@anthropic-ai/sdk";
import { VOICE_SYSTEM_PROMPT } from "./prompts.js";

const FALLBACK_LINE = "Sorry, I'm having a little trouble at my end. Could you say that again?";
const REFUSAL_LINE = "I'm sorry, I can't help with that on this line. Is there anything else about your legal matter I can note down?";
const MAX_TOOL_ROUNDS = 3;
const MAX_OUTPUT_TOKENS = 1024;

// One live phone call. System 1: streams the spoken reply for each caller turn.
//
// The history is append-only: an interruption never edits earlier turns. The
// words the caller actually heard are added as a note on their next turn, which
// keeps the prompt cache valid.
export class CallSession {
  constructor({ callSid, from, send, anthropic, config, log, tools = [] }) {
    this.callSid = callSid;
    this.from = from;
    this.send = send;
    this.anthropic = anthropic;
    this.config = config;
    this.log = log;
    this.tools = new Map(tools.map((tool) => [tool.definition.name, tool]));
    this.messages = [];
    this.active = null;
    this.heardBeforeInterrupt = null;
  }

  async handlePrompt(voicePrompt) {
    this.cancelActiveTurn();
    const note = this.heardBeforeInterrupt
      ? `[You were interrupted. The caller heard only: "${this.heardBeforeInterrupt}"]\n\n`
      : "";
    this.heardBeforeInterrupt = null;
    this.messages.push({ role: "user", content: note + voicePrompt });

    const turn = { cancelled: false, stream: null, spoken: "", startedAt: performance.now() };
    this.active = turn;
    try {
      await this.runTurn(turn);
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

  cancelActiveTurn() {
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
      system: [{ type: "text", text: VOICE_SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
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

      let message;
      try {
        for await (const event of stream) {
          if (turn.cancelled) break;
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            if (!turn.spoken) {
              this.log.info({ callSid: this.callSid, ttftMs: Math.round(performance.now() - turn.startedAt) }, "first token");
            }
            turn.spoken += event.delta.text;
            this.send({ type: "text", token: event.delta.text, last: false });
          }
        }
        if (turn.cancelled) return this.recordPartial(turn);
        message = await stream.finalMessage();
      } catch (err) {
        if (turn.cancelled || err instanceof Anthropic.APIUserAbortError) return this.recordPartial(turn);
        this.log.error({ callSid: this.callSid, err }, "voice model request failed");
        return this.speakAndEnd(turn, FALLBACK_LINE);
      }

      if (message.stop_reason === "refusal") {
        this.log.warn({ callSid: this.callSid, stopDetails: message.stop_details }, "voice model refused");
        return this.speakAndEnd(turn, REFUSAL_LINE);
      }

      this.messages.push({ role: "assistant", content: message.content });
      if (message.stop_reason !== "tool_use") break;
      this.messages.push({ role: "user", content: await this.runTools(message.content) });
    }
    this.send({ type: "text", token: "", last: true });
  }

  async runTools(content) {
    const results = [];
    for (const block of content) {
      if (block.type !== "tool_use") continue;
      const tool = this.tools.get(block.name);
      try {
        if (!tool) throw new Error(`Unknown tool: ${block.name}`);
        const output = await tool.run(block.input, { callSid: this.callSid, from: this.from });
        results.push({ type: "tool_result", tool_use_id: block.id, content: JSON.stringify(output) });
      } catch (err) {
        this.log.error({ callSid: this.callSid, tool: block.name, err }, "tool failed");
        results.push({ type: "tool_result", tool_use_id: block.id, content: String(err.message), is_error: true });
      }
    }
    return results;
  }

  // Keep what was already spoken so the next turn knows what the caller heard.
  recordPartial(turn) {
    if (turn.spoken) this.messages.push({ role: "assistant", content: turn.spoken });
  }

  speakAndEnd(turn, line) {
    if (turn.cancelled) return;
    this.send({ type: "text", token: (turn.spoken ? " " : "") + line, last: true });
    this.messages.push({ role: "assistant", content: `${turn.spoken} ${line}`.trim() });
  }
}
