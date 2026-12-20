import { pathToFileURL } from "node:url";
import Fastify from "fastify";
import fastifyFormBody from "@fastify/formbody";
import fastifyWs from "@fastify/websocket";
import Anthropic from "@anthropic-ai/sdk";
import { loadConfig } from "./config.js";
import { buildTwiml, busyTwiml } from "./twiml.js";
import { createWsToken, rejectSocket, validateTwilioSignature, verifyWsToken, WS_TOKEN_TTL_SECONDS } from "./security.js";
import { createCall } from "./call.js";
import { callerKey, Callbacks } from "./callbacks.js";
import { registerTypedCalls } from "./typed-calls.js";
import { openStore } from "./store.js";
import { registerInbox } from "./inbox.js";
import { registerPages } from "./pages.js";
import { LiveCalls, registerWatch } from "./live-calls.js";
import { welcomeGreeting } from "./prompts.js";
import { Keypad, keypadEntry } from "./keypad.js";

const MAX_MESSAGE_BYTES = 64 * 1024;

const maskNumber = (number = "") => (number.length > 4 ? `***${number.slice(-4)}` : number);

export async function buildServer({ config, anthropic, store, logger = true }) {
  const app = Fastify({ logger });
  await app.register(fastifyFormBody);
  await app.register(fastifyWs, { options: { maxPayload: MAX_MESSAGE_BYTES } });

  const sessions = new Map();
  // Calls that /twiml let in, until their WebSocket opens or their token expires.
  const connecting = new Map(); // call SID -> time
  const callsInProgress = () => {
    const expired = Date.now() - WS_TOKEN_TTL_SECONDS * 1000;
    for (const [callSid, at] of connecting) if (at < expired) connecting.delete(callSid);
    return sessions.size + connecting.size;
  };
  registerInbox(app, { config, store });
  registerPages(app, { config });
  const liveCalls = new LiveCalls();
  registerWatch(app, { liveCalls });
  const callbacks = new Callbacks({ store });
  registerTypedCalls(app, { config, anthropic, store, callbacks });

  app.get("/health", { logLevel: "warn" }, async () => ({ status: "ok", activeCalls: sessions.size }));

  // Twilio calls this when a call comes in. It answers with TwiML that connects
  // the call to Conversation Relay, which then opens the WebSocket below.
  app.route({
    method: ["GET", "POST"],
    url: "/twiml",
    handler: async (request, reply) => {
      const params = request.method === "POST" ? (request.body ?? {}) : {};
      if (!config.insecureDevMode) {
        const valid = validateTwilioSignature({
          authToken: config.twilioAuthToken,
          url: `https://${config.publicDomain}${request.url}`,
          params,
          signature: request.headers["x-twilio-signature"],
        });
        if (!valid) {
          request.log.warn("rejected /twiml: invalid Twilio signature");
          return reply.code(403).send("Forbidden");
        }
      }
      const callSid = params.CallSid ?? request.query.CallSid ?? "";
      if (callsInProgress() >= config.maxCalls) {
        request.log.warn({ callSid, maxCalls: config.maxCalls }, "all lines busy: call turned away");
        return reply.type("text/xml").send(busyTwiml(config));
      }
      if (callSid) connecting.set(callSid, Date.now());
      const token = config.wsTokenSecret && callSid ? createWsToken(config.wsTokenSecret, callSid) : "";
      const earlier = callbacks.find(callerKey(params.From ?? request.query.From));
      return reply.type("text/xml").send(buildTwiml(config, token, earlier));
    },
  });

  app.register(async (scope) => {
    scope.get("/ws", { websocket: true }, (socket, request) => {
      let expectedCallSid = null;
      if (!config.insecureDevMode) {
        expectedCallSid = verifyWsToken(config.wsTokenSecret, request.query.token);
        if (!expectedCallSid) {
          request.log.warn("rejected /ws: missing or invalid token");
          rejectSocket(socket);
          return;
        }
      }

      let session = null;
      let live = null; // the same call, on the caller's screen
      // Digits typed on the phone reach the agent as one turn. They are not logged.
      const keypad = new Keypad({
        onEntry: (digits) => {
          if (!session) return;
          const text = keypadEntry(digits);
          live.callerSaid(text);
          session.handlePrompt(text).catch((err) => request.log.error({ err, callSid: session.callSid }, "turn failed"));
        },
      });
      const send = (message) => {
        if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
        if (message.type === "text") live?.agentSaid(message);
      };

      socket.on("message", (raw) => {
        let message;
        try {
          message = JSON.parse(raw.toString());
        } catch {
          request.log.warn("ignored a WebSocket message that is not JSON");
          return;
        }

        switch (message.type) {
          case "setup": {
            if (expectedCallSid && message.callSid !== expectedCallSid) {
              request.log.warn("rejected /ws: call SID does not match token");
              rejectSocket(socket);
              return;
            }
            if (session) return;
            connecting.delete(message.callSid);
            const key = callerKey(message.from);
            const earlier = callbacks.find(key, message.customParameters?.earlier ?? ""); // only if the greeting said so
            const greeting = welcomeGreeting(config.firmName, earlier);
            live = liveCalls.open({
              callSid: message.callSid,
              greeting,
              onJoin: () => session.formOpened(),
              onEdit: (id, text) => session.edit(id, text),
            });
            session = createCall({
              formCode: live.code,
              callbacks,
              callerKey: key,
              earlier,
              onResumed: (callSid) => {
                request.log.info({ callSid: message.callSid, earlier: callSid }, "caller rang back and carried on");
                return liveCalls.resume(live, callSid);
              },
              onForm: (event) => live.form(event),
              callSid: message.callSid,
              from: message.from,
              silenceMs: config.silenceMs,
              maxCallMs: config.maxCallMs,
              keypad: true,
              send,
              anthropic,
              config,
              log: request.log,
              store,
              onSubmitted: ({ reference, team, urgent }) =>
                request.log.info({ callSid: message.callSid, reference, team, urgent }, "instruction recorded"),
            });
            sessions.set(message.callSid, session);
            session.waitForCaller(greeting);
            request.log.info({ callSid: message.callSid, from: maskNumber(message.from) }, "call connected");
            break;
          }
          case "prompt":
            if (!session) return;
            live.callerSaid(message.voicePrompt);
            session.handlePrompt(message.voicePrompt).catch((err) => {
              request.log.error({ err, callSid: session.callSid }, "turn failed");
            });
            break;
          case "dtmf":
            session?.callerActive();
            keypad.press(String(message.digit ?? ""));
            break;
          case "interrupt":
            session?.handleInterrupt(message.utteranceUntilInterrupt);
            break;
          // Speaker events (see twiml.js): the caller has started to speak, so the
          // silence check waits for their prompt. The documentation names the event
          // but does not show the message, so accept it in either place.
          case "info":
            request.log.debug({ name: message.name, value: message.value }, "Conversation Relay info");
            if (message.name === "clientSpeaking") session?.callerActive();
            break;
          case "clientSpeaking":
            session?.callerActive();
            break;
          case "error":
            request.log.warn({ description: message.description }, "Conversation Relay reported an error");
            break;
          default:
            request.log.debug({ type: message.type }, "unhandled Conversation Relay message");
        }
      });

      socket.on("close", () => {
        keypad.close();
        if (!session) return;
        session.close().then(() => liveCalls.end(live));
        sessions.delete(session.callSid);
        request.log.info({ callSid: session.callSid }, "call ended");
      });
    });
  });

  return app;
}

async function main() {
  const config = loadConfig();
  const store = openStore(config.dataDir);
  const app = await buildServer({
    config,
    anthropic: new Anthropic(),
    store,
    logger: {
      level: config.logLevel,
      // Log the path only: the /ws query string carries the call's token.
      serializers: { req: (req) => ({ method: req.method, url: req.url.split("?")[0] }) },
    },
  });
  if (config.insecureDevMode) {
    app.log.warn("INSECURE_DEV_MODE is on: Twilio signatures and WebSocket tokens are not checked");
  }

  const shutdown = async (signal) => {
    app.log.info({ signal }, "shutting down");
    await app.close();
    store.close();
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);

  await app.listen({ host: config.host, port: config.port });
  app.log.info(`Twilio webhook: https://${config.publicDomain}/twiml`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
