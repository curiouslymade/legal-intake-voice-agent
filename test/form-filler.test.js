import { test } from "node:test";
import assert from "node:assert/strict";
import { buildServer } from "../src/server.js";
import { createCall } from "../src/call.js";
import { FormFiller } from "../src/form-filler.js";
import { openStore } from "../src/store.js";
import { createIntakeTools } from "../src/tools.js";
import { endTurn, fakeAnthropic, instructionInput, silentLog, testConfig, textEvents, toolTurn } from "./helpers.js";

const answer = (id, text, change = "new", quote = "") => ({ id, answer: text, change, quote });

function newFiller(fills) {
  const anthropic = fakeAnthropic([], fills);
  const events = [];
  const filler = new FormFiller({ callSid: "CA1", from: "", anthropic, config: testConfig, log: silentLog, emit: (e) => events.push(e) });
  return { filler, events, anthropic };
}

test("opens a form before it writes on it, and fills in the shared page behind it", async () => {
  const { filler, events } = newFiller([
    { matters: ["employment"], answers: [answer("EMP-02", "Redfern Retail Ltd", "new", "redfern retail"), answer("YOU-06", "Redfern Retail Ltd"), answer("RE-01", "Commercial")] },
  ]);
  filler.callerSaid("Redfern Retail sacked me.");
  await filler.settled();
  assert.deepEqual(events, [
    { type: "matter", workType: "employment" },
    { type: "answer", id: "EMP-02", text: "Redfern Retail Ltd", quote: "Redfern Retail", quiet: false },
    { type: "answer", id: "YOU-06", text: "Redfern Retail Ltd", quote: "", quiet: true },
  ], "and an answer for a form that is not open is dropped");
});

test("a correction replaces an answer, and a reworded answer does not", async () => {
  const { filler, events } = newFiller([
    { answers: [answer("YOU-01", "Chloe Evans")] },
    { answers: [answer("YOU-01", "Ms Chloe Evans")] },
    { answers: [answer("YOU-01", "Chloe Evans-Reid", "correction")] },
  ]);
  for (const said of ["Chloe Evans", "Yes", "Evans-Reid, actually"]) {
    filler.callerSaid(said);
    await filler.settled();
  }
  assert.deepEqual(events.map((e) => e.text), ["Chloe Evans", "Chloe Evans-Reid"]);
});

test("a note that nobody asked is not an answer", async () => {
  const { filler, events } = newFiller([{ answers: [answer("YOU-07", "Not stated"), answer("YOU-03", "Not known")] }]);
  filler.callerSaid("Hello.");
  await filler.settled();
  assert.deepEqual(events.map((e) => e.text), ["Not known"]);
});

test("words the caller did not say are never underlined", async () => {
  const { filler, events } = newFiller([{ answers: [answer("YOU-01", "Chloe", "new", "this call is transcribed")] }]);
  filler.callerSaid("I'm Chloe.");
  await filler.settled();
  assert.equal(events[0].quote, "");
});

test("turns that arrive during a pass share one more pass", async () => {
  const { filler, anthropic } = newFiller([{ delayMs: 20 }]);
  for (const said of ["One.", "Two.", "Three."]) filler.callerSaid(said);
  await filler.settled();
  assert.equal(anthropic.fillRequests.length, 2);
  assert.match(anthropic.fillRequests[1].messages[0].content, /Caller: Three\./);
});

test("a failure leaves the forms alone, and the next turn catches up", async () => {
  const { filler, events } = newFiller([{ error: new Error("down") }, { stop_reason: "refusal" }, { answers: [answer("YOU-01", "Chloe")] }]);
  for (const said of ["a", "b", "c"]) {
    filler.callerSaid(said);
    await filler.settled();
  }
  assert.equal(events.length, 1);
});

test("nothing is written after the call ends", async () => {
  const { filler, events } = newFiller([{ delayMs: 20, answers: [answer("YOU-01", "Chloe")] }]);
  filler.callerSaid("Chloe");
  filler.close();
  await filler.settled();
  assert.deepEqual(events, []);
});

test("the voice model gets notes once for each change, and the form fills gaps in the instruction", async () => {
  const input = instructionInput();
  input.answers = input.answers.filter((a) => a.id !== "EMP-07");
  const anthropic = fakeAnthropic(
    [
      { events: textEvents("Have I got that right?"), final: endTurn("Have I got that right?") },
      { events: textEvents("I'll record that."), final: toolTurn("submit_instruction", input, "I'll record that.") },
      { events: textEvents("Done."), final: endTurn("Done.") },
      { events: textEvents("Anything else?"), final: endTurn("Anything else?") },
      { events: textEvents("Bye."), final: endTurn("Bye.") },
    ],
    [{}, { matters: ["employment"], answers: [answer("EMP-07", "Not yet"), answer("EMP-14", "Compensation")] }],
  );
  const store = openStore();
  const forms = [];
  const call = createCall({ callSid: "CA1", from: "", send() {}, anthropic, config: testConfig, store, log: silentLog, onForm: (e) => forms.push(e) });

  await call.handlePrompt("They sacked me.");
  await call.filler.settled();
  await call.handlePrompt("Yes, that's right.");
  await call.handlePrompt("Great.");
  await call.handlePrompt("Thanks.");

  const said = anthropic.requests.at(-1).messages.filter((m) => typeof m.content === "string").map((m) => m.content);
  assert.match(said[1], /^\[Form notes\. Answered: Employment: ACAS contacted; Outcome they want\. Still needed: .*Full name/);
  assert.match(said[2], /Answered: nothing yet\. .*not recorded yet: none\.\]\n\nGreat\.\n/, "a recorded matter is off the list");
  assert.match(said[3], /^Thanks\.\n/, "no change, no note");
  const [saved] = store.listInstructions();
  assert.equal(saved.answers.find((a) => a.id === "EMP-07").answer, "Not yet");
  assert.equal(saved.answers.find((a) => a.id === "EMP-14").answer, "Compensation", "a real answer beats unknown");
  assert.deepEqual(forms.at(-1), { type: "sent", workType: "employment", urgent: true });
  call.close();
  store.close();
});

test("the call cannot end until each matter is recorded, but the reminder comes only once", async () => {
  const open = ["other"];
  const ended = [];
  const [, endCall] = createIntakeTools({ store: null, unrecorded: () => open });
  const run = () => endCall.run({}, { endCall: () => ended.push(1) });
  await assert.rejects(run, /not recorded: other/);
  assert.equal(ended.length, 0);
  await run();
  assert.equal(ended.length, 1);
});

test("a recorded matter leaves the list", async () => {
  const { filler } = newFiller([{ matters: ["employment", "other"] }]);
  filler.callerSaid("They sacked me, and I had an accident.");
  await filler.settled();
  filler.markRecorded("employment");
  assert.deepEqual(filler.unrecorded(), ["other"]);
  assert.match(filler.takeNotes(), /not recorded yet: Other matters\./);
});

async function talkServer(t, config) {
  const store = openStore();
  const anthropic = fakeAnthropic([{ events: textEvents("Hello."), final: endTurn("Hello.") }], [{}, { answers: [answer("YOU-01", "Chloe")] }]);
  const app = await buildServer({ config: { ...testConfig, ...config }, anthropic, store, logger: false });
  await app.ready();
  t.after(async () => (await app.close(), store.close()));
  return app;
}

test("typed calls work in insecure dev mode, from the same site only", async (t) => {
  const app = await talkServer(t, { insecureDevMode: true });
  const foreign = await app.injectWS("/talk", { headers: { host: "localhost:8090", origin: "https://elsewhere.example" } });
  assert.equal(await new Promise((resolve) => foreign.on("close", resolve)), 1008);

  const received = [];
  const ws = await app.injectWS("/talk", { headers: { host: "localhost:8090", origin: "http://localhost:8090" } });
  const done = new Promise((resolve) => ws.on("message", (data) => {
    received.push(JSON.parse(data.toString()));
    if (received.some((m) => m.type === "form") && received.some((m) => m.token === "Hello.")) resolve();
  }));
  ws.send(JSON.stringify({ type: "start" }));
  ws.send(JSON.stringify({ type: "prompt", text: "I'm Chloe." }));
  await done;
  assert.deepEqual(received.find((m) => m.type === "form").event, { type: "answer", id: "YOU-01", text: "Chloe", quote: "", quiet: false });
  ws.terminate();
  foreign.terminate();
});

test("typed calls do not exist in production", async (t) => {
  const app = await talkServer(t, {});
  assert.equal((await app.inject({ url: "/talk" })).statusCode, 404);
  assert.equal((await app.inject({ url: "/api/questionnaires" })).json().typedCalls, false);
});
