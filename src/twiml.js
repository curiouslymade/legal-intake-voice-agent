import { welcomeGreeting } from "./prompts.js";
import { SPEECH_HINTS } from "./questionnaires.js";

const BUSY_LINE = "Sorry, all our lines are busy right now. Please try again in a few minutes.";

function escapeXml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

// `earlier` is the last call from the same number. It changes the greeting, and
// /ws gets its SID back in the setup message.
export function buildTwiml(config, wsToken = "", earlier = null) {
  const url = `wss://${config.publicDomain}/ws${wsToken ? `?token=${encodeURIComponent(wsToken)}` : ""}`;
  const attributes = {
    url,
    welcomeGreeting: welcomeGreeting(config.firmName, earlier),
    language: config.language,
    ttsProvider: config.ttsProvider,
    voice: config.ttsVoice,
    transcriptionProvider: config.transcriptionProvider,
    interruptible: "any",
    hints: [config.firmName, ...SPEECH_HINTS].join(","),
    // Tells the server when the caller starts to speak, for the silence check.
    events: "speaker-events",
    // Keys that the caller presses reach the server (see keypad.js).
    dtmfDetection: "true",
  };
  const attrs = Object.entries(attributes)
    .map(([name, value]) => `${name}="${escapeXml(value)}"`)
    .join(" ");
  // One <Language> for each language that the call can switch to. Twilio uses
  // its default voice and speech model for each one.
  const children = [
    ...(config.languages ?? []).filter((code) => code !== config.language).map((code) => `<Language code="${escapeXml(code)}" />`),
    ...(earlier ? [`<Parameter name="earlier" value="${escapeXml(earlier.callSid)}" />`] : []),
  ].join("");
  const relay = children ? `<ConversationRelay ${attrs}>${children}</ConversationRelay>` : `<ConversationRelay ${attrs} />`;
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Connect>${relay}</Connect></Response>`;
}

// All lines are busy: Twilio says so in its own voice and hangs up.
export function busyTwiml(config) {
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Say language="${escapeXml(config.language)}">${escapeXml(BUSY_LINE)}</Say><Hangup/></Response>`;
}
