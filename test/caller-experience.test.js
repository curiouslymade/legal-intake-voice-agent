import { test } from "node:test";
import assert from "node:assert/strict";
import { createCall } from "../src/call.js";
import { Callbacks } from "../src/callbacks.js";
import { renderInbox } from "../src/inbox.js";
import { Keypad } from "../src/keypad.js";
import { callContext } from "../src/prompts.js";
import { findReference, newReference, REFERENCE_WORDS } from "../src/reference.js";
import { createWsToken } from "../src/security.js";
import { buildServer } from "../src/server.js";
import { openStore } from "../src/store.js";
import { checkInstruction, createIntakeTools, NOT_ASKED_URGENT } from "../src/tools.js";
import { buildTwiml } from "../src/twiml.js";
import { CallSession, fixedLines, STILL_THERE_LINE } from "../src/voice-agent.js";
import { endTurn, fakeAnthropic, instructionInput, silentLog, testConfig, textEvents, toolTurn } from "./helpers.js";

const now = new Date("2026-12-15T10:00:00Z");
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const answer = (id, text) => ({ id, answer: text, change: "new", quote: "" });
const say = (text) => ({ events: textEvents(text), final: endTurn(text) });
const use = (tool, input, text) => ({ events: textEvents(text), final: toolTurn(tool, input, text) });
const lastToolResult = (anthropic, request) => anthropic.requests[request].messages.at(-1).content[0];

// ---------- Three-word reference ----------

test("a reference is three different-sounding words, and is found in what a caller says", () => {
  assert.equal(REFERENCE_WORDS.length, 256);
  assert.equal(new Set(REFERENCE_WORDS).size, 256);
  assert.match(newReference(), /^[a-z]+ [a-z]+ [a-z]+$/);
  assert.equal(findReference("Yes, it's Amber, rivers. Lantern."), "amber river lantern");
  assert.equal(findReference("I think it was cactus walrus oasis"), "cactus walrus oasis", "words that end in s stay as they are");
  assert.equal(findReference("amber and river"), "");
  assert.equal(findReference(""), "");
});

function line() {
  const store = openStore();
  const callbacks = new Callbacks({ store });
  const call = (callSid, from, steps, fills = []) => {
    const anthropic = fakeAnthropic(steps, fills);
    const made = createCall({ callSid, from, callerKey: from, callbacks, send() {}, anthropic, config: testConfig, store, log: silentLog, endDelay: () => 0 });
    return Object.assign(made, { anthropic });
  };
  return { store, callbacks, call };
}

test("the caller hears the reference at the end, and can carry on from another number with it", async () => {
  const p = line();
  const first = p.call("CA1", "+447700900123", [say("Have I got that right?"), use("submit_instruction", instructionInput(), "I'll pass that on."), say("Goodbye.")], [
    { matters: ["employment"], answers: [answer("YOU-01", "Chloe Evans")] },
  ]);
  await first.handlePrompt("Redfern sacked me.");
  await first.filler.settled();
  await first.handlePrompt("Yes, that's right.");
  const result = JSON.parse(lastToolResult(first.anthropic, 2).content);
  assert.equal(result.reference_words, first.reference);
  assert.equal(p.store.listInstructions()[0].referenceWords, first.reference);
  await first.close();

  const words = first.reference.split(" ");
  const second = p.call("CA2", "+447700900999", [use("resume_call", { reference: `It's ${words.join(", ")}.` }, "Welcome back."), say("What would you like to add?")]);
  await second.handlePrompt(`My reference is ${words.join(" ")}.`);
  const resumed = lastToolResult(second.anthropic, 1);
  assert.equal(resumed.is_error, undefined);
  assert.match(JSON.parse(resumed.content).earlier_call, /Redfern sacked me/);
  assert.equal(second.reference, first.reference, "the reference stays with the matter");
  assert.equal(second.filler.answers.get("YOU-01"), "Chloe Evans");
  await second.close();
  p.store.close();
});

test("a call from a withheld number can be found by its reference, and by nothing else", async () => {
  const p = line();
  const first = p.call("CA1", "", [say("What was your job?")], [{ matters: ["employment"], answers: [answer("YOU-01", "Chloe Evans")] }]);
  await first.handlePrompt("Redfern sacked me.");
  await first.close();
  assert.equal(p.callbacks.find(""), null);
  const second = p.call("CA2", "+447700900999", [use("resume_call", { reference: first.reference }, "Welcome back."), say("What was your job?")]);
  await second.handlePrompt(first.reference);
  assert.equal(lastToolResult(second.anthropic, 1).is_error, undefined);
  await second.close();
  p.store.close();
});

test("a wrong reference finds nothing, and a third try is refused", async () => {
  const p = line();
  const call = p.call("CA1", "+447700900123", [
    use("resume_call", { reference: "zebra zebra zebra" }, ""),
    use("resume_call", { reference: "hello" }, ""),
    use("resume_call", { reference: "amber river lantern" }, ""),
    say("What has happened?"),
  ]);
  await call.handlePrompt("Zebra zebra zebra.");
  assert.match(lastToolResult(call.anthropic, 1).content, /No call from the last 24 hours has that reference/);
  assert.match(lastToolResult(call.anthropic, 2).content, /No call from the last 24 hours/);
  assert.match(lastToolResult(call.anthropic, 3).content, /Do not try another reference/);
  await call.close();
  p.store.close();
});

// ---------- Urgent fast track ----------

test("on the fast track, questions that were not asked are passed on as such", () => {
  const input = instructionInput({ fast_track: true, caller_email: "", urgency: "standard", urgency_reason: "Tribunal hearing on 18 December" });
  input.answers = [];
  const result = checkInstruction(input, now);
  assert.equal(result.fastTrack, true);
  assert.equal(result.urgent, true);
  assert.equal(result.callerEmail, NOT_ASKED_URGENT);
  assert.equal(result.answers.find((a) => a.id === "EMP-03").answer, NOT_ASKED_URGENT);
  assert.throws(() => checkInstruction({ ...input, caller_phone: "" }, now), /caller_phone is missing/, "the team still needs a number to call");
});

test("a hearing in the next seven days goes on the fast track, even if the model did not say so", () => {
  const at = (date) => checkInstruction(instructionInput({ urgency: "standard", key_dates: [{ event: "Hearing", date }] }), now);
  assert.equal(at("2026-12-20").fastTrack, true);
  assert.equal(at("2026-12-30").fastTrack, false);
  assert.equal(at("2026-12-30").urgent, true);
  assert.throws(() => checkInstruction(instructionInput({ answers: [], key_dates: [{ event: "Hearing", date: "2026-12-20" }] }), now), /Required answers are missing/, "only the agent can skip questions");
});

test("the inbox puts fast-track matters first, with the caller's reference", () => {
  const store = openStore();
  const save = (callSid, data) => store.saveInstruction({ callSid, workType: "employment", data: { ...checkInstruction(instructionInput(), now), ...data } });
  save("CA1", { urgent: true });
  save("CA2", { urgent: true, fastTrack: true, referenceWords: "amber river lantern" });
  const html = renderInbox({ instructions: store.listInstructions(), version: store.version(), firmName: "Example Legal", nonce: "n" });
  assert.ok(html.indexOf("Call back within the hour") < html.indexOf(">Urgent<"));
  assert.match(html, /Caller&#39;s reference|Caller's reference/);
  assert.match(html, /amber river lantern/);
  store.close();
});

// ---------- Progress cues ----------

test("the form notes say how many answers are left", async () => {
  const anthropic = fakeAnthropic([say("What was your job?")], [{ matters: ["employment"], answers: [answer("YOU-01", "Chloe Evans")] }]);
  const call = createCall({ callSid: "CA1", from: "", send() {}, anthropic, config: testConfig, store: openStore(), log: silentLog, endDelay: () => 0 });
  await call.filler.settled();
  await call.handlePrompt("I'm Chloe Evans and they sacked me.");
  await call.filler.settled();
  await call.handlePrompt("Supervisor.");
  const notes = anthropic.requests.map((request) => request.messages.at(-1).content).join("\n");
  assert.match(notes, /Still needed: .*Answers left: \d+\./);
  await call.close();
});

// ---------- Keypad ----------

test("keys become one entry at hash or after a pause, and star clears", async () => {
  const entries = [];
  const keypad = new Keypad({ onEntry: (digits) => entries.push(digits), pauseMs: 20 });
  for (const key of "0770#") keypad.press(key);
  for (const key of "12*34x") keypad.press(key);
  await wait(30);
  keypad.press("#");
  assert.deepEqual(entries, ["0770", "34"]);
  keypad.close();
});

test("a phone call turns on the keypad and every extra language", () => {
  const twiml = buildTwiml(testConfig, "token");
  assert.match(twiml, /dtmfDetection="true"/);
  assert.match(twiml, /<Language code="pl-PL" \/><Language code="es-ES" \/><\/ConversationRelay>/);
  assert.doesNotMatch(twiml, /<Language code="en-GB"/);
  assert.doesNotMatch(buildTwiml({ ...testConfig, languages: ["en-GB"] }), /<Language/);
  const context = callContext({ firmName: "Example Legal", keypad: true, languages: testConfig.languages, now });
  assert.match(context, /The caller has a keypad\./);
  assert.match(context, /Languages: English \(en-GB\), Polish \(pl-PL\), Spanish \(es-ES\)\./);
});

test("digits typed on the phone reach the agent as one turn", async () => {
  const anthropic = fakeAnthropic([say("Thank you.")]);
  const store = openStore();
  const app = await buildServer({ config: testConfig, anthropic, store, logger: false });
  await app.ready();
  const ws = await app.injectWS(`/ws?token=${encodeURIComponent(createWsToken(testConfig.wsTokenSecret, "CA42"))}`);
  const done = new Promise((resolve) => ws.on("message", (data) => JSON.parse(data.toString()).last && resolve()));
  ws.send(JSON.stringify({ type: "setup", callSid: "CA42", from: "+15551234567" }));
  for (const digit of "07700#") ws.send(JSON.stringify({ type: "dtmf", digit }));
  await done;
  assert.match(anthropic.requests[0].messages.at(-1).content, /^\[Keypad: 07700\]/);
  assert.match(anthropic.requests[0].system[1].text, /The caller has a keypad\./);
  ws.terminate();
  await app.close();
  store.close();
});

// ---------- Other languages ----------

test("the agent can switch the line to another language, and the fixed lines follow", async () => {
  const sent = [];
  const anthropic = fakeAnthropic([use("switch_language", { language: "pl-PL" }, ""), say("Co się stało?")]);
  const call = createCall({ callSid: "CA1", from: "", send: (m) => sent.push(m), anthropic, config: testConfig, store: openStore(), log: silentLog, endDelay: () => 0, silenceMs: 20 });
  await call.handlePrompt("Czy mówi pan po polsku?");
  assert.deepEqual(sent[0], { type: "language", ttsLanguage: "pl-PL", transcriptionLanguage: "pl-PL" });
  assert.match(lastToolResult(anthropic, 1).content, /Still call submit_instruction in English/);
  assert.ok(call.filler.transcript.some(({ who, text }) => who === "note" && text === "The call changed to Polish."));
  await wait(30);
  assert.deepEqual(sent.at(-1), { type: "text", token: fixedLines("pl-PL").stillThere, last: true });
  await call.close();
});

test("only the languages of the line are offered, and a line with one language has no switch", async () => {
  const tools = (languages) => createIntakeTools({ languages, store: openStore() }).map((tool) => tool.definition.name);
  assert.ok(tools(["en-GB", "pl-PL"]).includes("switch_language"));
  assert.ok(!tools(["en-GB"]).includes("switch_language"));
  const [switcher] = createIntakeTools({ languages: ["en-GB", "pl-PL"] }).filter((tool) => tool.definition.name === "switch_language");
  await assert.rejects(switcher.run({ language: "de-DE" }), /must be one of: en-GB, pl-PL/);
  assert.equal(fixedLines("de-DE").stillThere, STILL_THERE_LINE, "a language with no lines gets English");
});

test("a session that starts in English uses the English lines", () => {
  const session = new CallSession({ callSid: "CA1", from: "", send() {}, anthropic: fakeAnthropic([]), config: testConfig, log: silentLog });
  assert.equal(session.language, "en-GB");
  session.close();
});
