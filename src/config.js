// Reads all settings from environment variables. Nothing secret lives in the image.

const REQUIRED = ["ANTHROPIC_API_KEY"];
const CALLS = ["PUBLIC_DOMAIN"];
const SECURITY = ["TWILIO_AUTH_TOKEN", "WS_TOKEN_SECRET"];

// A whole number of at least 1, or the default when the variable is not set.
function positiveInteger(env, name, fallback) {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) throw new Error(`${name} must be a whole number of 1 or more. See .env.example.`);
  return value;
}

// Languages that a call can switch to, as Conversation Relay codes such as
// "pl-PL". Twilio picks the voice and the speech recognition for each one.
const DEFAULT_EXTRA_LANGUAGES = "pl-PL,ro-RO,uk-UA,es-ES,fr-FR";
const LANGUAGE_CODE = /^[a-z]{2,3}-[A-Z]{2}$/;

function languageList(env, main) {
  const codes = (env.EXTRA_LANGUAGES ?? DEFAULT_EXTRA_LANGUAGES).split(",").map((code) => code.trim()).filter(Boolean);
  const wrong = codes.filter((code) => !LANGUAGE_CODE.test(code));
  if (wrong.length) throw new Error(`EXTRA_LANGUAGES has codes that are not like "pl-PL": ${wrong.join(", ")}. See .env.example.`);
  return [...new Set([main, ...codes])];
}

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

  const language = env.LANGUAGE ?? "en-GB";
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

    // Limits for a public phone line
    maxCalls: positiveInteger(env, "MAX_CALLS", 5),
    maxCallMs: positiveInteger(env, "MAX_CALL_MINUTES", 15) * 60_000,
    silenceMs: positiveInteger(env, "SILENCE_SECONDS", 8) * 1000,

    // Conversation Relay voice settings
    language,
    languages: languageList(env, language), // the line's own language comes first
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
