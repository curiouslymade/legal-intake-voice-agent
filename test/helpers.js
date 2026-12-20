// A stand-in for the Anthropic client. Each call to messages.stream() plays the
// next scripted step: a list of stream events, then a final message or an error.
export function fakeAnthropic(steps, fills = []) {
  const requests = [];
  const fillRequests = [];
  let index = 0;
  return {
    requests,
    fillRequests,
    // The form filler. Each call returns the next scripted result, then nothing new.
    beta: {
      messages: {
        async create(params) {
          fillRequests.push(structuredClone(params));
          const fill = { matters: [], answers: [], asking: "none", ...fills[fillRequests.length - 1] };
          if (fill.delayMs) await new Promise((resolve) => setTimeout(resolve, fill.delayMs));
          if (fill.error) throw fill.error;
          return { stop_reason: fill.stop_reason ?? "end_turn", content: [{ type: "text", text: JSON.stringify(fill) }], usage: {} };
        },
      },
    },
    messages: {
      stream(params) {
        requests.push(structuredClone(params));
        const step = steps[index++] ?? steps.at(-1);
        let aborted = false;
        return {
          abort() {
            aborted = true;
          },
          async *[Symbol.asyncIterator]() {
            for (const event of step.events ?? []) {
              if (aborted) return;
              if (step.delayMs) await new Promise((resolve) => setTimeout(resolve, step.delayMs));
              yield event;
            }
            if (step.error) throw step.error;
          },
          async finalMessage() {
            return step.final;
          },
        };
      },
    },
  };
}

export const textEvents = (...chunks) =>
  chunks.map((text) => ({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text } }));

export const endTurn = (text) => ({ stop_reason: "end_turn", content: [{ type: "text", text }] });

export const silentLog = { info() {}, warn() {}, error() {}, debug() {} };

export const testConfig = {
  port: 0,
  logLevel: "silent",
  publicDomain: "example.ngrok.app",
  insecureDevMode: false,
  twilioAuthToken: "twilio-token",
  wsTokenSecret: "ws-secret",
  dataDir: "",
  inboxPassword: "inbox-password",
  firmName: "Example Legal",
  maxCalls: 5,
  maxCallMs: 15 * 60_000,
  silenceMs: 8000,
  language: "en-GB",
  languages: ["en-GB", "pl-PL", "es-ES"],
  ttsProvider: "ElevenLabs",
  ttsVoice: "Fahco4VZzobUeiPqni1S",
  transcriptionProvider: "Deepgram",
  voiceModel: "claude-haiku-5-5",
  voiceEffort: "low",
  voiceThinking: "disabled",
  notesModel: "claude-sonnet-5-5",
  notesEffort: "low",
};

export const toolTurn = (name, input, text) => ({
  stop_reason: "tool_use",
  content: [...(text ? [{ type: "text", text }] : []), { type: "tool_use", id: `tool_${name}`, name, input }],
});

// A complete employment instruction. All names are fictitious.
export const instructionInput = (changes = {}) => ({
  work_type: "employment",
  caller_name: "Chloe Evans",
  caller_phone: "07700900123",
  caller_email: "chloe.evans@example.com",
  client_type: "individual",
  other_parties: ["Redfern Retail Ltd"],
  matter_summary: "Chloe was dismissed on 30 October 2026 for absence after an accident.",
  answers: [
    ["EMP-01", "Employee"],
    ["EMP-02", "Redfern Retail Ltd, about 400 staff"],
    ["EMP-03", "Store supervisor, from June 2023"],
    ["EMP-04", "Dismissed 30 October 2026"],
    ["EMP-05", "Dismissal"],
    ["EMP-06", "30 October 2026"],
    ["EMP-07", "No"],
    ["EMP-10", "No offer"],
    ["EMP-14", "unknown"],
  ].map(([id, answer]) => ({ id, answer })),
  key_dates: [{ event: "Dismissal", date: "2026-10-30" }],
  urgency: "urgent",
  urgency_reason: "Dismissed 30 October 2026",
  ...changes,
});
