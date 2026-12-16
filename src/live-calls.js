import { randomInt } from "node:crypto";
import { rejectSocket, sameOrigin } from "./security.js";

const KEEP_AFTER_CALL_MS = 10 * 60 * 1000;
const WRONG_CODE_DELAY_MS = 1000;
const JOIN_TIMEOUT_MS = 10_000;
const MAX_JOINING = 20;

const DIGITS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
// "482719" -> "four eight two, seven one nine"
export const spokenCode = (code) =>
  [code.slice(0, 3), code.slice(3)].map((part) => [...part].map((digit) => DIGITS[digit]).join(" ")).join(", ");

// Phone calls that the caller can open on a screen with a six-digit code. The
// page gets everything so far, then each new thing as it happens.
export class LiveCalls {
  constructor({ keepMs = KEEP_AFTER_CALL_MS } = {}) {
    this.keepMs = keepMs;
    this.calls = new Map();
  }

  // `onJoin` runs when somebody opens the form. `onEdit(id, text)` runs when they type an answer.
  open({ callSid = "", greeting, onJoin = () => {}, onEdit = () => {} }) {
    let code;
    do code = String(randomInt(1_000_000)).padStart(6, "0");
    while (this.calls.has(code));
    const call = new LiveCall({ code, callSid, greeting, onJoin, onEdit });
    this.calls.set(code, call);
    return call;
  }

  find(code) {
    return typeof code === "string" ? this.calls.get(code.replace(/\D/g, "")) : undefined;
  }

  // The form stays open for a while, so that the caller can read and correct it.
  end(call) {
    if (call.ended || call.continuedIn) return;
    call.publish({ type: "end" });
    call.ended = true;
    call.timer = setTimeout(() => {
      for (const [code, open] of this.calls) if (open === call) this.calls.delete(code);
      for (const socket of call.sockets) socket.close();
    }, this.keepMs).unref();
  }

  // The caller rang back. A screen that still shows the earlier call goes on
  // with this one, and both codes open it. Returns whether the forms are there,
  // and whether anybody has them open.
  resume(call, earlierCallSid) {
    const earlier = [...this.calls.values()].find((other) => other !== call && other.callSid === earlierCallSid);
    if (!earlier) return { onScreen: false, watched: call.sockets.size > 0 };
    clearTimeout(earlier.timer);
    earlier.continuedIn = call;
    for (const [code, open] of this.calls) if (open === earlier) this.calls.set(code, call);

    const since = call.history.filter((message) => message.type === "line");
    call.history = [...earlier.history.filter((message) => message.type !== "end"), { type: "resume" }, ...since];
    for (const socket of call.sockets) socket.send(JSON.stringify({ type: "joined", history: call.history }));
    for (const socket of earlier.sockets) {
      for (const message of [{ type: "resume" }, ...since]) if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
      call.sockets.add(socket);
    }
    return { onScreen: true, watched: call.sockets.size > 0 };
  }
}

class LiveCall {
  constructor({ code, callSid, greeting, onJoin, onEdit }) {
    Object.assign(this, { code, callSid, onJoin, onEdit, ended: false, continuedIn: null, sockets: new Set() });
    this.history = [{ type: "line", who: "agent", text: greeting }];
    this.agentLine = null;
  }

  // This call, or the one in which the caller carried on.
  get current() {
    return this.continuedIn?.current ?? this;
  }

  callerSaid(text) {
    this.agentLine = null;
    this.publish({ type: "line", who: "caller", text });
  }

  // The words of the agent arrive in pieces. The history keeps them as one line.
  agentSaid({ token, last }) {
    if (!this.agentLine) this.history.push((this.agentLine = { type: "line", who: "agent", text: "" }));
    this.agentLine.text += token;
    if (last) this.agentLine = null;
    this.broadcast({ type: "text", token, last });
  }

  form(event) {
    this.publish({ type: "form", event });
  }

  publish(message) {
    this.history.push(message);
    this.broadcast(message);
  }

  broadcast(message) {
    for (const socket of this.sockets) if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
  }

  join(socket) {
    socket.send(JSON.stringify({ type: "joined", history: this.history }));
    this.sockets.add(socket);
    socket.on("close", () => this.current.sockets.delete(socket));
    this.onJoin();
  }
}

// /watch: one code for each connection. A wrong code costs a second, and only a
// few connections can try at the same time, so that nobody can guess their way in.
export function registerWatch(app, { liveCalls }) {
  let joining = 0;

  app.register(async (scope) => {
    scope.get("/watch", { websocket: true }, (socket, request) => {
      if (!sameOrigin(request) || joining >= MAX_JOINING) return rejectSocket(socket);
      let state = "waiting";
      let call;
      joining += 1;
      const tried = () => {
        if (state === "waiting" || state === "wrong") joining -= 1;
        state = "done";
      };
      const timeout = setTimeout(() => socket.close(), JOIN_TIMEOUT_MS);
      socket.on("close", () => {
        clearTimeout(timeout);
        tried();
      });

      socket.on("message", (raw) => {
        let message;
        try {
          message = JSON.parse(raw.toString());
        } catch {
          return;
        }
        if (call) {
          if (message?.type === "edit" && typeof message.id === "string" && typeof message.text === "string") call.current.onEdit(message.id, message.text);
          return;
        }
        if (message?.type !== "join" || state !== "waiting") return;
        clearTimeout(timeout);
        call = liveCalls.find(message.code);
        if (call) {
          tried();
          call.join(socket);
          return;
        }
        state = "wrong";
        setTimeout(() => {
          if (socket.readyState === socket.OPEN) socket.send(JSON.stringify({ type: "wrong" }));
          socket.close();
        }, WRONG_CODE_DELAY_MS).unref();
      });
    });
  });
}
