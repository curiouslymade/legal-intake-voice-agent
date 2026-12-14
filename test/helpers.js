// A stand-in for the Anthropic client. Each call to messages.stream() plays the
// next scripted step: a list of stream events, then a final message or an error.
export function fakeAnthropic(steps) {
  const requests = [];
  let index = 0;
  return {
    requests,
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
  firmName: "Example Legal",
  language: "en-GB",
  ttsProvider: "ElevenLabs",
  ttsVoice: "Fahco4VZzobUeiPqni1S",
  transcriptionProvider: "Deepgram",
  voiceModel: "claude-haiku-5-5",
  voiceEffort: "low",
  voiceThinking: "disabled",
};
