import { test } from "node:test";
import assert from "node:assert/strict";
import { createCall } from "../src/call.js";
import { LiveCalls, spokenCode } from "../src/live-calls.js";
import { callContext } from "../src/prompts.js";
import { buildServer } from "../src/server.js";
import { createWsToken } from "../src/security.js";
import { openStore } from "../src/store.js";
import { draftInstruction } from "../src/tools.js";
import { endTurn, fakeAnthropic, instructionInput, silentLog, testConfig, textEvents, toolTurn } from "./helpers.js";

const say = (text) => ({ events: textEvents(text), final: endTurn(text) });
const answer = (id, text) => ({ id, answer: text, change: "new", quote: "" });
const headers = { host: "example.ngrok.app", origin: "https://example.ngrok.app" };

// Collects the messages of a WebSocket, and waits for the one a test needs.
function listen(ws) {
  const received = [];
  const waiting = [];
  ws.on("message", (data) => {
    received.push(JSON.parse(data.toString()));
    for (const check of waiting) check();
  });
  const until = (wanted) =>
    new Promise((resolve) => {
      const check = () => {
        const found = received.find(wanted);
        if (found) resolve(found);
      };
      waiting.push(check);
      check();
    });
  return { received, until };
}

async function phoneCall(t, fills) {
  const store = openStore();
  const anthropic = fakeAnthropic([{ events: textEvents("What", " happened?"), final: endTurn("What happened?") }], fills);
  const app = await buildServer({ config: testConfig, anthropic, store, logger: false });
  await app.ready();
  // Injected sockets never finish the closing handshake, so drop the server's end.
  const drop = (sockets) => [...sockets].forEach((socket) => socket.terminate());
  t.after(async () => (drop(app.websocketServer.clients), await app.close(), store.close()));
  const phone = await app.injectWS(`/ws?token=${encodeURIComponent(createWsToken(testConfig.wsTokenSecret, "CA42"))}`);
  const [line] = app.websocketServer.clients;
  const heard = listen(phone);
  phone.send(JSON.stringify({ type: "setup", callSid: "CA42", from: "+15551234567" }));
  const say = (voicePrompt) => phone.send(JSON.stringify({ type: "prompt", voicePrompt, last: true }));
  say("They sacked me.");
  await heard.until((m) => m.last);
  const [, digits] = /Form code: "([a-z ,]+)"/.exec(anthropic.requests[0].system[1].text);
  const words = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
  const code = digits.split(/[ ,]+/).map((word) => words.indexOf(word)).join("");
  return { app, phone, hangUp: () => drop([line]), say, store, anthropic, code };
}

test("the agent gets the code in words", () => {
  assert.equal(spokenCode("048719"), "zero four eight, seven one nine");
  const context = callContext({ firmName: "Example Legal", from: "", formCode: "048719" });
  assert.match(context, /Form code: "zero four eight, seven one nine"/);
  assert.doesNotMatch(callContext({ firmName: "Example Legal", from: "" }), /Form code|can already see/);
});

test("a code opens the form of a phone call, with everything so far", async (t) => {
  const { app, hangUp, say, store, anthropic, code } = await phoneCall(t, [{}, { matters: ["employment"], answers: [answer("YOU-01", "Chloe Evens"), answer("EMP-04", "Dismissed 30 October 2026")] }]);
  const page = await app.injectWS("/watch", { headers });
  const screen = listen(page);
  page.send(JSON.stringify({ type: "join", code: `${code.slice(0, 3)} ${code.slice(3)}` }));
  const { history } = await screen.until((m) => m.type === "joined");
  assert.match(history[0].text, /Example Legal intake line/);
  const lines = history.filter((m) => m.type === "line").map((m) => `${m.who}: ${m.text}`);
  assert.deepEqual(lines.slice(1), ["caller: They sacked me.", "agent: What happened?"]);

  // The caller corrects the spelling, and the agent hears about it on the next turn.
  if (!history.some((m) => m.event?.id === "YOU-01")) await screen.until((m) => m.event?.id === "YOU-01");
  page.send(JSON.stringify({ type: "edit", id: "YOU-01", text: "  Chloe   Evans " }));
  await screen.until((m) => m.event?.text === "Chloe Evans");
  say("Hello?");
  await screen.until((m) => m.type === "line" && m.text === "Hello?");
  await screen.until((m) => m.type === "text" && m.last);
  const note = anthropic.requests.at(-1).messages.at(-1).content;
  assert.match(note, /can now see the form/);
  assert.match(note, /use this exact spelling and do not check it: Full name: Chloe Evans\./);

  // Hanging up early still passes the matter on, and the form stays open.
  hangUp();
  const sent = await screen.until((m) => m.event?.type === "sent");
  assert.deepEqual(sent.event, { type: "sent", workType: "employment", urgent: true, early: true });
  await screen.until((m) => m.type === "end");
  assert.equal(store.listInstructions()[0].callerName, "Chloe Evans");
  page.send(JSON.stringify({ type: "edit", id: "YOU-03", text: "chloe@example.com" }));
  await screen.until((m) => m.event?.id === "YOU-03");
  const [saved] = store.listInstructions();
  assert.equal(saved.callerEmail, "chloe@example.com");
  assert.equal(saved.unconfirmed, true);
  page.terminate();
});

test("a wrong code, or another website, opens nothing", async (t) => {
  const { app, phone, code } = await phoneCall(t, []);
  const wrong = await app.injectWS("/watch", { headers });
  const screen = listen(wrong);
  wrong.send(JSON.stringify({ type: "join", code: code === "000000" ? "000001" : "000000" }));
  wrong.send(JSON.stringify({ type: "join", code }));
  // The server does not keep the process alive for the delay after a wrong code. A
  // listening server would, but an injected socket does not, and Node.js 22 then
  // ends the test before the socket closes.
  const keepAlive = setInterval(() => {}, 1000);
  await new Promise((resolve) => wrong.on("close", resolve));
  clearInterval(keepAlive);
  assert.deepEqual(screen.received, [{ type: "wrong" }], "one try for each connection");

  const foreign = await app.injectWS("/watch", { headers: { ...headers, origin: "https://elsewhere.example" } });
  assert.equal(await new Promise((resolve) => foreign.on("close", resolve)), 1008);
  for (const ws of [phone, wrong, foreign]) ws.terminate();
});

test("each call has its own code, which stops working a while after the call", async () => {
  const calls = new LiveCalls({ keepMs: 10 });
  const opened = Array.from({ length: 50 }, () => calls.open({ greeting: "Hello" }));
  assert.equal(new Set(opened.map((call) => call.code)).size, 50);
  for (const call of opened) assert.match(call.code, /^\d{6}$/);
  calls.end(opened[0]);
  assert.ok(calls.find(opened[0].code), "the caller can still read the form");
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(calls.find(opened[0].code), undefined);
  assert.ok(calls.find(opened[1].code));
});

function newCall(steps, fills) {
  const anthropic = fakeAnthropic(steps, fills);
  const store = openStore();
  const forms = [];
  const call = createCall({ callSid: "CA1", from: "+447700900123", send() {}, anthropic, config: testConfig, store, log: silentLog, endDelay: () => 0, onForm: (e) => forms.push(e) });
  return { call, store, forms };
}

test("what the caller typed wins over speech, also after a matter is recorded", async () => {
  const { call, store } = newCall(
    [
      say("Have I got that right?"),
      { events: textEvents("Right."), final: toolTurn("submit_instruction", instructionInput({ caller_name: "Chloe Evens" }), "Right.") },
      { events: textEvents("Done."), final: endTurn("Done.") },
    ],
    [{ matters: ["employment"] }, { answers: [{ ...answer("YOU-01", "Chloe Evens"), change: "correction" }] }],
  );
  await call.filler.settled();
  call.edit("YOU-01", "Chloe Evans");
  await call.handlePrompt("That is all.");
  await call.handlePrompt("Yes.");
  await call.filler.settled();
  assert.equal(call.filler.answers.get("YOU-01"), "Chloe Evans");
  assert.equal(store.listInstructions()[0].callerName, "Chloe Evans");

  call.edit("EMP-03", "Store manager, June 2023");
  call.edit("RE-01", "Commercial");
  const all = store.listInstructions();
  assert.equal(all.length, 1);
  assert.equal(all[0].answers.find((a) => a.id === "EMP-03").answer, "Store manager, June 2023");
  await call.close();
  assert.equal(store.listInstructions().length, 1, "a recorded matter is not saved again");
  store.close();
});

test("the code is offered once, in the same words, from the second turn", async () => {
  const heard = [];
  const anthropic = fakeAnthropic([say("What has happened?"), say("When was that?"), say("Anything else?")]);
  const store = openStore();
  const coded = createCall({ callSid: "CA2", from: "", send: (m) => heard.push(m.last ? "|" : m.token), anthropic, config: testConfig, store, log: silentLog, formCode: "482719" });
  for (const words of ["Hello?", "They sacked me.", "October."]) await coded.handlePrompt(words);
  const offer = "If you have a screen nearby, open our web page and enter four eight two, seven one nine. You can watch your form there, and fix anything I mishear.";
  assert.equal(heard.join(""), `What has happened?|${offer} When was that?|Anything else?|`);
  assert.match(anthropic.requests[1].messages.at(-1).content, /already started with: "If you have a screen/);
  assert.match(coded.filler.transcript.map((t) => t.text).join(), /four eight two/);
  await coded.close();
  store.close();
});

test("a matter that the caller does not want passed on is not saved", async () => {
  const end = (text) => ({ events: textEvents(text), final: toolTurn("end_call", {}, text) });
  const { call, store, forms } = newCall([end("Goodbye."), end("Goodbye.")], [{ matters: ["other"], answers: [answer("OTH-02", "An accident")] }]);
  await call.filler.settled();
  await call.handlePrompt("Forget it, please.");
  await call.close();
  assert.equal(store.listInstructions().length, 0);
  assert.ok(!forms.some((e) => e.type === "sent"));
  store.close();
});

test("an instruction from the form alone is urgent when a date is close", () => {
  const now = new Date("2026-12-15T10:00:00Z");
  const draft = (entries) => draftInstruction({ workType: "employment", answers: new Map(entries), from: "+15551234567", now });
  assert.equal(draft([["YOU-01", "Chloe"]]), null, "nothing about the matter, so nothing to pass on");
  const close = draft([["EMP-06", "30 October 2026"], ["YOU-04", "Redfern Retail Ltd, director"]]);
  assert.equal(close.urgencyReason, "Date it happened: 30 October 2026");
  assert.equal(close.callerPhone, "+15551234567");
  assert.equal(close.clientType, "business");
  assert.equal(draft([["EMP-06", "30 October 2024"]]).urgent, false);
});

test("nothing is recorded before the caller hears a summary, but the reminder comes only once", async () => {
  const submit = (text) => ({ events: textEvents(text), final: toolTurn("submit_instruction", instructionInput(), text) });
  const { call, store } = newCall([submit("I'll pass that on."), say("What else?"), submit("Passing it on."), say("Done.")], []);
  await call.handlePrompt("That's all.");
  assert.equal(store.listInstructions().length, 0);
  await call.handlePrompt("I have to go, just send it.");
  assert.equal(store.listInstructions().length, 1);
  await call.close();
  store.close();
});
