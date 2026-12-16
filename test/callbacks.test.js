import { test } from "node:test";
import assert from "node:assert/strict";
import { createCall } from "../src/call.js";
import { callerKey, Callbacks, firstNameOf } from "../src/callbacks.js";
import { LiveCalls } from "../src/live-calls.js";
import { welcomeGreeting } from "../src/prompts.js";
import { computeTwilioSignature } from "../src/security.js";
import { buildServer } from "../src/server.js";
import { openStore } from "../src/store.js";
import { endTurn, fakeAnthropic, instructionInput, silentLog, testConfig, textEvents, toolTurn } from "./helpers.js";

const NUMBER = "+447700900123";
const answer = (id, text, change = "new") => ({ id, answer: text, change, quote: "" });
const say = (text) => ({ events: textEvents(text), final: endTurn(text) });
const use = (tool, input, text) => ({ events: textEvents(text), final: toolTurn(tool, input, text) });

function phone() {
  const store = openStore();
  const callbacks = new Callbacks({ store });
  const call = (callSid, steps, fills, extra = {}) => {
    const anthropic = fakeAnthropic(steps, fills);
    const forms = [];
    const made = createCall({
      callSid, from: NUMBER, callerKey: NUMBER, earlier: callbacks.find(NUMBER), callbacks, send() {}, anthropic,
      config: testConfig, store, log: silentLog, endDelay: () => 0, onForm: (e) => forms.push(e), ...extra,
    });
    return Object.assign(made, { anthropic, forms });
  };
  return { store, callbacks, call };
}

// Sacked, gives a name, and the line drops after the agent asks for the job title.
async function droppedCall(p) {
  const first = p.call("CA1", [say("What was your job?")], [{}, { matters: ["employment"], answers: [answer("YOU-01", "Ms Chloe Evans"), answer("EMP-04", "Dismissed 30 October 2026")] }]);
  await first.handlePrompt("Redfern sacked me. I'm Chloe Evans.");
  await first.filler.settled();
  first.edit("EMP-02", "Redfern Retail Ltd");
  return first;
}

test("only a real number identifies a caller", () => {
  assert.equal(callerKey(NUMBER), NUMBER);
  for (const number of ["", undefined, "anonymous", "+266696687", "+86282452253", "client:paul"]) assert.equal(callerKey(number), "");
  assert.equal(firstNameOf("Dr Chloe Evans"), "Chloe");
  for (const name of ["", "Not known", "Would rather not say", "07700"]) assert.equal(firstNameOf(name), "");
});

test("the greeting asks who it is, and says nothing about the earlier call", () => {
  assert.match(welcomeGreeting("Example Legal", { firstName: "Chloe", finished: false }), /transcribed\. It looks like we were cut off\. Is that Chloe\?$/);
  assert.doesNotMatch(welcomeGreeting("Example Legal", { firstName: "Chloe", finished: true }), /cut off/);
  assert.match(welcomeGreeting("Example Legal", { firstName: "", finished: false }), /ringing back about your earlier call\?$/);
});

test("a caller who rings back carries on, in the same record", async () => {
  const p = phone();
  const first = await droppedCall(p);
  await first.close();
  assert.equal(p.store.listInstructions()[0].unconfirmed, true);

  const complete = instructionInput({ caller_name: "Chloe Evans" });
  complete.answers = complete.answers.filter((a) => a.id !== "EMP-02");
  const second = p.call("CA2", [use("resume_call", {}, "Welcome back, Chloe."), say("What was your job? Have I got that right?"), use("submit_instruction", complete, "I'll pass that on."), say("Done.")], [{}, { answers: [answer("YOU-01", "Chloe")] }]);
  assert.match(second.anthropic.fillRequests[0].messages[0].content, /This number rang before\. That call was cut off\. The caller was Chloe\./);
  assert.doesNotMatch(second.anthropic.fillRequests[0].messages[0].content, /Redfern/, "nothing about the earlier call before they confirm");
  await second.handlePrompt("Yes, it's me.");
  await second.filler.settled();

  const result = JSON.parse(second.anthropic.requests[1].messages.at(-1).content[0].content);
  assert.match(result.earlier_call, /Caller: Redfern sacked me[\s\S]*Agent: What was your job\?/);
  assert.ok(result.on_the_forms.includes("Employer and size: Redfern Retail Ltd"));
  assert.equal(second.filler.answers.get("YOU-01"), "Ms Chloe Evans", "a bare first name does not replace the full name");
  assert.deepEqual(second.forms.filter((e) => e.type === "matter"), [{ type: "matter", workType: "employment" }]);

  await second.handlePrompt("Store supervisor. Yes, that's right.");
  const all = p.store.listInstructions();
  assert.equal(all.length, 1, "the unfinished record is completed, not repeated");
  assert.equal(all[0].unconfirmed, undefined);
  assert.equal(all[0].answers.find((a) => a.id === "EMP-02").answer, "Redfern Retail Ltd", "what they typed on the first call still counts");
  await second.close();
  assert.deepEqual(p.callbacks.find(NUMBER), { callSid: "CA2", firstName: "Chloe", finished: true });
  p.store.close();
});

test("ringing back at once works while the first call is still open", async () => {
  const p = phone();
  await droppedCall(p);
  await new Promise((resolve) => setImmediate(resolve));
  const second = p.call("CA2", [use("resume_call", {}, "Welcome back."), say("What was your job?")], []);
  await second.handlePrompt("Yes.");
  assert.equal(second.filler.answers.get("EMP-04"), "Dismissed 30 October 2026");
  await second.close();
  assert.equal(p.store.listInstructions().length, 1);
  p.store.close();
});

test("somebody else on the same number starts again, and sees nothing of the earlier call", async () => {
  const p = phone();
  await (await droppedCall(p)).close();
  const second = p.call("CA2", [say("What has happened?")], [{}, { matters: ["real_estate"], answers: [answer("YOU-01", "Mark Ellis")] }]);
  for (const words of ["No, this is Mark.", "My landlord wants me out.", "Mark Ellis."]) {
    await second.handlePrompt(words);
    await second.filler.settled();
  }
  const sentToModel = JSON.stringify([second.anthropic.requests, second.anthropic.fillRequests, second.forms]);
  assert.doesNotMatch(sentToModel, /Redfern Retail Ltd|Dismissed 30 October/);
  assert.ok(second.forms.some((e) => e.text === "Mark Ellis"));
  await second.close();
  p.store.close();
});

test("a call with no earlier call cannot resume one", async () => {
  const p = phone();
  const call = p.call("CA1", [use("resume_call", {}, "Hello."), say("What has happened?")], []);
  await call.handlePrompt("Hi.");
  assert.equal(call.anthropic.requests[1].messages.at(-1).content[0].is_error, true);
  await call.close();
  assert.equal(p.callbacks.find(NUMBER), null, "a bare hello is not worth remembering");
  p.store.close();
});

test("a call is forgotten after a day", () => {
  const store = openStore();
  const now = new Date();
  store.rememberCall({ caller: NUMBER, callSid: "CA1", state: { answers: [] }, now: new Date(now - 23 * 3600_000) });
  assert.equal(store.findCall(NUMBER).callSid, "CA1");
  assert.equal(store.findCall(NUMBER, null, new Date(now.getTime() + 2 * 3600_000)), null);
  store.close();
});

test("a screen that shows the first call goes on with the second, and both codes open it", () => {
  const calls = new LiveCalls();
  const edits = [];
  const socket = { OPEN: 1, readyState: 1, sent: [], on() {}, send: (m) => socket.sent.push(JSON.parse(m)) };
  const first = calls.open({ callSid: "CA1", greeting: "Hello" });
  first.form({ type: "matter", workType: "employment" });
  first.join(socket);
  calls.end(first);
  const second = calls.open({ callSid: "CA2", greeting: "Hello again", onEdit: (...edit) => edits.push(edit) });
  second.callerSaid("Yes");
  second.form({ type: "answer", id: "YOU-01", text: "Chloe" });
  assert.deepEqual(calls.resume(second, "CA1"), { onScreen: true, watched: true });
  assert.deepEqual(socket.sent.slice(1).map((m) => m.text ?? m.type), ["end", "resume", "Hello again", "Yes"]);
  second.form({ type: "asking", id: "EMP-03" });
  assert.equal(socket.sent.at(-1).event.id, "EMP-03");
  first.current.onEdit("YOU-01", "Chloe Evans");
  assert.equal(edits.length, 1);
  assert.equal(calls.find(first.code), calls.find(second.code));
  calls.end(first); // Twilio reports the dropped line late
  assert.equal(second.ended, false);
  assert.deepEqual(calls.resume(second, "CA0"), { onScreen: false, watched: true }, "an older call is not on a screen any more");
});

test("/twiml greets a caller who rings back, and passes the earlier call on", async () => {
  const store = openStore();
  const app = await buildServer({ config: testConfig, anthropic: fakeAnthropic([]), store, logger: false });
  const twiml = async () => {
    const params = { CallSid: "CA2", From: NUMBER };
    const signature = computeTwilioSignature(testConfig.twilioAuthToken, `https://${testConfig.publicDomain}/twiml`, params);
    const res = await app.inject({ method: "POST", url: "/twiml", headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": signature }, payload: new URLSearchParams(params).toString() });
    return res.body;
  };
  assert.doesNotMatch(await twiml(), /Parameter/);
  store.rememberCall({ caller: NUMBER, callSid: "CA1", state: { answers: [["YOU-01", "Chloe Evans"]], finished: false } });
  assert.match(await twiml(), /Is that Chloe\?".*<Parameter name="earlier" value="CA1" \/><\/ConversationRelay>/);
  await app.close();
  store.close();
});
