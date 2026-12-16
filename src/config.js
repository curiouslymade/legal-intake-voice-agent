// Reads all settings from environment variables. Nothing secret lives in the image.

const REQUIRED = ["ANTHROPIC_API_KEY"];
const CALLS = ["PUBLIC_DOMAIN"];
const SECURITY = ["TWILIO_AUTH_TOKEN", "WS_TOKEN_SECRET"];

// The simulator takes no phone calls, so it passes forCalls: false and needs
// only the Anthropic key.
export function loadConfig(env = process.env, { forCalls = true } = {}) {
  const insecureDevMode = env.INSECURE_DEV_MODE === "true";
  const missing = [...REQUIRED, ...(forCalls ? CALLS : [])].filter((name) => !env[name]);
  if (forCalls && !insecureDevMode) missing.push(...SECURITY.filter((name) => !env[name]));
  if (missing.length) {
    throw new Error(
      `Missing environment variables: ${missing.join(", ")}. See .env.example.` +
        (insecureDevMode || !forCalls ? "" : " (Set INSECURE_DEV_MODE=true to run locally without Twilio checks.)"),
    );
  }

  return {
    // Only this computer can connect, unless HOST says otherwise. The Docker image sets it.
    host: env.HOST || "127.0.0.1",
    port: Number(env.PORT ?? 8080),
    logLevel: env.LOG_LEVEL ?? "info",
    publicDomain: (env.PUBLIC_DOMAIN ?? "").replace(/^https?:\/\//, "").replace(/\/$/, ""),
    insecureDevMode,
    twilioAuthToken: insecureDevMode ? "" : env.TWILIO_AUTH_TOKEN,
    wsTokenSecret: insecureDevMode ? "" : env.WS_TOKEN_SECRET,
    dataDir: env.DATA_DIR || "./data",
    inboxPassword: env.INBOX_PASSWORD ?? "",
    firmName: env.FIRM_NAME ?? "Oncetold",

    // Conversation Relay voice settings
    language: env.LANGUAGE ?? "en-GB",
    ttsProvider: env.TTS_PROVIDER ?? "ElevenLabs",
    ttsVoice: env.TTS_VOICE ?? "Fahco4VZzobUeiPqni1S",
    transcriptionProvider: env.TRANSCRIPTION_PROVIDER ?? "Deepgram",

    // System 1: the model that speaks every turn
    voiceModel: env.VOICE_MODEL ?? "claude-haiku-5-5",
    voiceEffort: env.VOICE_EFFORT ?? "low",
    voiceThinking: env.VOICE_THINKING ?? "disabled",

    // System 2: the model that listens and fills in the forms
    notesModel: env.NOTES_MODEL || "claude-sonnet-5-5",
    notesEffort: env.NOTES_EFFORT || "low",
  };
}
