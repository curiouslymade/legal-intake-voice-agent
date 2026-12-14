import { welcomeGreeting } from "./prompts.js";

function escapeXml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function buildTwiml(config, wsToken = "") {
  const url = `wss://${config.publicDomain}/ws${wsToken ? `?token=${encodeURIComponent(wsToken)}` : ""}`;
  const attributes = {
    url,
    welcomeGreeting: welcomeGreeting(config.firmName),
    language: config.language,
    ttsProvider: config.ttsProvider,
    voice: config.ttsVoice,
    transcriptionProvider: config.transcriptionProvider,
    interruptible: "any",
  };
  const attrs = Object.entries(attributes)
    .map(([name, value]) => `${name}="${escapeXml(value)}"`)
    .join(" ");
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Connect><ConversationRelay ${attrs} /></Connect></Response>`;
}
