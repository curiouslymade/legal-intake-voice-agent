import { randomUUID } from "node:crypto";
import { createCall } from "./call.js";
import { readChanges } from "./changes.js";
import { welcomeGreeting } from "./prompts.js";
import { rejectSocket, sameOrigin } from "./security.js";

const MAX_TURN_LENGTH = 2000;
const END_DELAY_MS = 1500;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

// The page sends "start" with the changes from its Questions tab and an ID that
// stands for the caller's number, so that they can ring back. Then it sends one
// "prompt" for each thing the caller says, "edit" for each answer typed on the
// form, and "hangup" to end the call.
//
// /talk: calls typed on the call page, for local development only. It spends
// API credit without a Twilio signature, so it does not exist in production.
export function registerTypedCalls(app, { config, anthropic, store, callbacks }) {
  if (!config.insecureDevMode) return;

  app.register(async (scope) => {
    scope.get("/talk", { websocket: true }, (socket, request) => {
      if (!sameOrigin(request)) {
        rejectSocket(socket);
        return;
      }
      const send = (message) => {
        if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
      };
      let call = null;
      const start = ({ changes, caller }) => {
        const callerKey = UUID.test(caller) ? `typed:${caller}` : "";
        const earlier = callbacks.find(callerKey);
        call = createCall({
          callbacks,
          callerKey,
          earlier,
          onResumed: () => ({ onScreen: true, watched: false }), // the page knows already
          callSid: `SIM-${randomUUID()}`,
          from: "",
          send,
          anthropic,
          config,
          store,
          log: request.log,
          endDelay: () => END_DELAY_MS,
          changes: readChanges(changes),
          formOnScreen: true,
          onForm: (event) => send({ type: "form", event }),
        });
        send({ type: "text", token: welcomeGreeting(config.firmName, earlier), last: true });
      };

      socket.on("message", (raw) => {
        let message;
        try {
          message = JSON.parse(raw.toString());
        } catch {
          return;
        }
        if (message?.type === "start" && !call) return start(message);
        if (call && message?.type === "edit" && typeof message.id === "string" && typeof message.text === "string") return call.edit(message.id, message.text);
        if (call && message?.type === "hangup") return call.close().then(() => send({ type: "end" }));
        if (!call || message?.type !== "prompt" || typeof message.text !== "string" || !message.text.trim()) return;
        call.handlePrompt(message.text.trim().slice(0, MAX_TURN_LENGTH)).catch((err) => {
          request.log.error({ err, callSid: call.callSid }, "turn failed");
        });
      });
      socket.on("close", () => call?.close());
    });
  });
}
