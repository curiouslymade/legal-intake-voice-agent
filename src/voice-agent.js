import Anthropic from "@anthropic-ai/sdk";
import { callContext, VOICE_SYSTEM_PROMPT } from "./prompts.js";

const FALLBACK_LINE = "Sorry, I'm having a little trouble at my end. Could you say that again?";
const REFUSAL_LINE = "I'm sorry, I can't help with that on this line. Is there anything else about your legal matter I can note down?";
const MAX_TOOL_ROUNDS = 4;

// Lines for a public line. The server speaks them, so they cost no model call.
export const STILL_THERE_LINE = "Are you still there? Take your time.";
export const SILENT_GOODBYE_LINE = "I can't hear anything, so I'll end the call for now. You can ring back on this number to carry on. Goodbye.";
export const TIME_UP_LINE = "I'm sorry, we've reached the time limit for calls on this line. I'll pass on what you've told me, and you can ring back on this number to carry on. Goodbye.";

// The same lines in the languages that a call can switch to. A native speaker
// must check them before they are used on a public line. Any other language
// gets the English lines.
const FIXED_LINES = {
  en: { stillThere: STILL_THERE_LINE, silentGoodbye: SILENT_GOODBYE_LINE, timeUp: TIME_UP_LINE },
  pl: {
    stillThere: "Czy jest Pan lub Pani nadal na linii? Proszę się nie spieszyć.",
    silentGoodbye: "Nic nie słyszę, więc na razie zakończę rozmowę. Można zadzwonić ponownie pod ten numer, aby kontynuować. Do widzenia.",
    timeUp: "Przepraszam, osiągnęliśmy limit czasu rozmowy na tej linii. Przekażę zebrane informacje, a aby kontynuować, można zadzwonić ponownie pod ten numer. Do widzenia.",
  },
  ro: {
    stillThere: "Mai sunteți la telefon? Nu vă grăbiți.",
    silentGoodbye: "Nu aud nimic, așa că închei apelul deocamdată. Puteți suna din nou la acest număr pentru a continua. La revedere.",
    timeUp: "Îmi pare rău, am atins limita de timp pentru apelurile pe această linie. Voi transmite ce mi-ați spus și puteți suna din nou la acest număr pentru a continua. La revedere.",
  },
  uk: {
    stillThere: "Ви ще на лінії? Не поспішайте.",
    silentGoodbye: "Я нічого не чую, тому поки що завершу дзвінок. Ви можете передзвонити на цей номер, щоб продовжити. До побачення.",
    timeUp: "Вибачте, ми досягли ліміту часу для дзвінків на цій лінії. Я передам те, що ви розповіли, і ви можете передзвонити на цей номер, щоб продовжити. До побачення.",
  },
  es: {
    stillThere: "¿Sigue ahí? Tómese su tiempo.",
    silentGoodbye: "No oigo nada, así que terminaré la llamada por ahora. Puede volver a llamar a este número para continuar. Adiós.",
    timeUp: "Lo siento, hemos llegado al límite de tiempo de las llamadas en esta línea. Pasaré lo que me ha contado y puede volver a llamar a este número para continuar. Adiós.",
  },
  fr: {
    stillThere: "Êtes-vous toujours là ? Prenez votre temps.",
    silentGoodbye: "Je n'entends rien, je vais donc mettre fin à l'appel pour le moment. Vous pouvez rappeler ce numéro pour continuer. Au revoir.",
    timeUp: "Désolé, nous avons atteint la durée maximale des appels sur cette ligne. Je transmettrai ce que vous m'avez dit, et vous pouvez rappeler ce numéro pour continuer. Au revoir.",
  },
};
export const fixedLines = (language = "en") => FIXED_LINES[language.split("-")[0]] ?? FIXED_LINES.en;
const TIME_WARNING_NOTE = "[About one minute of this call is left. Go to the summary now, and keep it short.]\n\n";
const TIME_WARNING_MS = 60_000;
// The notes are one turn behind, and the last thing the model reads counts most.
const CHECK_FIRST = "\n\n[The caller has just said the words above. Cross off what they answer there. Ask only for a [required] answer that is still missing then. If none is missing for any matter, give the summary now. On the urgent fast track, ask only for what the fast track needs.]";
// Room for a full submit_instruction form. Spoken replies are far shorter.
const MAX_OUTPUT_TOKENS = 4096;

// The voice model runs without thinking, so now and then it thinks aloud: "The
// caller is not Chloe, so I should not resume". Nobody says that to a caller, so
// each sentence is checked before it is spoken.
const ASIDE =
  /\bthe caller\b|\bform notes?\b|\bthe resume\b|\b(resume_call|submit_instruction|end_call)\b|^\s*(wait,|so I should(n't| not)\b|I should(n't| not) (ask|resume|call)\b|I need to (say|ask|call)\b|let me correct (course|myself))/i;
const SENTENCE_END = /[.?!]["'”’)]*\s+|\n+/;

// Splits off every complete sentence, with the space after it.
function takeSentences(text) {
  const sentences = [];
  for (let end; (end = SENTENCE_END.exec(text)); ) {
    sentences.push(text.slice(0, end.index + end[0].length));
    text = text.slice(end.index + end[0].length);
  }
  return { sentences, rest: text };
}

export function withoutAsides(text) {
  const { sentences, rest } = takeSentences(text);
  return [...sentences, rest].filter((sentence) => !ASIDE.test(sentence)).join("");
}

// Conversation Relay does not document whether "end" waits for queued speech.
// So wait for about as long as the goodbye takes to say, plus a margin.
const MS_PER_SPOKEN_CHARACTER = 70;
const GOODBYE_MARGIN_MS = 2000;
export const goodbyeDelay = (spoken) => spoken.length * MS_PER_SPOKEN_CHARACTER + GOODBYE_MARGIN_MS;

// One live phone call. System 1: streams the spoken reply for each caller turn,
// one sentence at a time.
//
// The history is append-only: an interruption never edits earlier turns. The
// words the caller actually heard are added as a note on their next turn, which
// keeps the prompt cache valid.
//
// `silenceMs` and `maxCallMs` are for phone calls, and are off when not given.
// After the agent speaks, a caller who stays silent for `silenceMs` hears one
// prompt, and after a second silence a goodbye. At `maxCallMs` the call ends
// with a fixed line, and a minute before that the model is told to sum up.
export class CallSession {
  constructor({ callSid, from, send, anthropic, config, log, tools = [], listener = null, changes, formCode, formOnScreen, earlier, keypad = false, endDelay = goodbyeDelay, silenceMs = 0, maxCallMs = 0 }) {
    this.callSid = callSid;
    this.from = from;
    this.send = send;
    this.anthropic = anthropic;
    this.config = config;
    this.log = log;
    this.tools = new Map(tools.map((tool) => [tool.definition.name, tool]));
    this.listener = listener; // the form filler: it hears both sides and gives notes
    this.endDelay = endDelay;
    this.system = [
      { type: "text", text: VOICE_SYSTEM_PROMPT, cache_control: { type: "ephemeral" } },
      { type: "text", text: callContext({ firmName: config.firmName, from, changes, formCode, formOnScreen, earlier, keypad, languages: config.languages }) },
    ];
    this.language = config.language ?? "en-GB"; // the caller can switch it
    this.messages = [];
    this.active = null;
    this.lastTurn = Promise.resolve();
    this.endTimer = null;
    this.saidGoodbye = false;
    this.heardBeforeInterrupt = null;

    this.notes = []; // for the model, on the caller's next turn
    this.ended = false; // the server has said goodbye, and the call is closing
    this.silenceMs = silenceMs;
    this.silenceTimer = null;
    this.silences = 0;
    this.hangUpTimer = null;
    this.limitTimers = maxCallMs
      ? [
          setTimeout(() => this.notes.push(TIME_WARNING_NOTE), Math.max(0, maxCallMs - TIME_WARNING_MS)),
          setTimeout(() => {
            this.log.info({ callSid: this.callSid }, "call reached the time limit");
            this.hangUp(fixedLines(this.language).timeUp);
          }, maxCallMs),
        ]
      : [];
  }

  // A new prompt replaces the turn in progress. It waits for that turn to stop
  // first, so a tool call always has its result before the next caller message.
  handlePrompt(voicePrompt) {
    if (this.ended) return Promise.resolve();
    this.callerActive();
    this.silences = 0;
    this.cancelActiveTurn();
    const turn = { cancelled: false, stream: null, opening: "", spoken: "", endCall: false, startedAt: performance.now() };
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
    turn.opening = (!turn.cancelled && this.listener?.takeOffer()) || "";
    const opening = turn.opening ? `[Your reply has already started with: "${turn.opening}" The caller has heard that, and it is correct, so do not mention it. Go on with your next question.]\n\n` : "";
    const ours = this.notes.splice(0).join("");
    this.messages.push({ role: "user", content: (this.listener?.takeNotes() ?? "") + ours + opening + note + voicePrompt + (this.messages.length ? CHECK_FIRST : "") });
    this.listener?.callerSaid(voicePrompt);
    try {
      if (!turn.cancelled) await this.runTurn(turn);
    } finally {
      if (turn.spoken) this.listener?.agentSaid(turn.spoken);
      if (this.active === turn) this.active = null;
    }
  }

  handleInterrupt(utteranceUntilInterrupt) {
    this.callerActive();
    this.cancelActiveTurn();
    if (utteranceUntilInterrupt) this.heardBeforeInterrupt = utteranceUntilInterrupt;
  }

  close() {
    this.ended = true;
    this.cancelActiveTurn();
    this.callerActive();
    clearTimeout(this.hangUpTimer);
    this.limitTimers.forEach(clearTimeout);
  }

  // The agent has finished a turn, or the greeting, and waits for the caller.
  // Conversation Relay does not say when the speech ends, so allow as long as
  // the words take to say.
  waitForCaller(spoken) {
    clearTimeout(this.silenceTimer);
    if (!this.silenceMs || this.ended) return;
    this.silenceTimer = setTimeout(() => this.heardSilence(), this.endDelay(spoken) + this.silenceMs);
  }

  // The caller speaks, or has started to.
  callerActive() {
    clearTimeout(this.silenceTimer);
    this.silenceTimer = null;
  }

  heardSilence() {
    this.silences += 1;
    if (this.silences > 1) {
      this.log.info({ callSid: this.callSid }, "caller stayed silent");
      return this.hangUp(fixedLines(this.language).silentGoodbye);
    }
    const line = fixedLines(this.language).stillThere;
    this.sayFixed(line);
    // The history keeps the order of what was said, so the model hears about it
    // on the caller's next turn.
    this.notes.push(`[While the caller was silent, you said: "${line}"]\n\n`);
    this.waitForCaller(line);
  }

  // Says a fixed line between turns.
  sayFixed(line) {
    this.send({ type: "text", token: line, last: true });
    this.listener?.agentSaid(line);
  }

  // Ends the call with a fixed goodbye. Nothing the caller says after it starts a turn.
  hangUp(line) {
    if (this.ended) return;
    this.cancelActiveTurn();
    this.callerActive();
    this.ended = true;
    this.sayFixed(line);
    this.hangUpTimer = setTimeout(() => this.send({ type: "end" }), this.endDelay(line));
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
    if (turn.opening) this.speak(turn, turn.opening);
    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      const stream = this.anthropic.messages.stream(this.requestParams());
      turn.stream = stream;
      let spoken = ""; // this round only: earlier rounds are already in the history
      let pending = ""; // the sentence that the model is still writing
      const say = (sentence) => {
        if (!sentence) return;
        if (ASIDE.test(sentence)) {
          this.log.warn({ callSid: this.callSid }, "kept back a sentence that was not for the caller");
          return;
        }
        if (turn.spoken === turn.opening) {
          this.log.info({ callSid: this.callSid, ttftMs: Math.round(performance.now() - turn.startedAt) }, "first words");
        }
        if (turn.spoken && !spoken) this.speak(turn, " "); // keep words apart across a tool call
        spoken += sentence;
        this.speak(turn, sentence);
      };

      let message;
      try {
        for await (const event of stream) {
          if (turn.cancelled) break;
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            const { sentences, rest } = takeSentences(pending + event.delta.text);
            sentences.forEach(say);
            pending = rest;
          } else if (event.type === "content_block_stop") {
            // The speech is complete. Do not hold it while the model writes a form.
            say(pending);
            pending = "";
          }
        }
        if (turn.cancelled) return this.recordSpoken(spoken);
        say(pending);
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

      // Keep the history to what was said, or the model copies its own asides.
      const content = message.content
        .map((block) => (block.type === "text" ? { ...block, text: withoutAsides(block.text) } : block))
        .filter((block) => block.type !== "text" || block.text.trim());
      if (content.length) this.messages.push({ role: "assistant", content });
      if (message.stop_reason !== "tool_use") {
        // Never leave the caller in silence.
        if (turn.spoken === turn.opening) return this.speakAndEnd(turn, spoken, FALLBACK_LINE);
        return this.finishTurn(turn);
      }

      this.messages.push({ role: "user", content: await this.runTools(turn, message.content) });
      if (turn.cancelled) return;
      if (turn.endCall && turn.spoken !== turn.opening) return this.finishTurn(turn);
    }
    this.log.warn({ callSid: this.callSid }, "too many tool calls in one turn");
    this.speakAndEnd(turn, "", FALLBACK_LINE);
  }

  finishTurn(turn) {
    if (turn.cancelled) return;
    this.send({ type: "text", token: "", last: true });
    // A caller who says "thanks, bye" over the goodbye stops the hang-up. If the
    // answer to that is only another goodbye, the call still ends.
    this.saidGoodbye = turn.endCall || (this.saidGoodbye && /\bbye\b|goodbye/i.test(turn.spoken) && !turn.spoken.includes("?"));
    if (!this.saidGoodbye) return this.waitForCaller(turn.spoken);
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
    const token = (turn.spoken ? " " : "") + line;
    turn.spoken += token;
    this.send({ type: "text", token, last: true });
    this.messages.push({ role: "assistant", content: `${spoken} ${line}`.trim() });
    this.waitForCaller(turn.spoken);
  }
}
