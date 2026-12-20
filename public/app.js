import { CallPage } from "./call-page.js";
import { showHandoff } from "./handoff.js";
import { draw } from "./questions.js";
import { SAMPLE_CALL } from "./sample-call.js";
import { $, calm, changes, el, name, pause, typedCalls } from "./shared.js";

const body = document.body;
const wave = $("#wave");
wave.append(...Array.from({ length: 9 }, () => el("i")));
let call = null; // the AbortController of the call in progress
let next = null; // plays the hand-off the first time somebody asks what is next
let ringBack = null; // how the caller rings back after a typed call
let hangUp = null; // how the caller ends a typed call. True if there is something to hand off

function speaking(who) {
  $("#status").textContent = { agent: "Speaking", caller: "Listening", thinking: "Thinking", saving: "Saving", dropped: "Call dropped", done: "Call finished" }[who] ?? "Connecting";
  wave.dataset.who = who;
}
setInterval(() => {
  const loud = ["agent", "caller"].includes(wave.dataset.who) && !calm.matches;
  // Louder in the middle, like a voice.
  [...wave.children].forEach((bar, i, { length }) => {
    const peak = 1 - Math.abs(i - (length - 1) / 2) / length;
    bar.style.transform = `scaleY(${loud ? 0.15 + Math.random() * 0.85 * peak : 0.12})`;
  });
}, 130);

// ---------- Form styles ----------

const STYLES = { thread: "Thread", headline: "Headline", redline: "Redline", ledger: "Ledger" };
function wear(style) {
  $("#pile").dataset.style = style;
  for (const button of $("#styles").children) button.ariaPressed = String(button.value === style);
  try {
    localStorage.setItem("form-style", style);
  } catch {}
}
$("#styles").append(...Object.entries(STYLES).map(([value, textContent]) => el("button", { type: "button", value, textContent, onclick: () => wear(value) })));
let saved = null;
try {
  saved = localStorage.getItem("form-style");
} catch {}
wear(Object.hasOwn(STYLES, saved ?? "") ? saved : "thread");

// ---------- Calls ----------

// "form" or "route": what to look at after the call.
function look(at) {
  body.dataset.look = at;
  $("#look").textContent = at === "route" ? "See the forms" : "What next?";
  scrollTo(0, 0);
}

// How the page follows a call: "typed" here, "watch" for a phone call, or "sample".
function begin(mode, save) {
  call?.abort();
  call = new AbortController();
  hangUp = next = ringBack = null;
  const page = new CallPage(call.signal, speaking, { save });
  Object.assign(body.dataset, { call: "live", mode, form: mode === "sample" ? "closed" : "open" });
  look("form");
  $("#look").hidden = $("#ring-back").hidden = true;
  $("#say").hidden = mode !== "typed";
  $("#again").textContent = mode === "watch" ? "Close" : "Start again";
  $("#sample-code").value = "";
  $("#code-help").textContent = "";
  page.instant = mode === "sample";
  speaking("connecting");
  return { page, signal: call.signal };
}

const connect = (path) => new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${path}`);

// Shows what the server says about a call: the words of both sides, and the forms.
function follower(page, signal) {
  let reply = null;
  let calls = 1;
  const endLine = () => {
    reply?.finish();
    reply = null;
  };
  return {
    endLine,
    show(message) {
      if (message.type === "form") {
        const { type, workType, urgent, early, fastTrack, id, text, quote, quiet } = message.event;
        page.do(workType ? [type, workType, urgent, early, fastTrack] : [type, id, text, quote, quiet]);
      } else if (message.type === "line") {
        endLine();
        page.line(message.who, message.text).finish();
        speaking(message.who === "caller" ? "thinking" : "caller");
      } else if (message.type === "text") {
        speaking("agent");
        reply ??= page.line("agent");
        if (message.token) reply.add(message.token);
        if (message.last) {
          endLine();
          speaking("caller");
        }
      } else if (message.type === "resume") {
        calls += 1;
        endLine();
        resume(page);
      } else if (message.type === "end") {
        const ended = calls;
        page.pen.then(() => ended === calls && finish(page, signal)).catch(unlessStopped(signal));
      }
    },
  };
}

// The caller rang back, and the same forms go on.
function resume(page) {
  page.note("You rang back");
  body.dataset.call = "live";
  look("form");
  next = null;
  $("#look").hidden = $("#ring-back").hidden = true;
  $("#say").hidden = body.dataset.mode !== "typed";
  page.do(["welcomeBack"]);
  speaking("connecting");
}

function finish(page, signal) {
  speaking("done");
  body.dataset.call = "done";
  $("#say").hidden = true;
  const outcome = page.outcome();
  const button = outcome.matters.length ? $("#look") : $("#again");
  button.hidden = false;
  $("#ring-back").hidden = !ringBack || !outcome.matters.length;
  button.focus({ preventScroll: true });
  next = () => showHandoff(outcome, signal).catch(unlessStopped(signal));
}
const unlessStopped = (signal) => (err) => {
  if (!signal.aborted) throw err;
};

// A real conversation with the agent, typed instead of spoken.
function startTyped() {
  const send = (message) => socket.readyState === WebSocket.OPEN && socket.send(JSON.stringify(message));
  const { page, signal } = begin("typed", (id, text) => send({ type: "edit", id, text }));
  const { show, endLine } = follower(page, signal);
  const caller = crypto.randomUUID(); // stands for the caller's number
  let socket = null;
  signal.addEventListener("abort", () => socket.close(), { once: true });

  function dial() {
    const line = (socket = connect("/talk"));
    line.onopen = () => send({ type: "start", changes, caller });
    line.onmessage = ({ data }) => signal.aborted || line !== socket || show(JSON.parse(data));
    line.onclose = () => {
      if (signal.aborted || line !== socket || body.dataset.call !== "live") return;
      page.line("agent", "The call was cut off. Check that the server is running, then start again.");
      finish(page, signal);
    };
  }
  dial();

  ringBack = () => {
    socket.close();
    show({ type: "resume" });
    dial();
    $("#words").focus({ preventScroll: true });
  };

  // The server saves what the caller said, then says that the call has ended.
  hangUp = () => {
    if (!page.outcome().matters.length) return false;
    speaking("saving");
    $("#say").hidden = true;
    page.stopTyping();
    send({ type: "hangup" });
    return true;
  };

  $("#say").onsubmit = (event) => {
    event.preventDefault();
    const text = $("#words").value.trim();
    if (!text || socket.readyState !== WebSocket.OPEN) return;
    $("#words").value = "";
    endLine(); // speaking over the agent starts a new line
    page.line("caller", text).finish();
    speaking("thinking");
    send({ type: "prompt", text });
  };
  $("#words").focus({ preventScroll: true });
}

// A phone call, opened on a screen with the code that the agent gave.
function watch(code) {
  const say = (text) => ($("#code-help").textContent = text);
  say("Looking for your call");
  const socket = connect("/watch");
  let follow = null;
  socket.onopen = () => socket.send(JSON.stringify({ type: "join", code }));
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.type === "wrong") return say("We can’t find a call with that code. Check it and try again.");
    if (message.type !== "joined") return follow?.show(message);
    say("");
    $("#code").value = "";
    const { page, signal } = begin("watch", (id, text) => socket.readyState === WebSocket.OPEN && socket.send(JSON.stringify({ type: "edit", id, text })));
    signal.addEventListener("abort", () => socket.close(), { once: true });
    const { show } = follower(page, signal);
    follow = { show: (next) => signal.aborted || show(next) };
    // Catch up at once, then write each new answer as it comes.
    page.instant = true;
    for (const past of message.history) show(past);
    page.pen = page.pen.then(() => (page.instant = false));
  };
  socket.onclose = () => {
    if (!follow) {
      if ($("#code-help").textContent === "Looking for your call") say("We can’t reach the call. Try again in a moment.");
    } else if (body.dataset.mode === "watch" && body.dataset.call === "live") $("#status").textContent = "Connection lost";
  };
}

async function playSample() {
  const { page, signal } = begin("sample");
  $("#end").focus({ preventScroll: true });
  try {
    await pause(1100, signal);
    for (const line of SAMPLE_CALL) {
      if (line.drop) {
        await page.pen;
        page.note(line.drop);
        speaking("dropped");
        await pause(2200, signal);
        page.note(line.back);
        speaking("connecting");
        await pause(1300, signal);
        continue;
      }
      if (line.who === "caller" || line.settled) await page.pen; // the caller waits for the question, not the pen
      if (line.asking) page.do(["asking", line.asking]);
      await page.say({ ...line, say: line.say.replace("{name}", name) });
      for (const step of line.then ?? []) page.do(step);
      await pause(line.who === "agent" ? 550 : 350, signal);
    }
    await page.pen;
    finish(page, signal);
  } catch (err) {
    unlessStopped(signal)(err);
  }
}

function goHome() {
  call?.abort();
  body.dataset.call = "idle";
  $("#start").focus({ preventScroll: true });
}

// Speaking in the browser needs the Twilio connection. Until then, calls are
// typed on a developer's computer, and everywhere else this plays the sample.
$("#start").textContent = typedCalls ? "Start a typed call" : "Watch a sample call";
$("#sample").hidden = !typedCalls;
// Nobody talks to the AI before they accept what it is.
const before = $("#before");
before.addEventListener("close", () => before.returnValue === "start" && startTyped());
$("#start").addEventListener("click", () => {
  if (!typedCalls) return playSample();
  before.returnValue = "";
  before.showModal();
});
$("#sample").addEventListener("click", playSample);
$("#open-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const code = $("#code").value.replace(/\D/g, "");
  if (code.length === 6) watch(code);
  else $("#code-help").textContent = "The code has six digits.";
});
$("#look").addEventListener("click", () => {
  look(body.dataset.look === "route" ? "form" : "route");
  next?.();
  next = null;
});
$("#end").addEventListener("click", () => {
  if (!hangUp?.()) goHome();
});
$("#ring-back").addEventListener("click", () => ringBack?.());
$("#again").addEventListener("click", goHome);

// ---------- Pages ----------

function show() {
  // A link with a code opens the form at once.
  const [, code] = /^#(\d{6})$/.exec(location.hash) ?? [];
  if (code) {
    history.replaceState(null, "", "#call");
    watch(code);
  }
  const page = location.hash === "#questions" ? "questions" : "call";
  for (const view of document.querySelectorAll(".view")) view.hidden = view.id !== `view-${page}`;
  for (const tab of document.querySelectorAll(".pages a")) {
    if (tab.hash === `#${page}`) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
  }
  scrollTo(0, 0);
}
addEventListener("hashchange", show);
draw();
show();
