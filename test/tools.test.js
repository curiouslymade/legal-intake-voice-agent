import { test } from "node:test";
import assert from "node:assert/strict";
import { questionsFor, WORK_TYPES } from "../src/questionnaires.js";
import { VOICE_SYSTEM_PROMPT, callContext } from "../src/prompts.js";
import { openStore } from "../src/store.js";
import { checkInstruction, createIntakeTools } from "../src/tools.js";
import { instructionInput } from "./helpers.js";

const now = new Date("2026-12-15T10:00:00Z");

test("every question ID is unique and appears in the prompt", () => {
  const ids = Object.keys(WORK_TYPES).flatMap((type) => questionsFor(type).map((q) => q.id));
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.ok(VOICE_SYSTEM_PROMPT.includes(id), id);
});

test("the prompt is the same for every call, and the context carries what changes", () => {
  assert.doesNotMatch(VOICE_SYSTEM_PROMPT, /2026|Example Legal/);
  const context = callContext({ firmName: "Example Legal", from: "+447700900123", now });
  assert.match(context, /Tuesday,? 15 December 2026/);
  assert.match(context, /\+447700900123/);
});

test("accepts a complete instruction and chooses the team itself", () => {
  const result = checkInstruction(instructionInput(), now);
  assert.equal(result.team, "Employment team");
  assert.deepEqual(result.otherParties, ["Redfern Retail Ltd"]);
  assert.equal(result.answers[0].id, "EMP-01");
});

test("names every missing required answer, so the agent can ask for it", () => {
  const input = instructionInput();
  input.answers = input.answers.filter((a) => !["EMP-07", "EMP-14"].includes(a.id));
  assert.throws(() => checkInstruction(input, now), /missing: EMP-07, EMP-14/);
});

test("refuses unknown work types, foreign question IDs and bad dates", () => {
  assert.throws(() => checkInstruction({ ...instructionInput(), work_type: "toString" }, now), /work_type must be one of/);
  const foreign = instructionInput();
  foreign.answers.push({ id: "RE-01", answer: "Commercial" });
  assert.throws(() => checkInstruction(foreign, now), /do not belong to employment: RE-01/);
  assert.throws(() => checkInstruction(instructionInput({ key_dates: [{ event: "Dismissal", date: "last Friday" }] }), now), /YYYY-MM-DD/);
});

test("malformed input gives a message, not a crash", () => {
  for (const input of [undefined, null, {}, { work_type: "other" }, { work_type: "other", answers: "x", other_parties: "y", key_dates: [null] }]) {
    assert.throws(() => checkInstruction(input, now), (err) => err.constructor === Error);
  }
});

test("a close future date makes a matter urgent even if the model says standard", () => {
  const at = (date) => checkInstruction(instructionInput({ urgency: "standard", urgency_reason: "", key_dates: [{ event: "Hearing", date }] }), now);
  assert.equal(at("2027-01-20").urgent, true);
  assert.equal(at("2027-01-20").urgencyReason, "Hearing: 2027-01-20");
  assert.equal(at("2026-12-15").urgent, true, "today counts");
  assert.equal(at("2027-09-01").urgent, false);
  assert.equal(at("2026-11-30").urgent, false, "past dates are left to the model");
  assert.equal(at("2027-01").urgent, false, "a vague date is left to the model");
});

test("submitting the same matter twice on a call replaces the record", async () => {
  const store = openStore();
  const submitted = [];
  const [submit] = createIntakeTools({ store, onSubmitted: (i) => submitted.push(i) });
  const context = { callSid: "CA1", from: "+447700900123" };

  await submit.run(instructionInput(), context);
  const before = store.version();
  await new Promise((resolve) => setTimeout(resolve, 5));
  await submit.run(instructionInput({ caller_name: "Chloe Evans-Reid" }), context);
  await submit.run(instructionInput(), { ...context, callSid: "CA2" });

  const all = store.listInstructions();
  assert.equal(all.length, 2);
  assert.equal(all.find((i) => i.callSid === "CA1").callerName, "Chloe Evans-Reid");
  assert.equal(submitted[0].reference, submitted[1].reference);
  assert.notEqual(store.version(), before);
  store.close();
});

test("a repeat of the shared page in the answers is ignored, not refused", () => {
  const input = instructionInput();
  input.answers.push({ id: "YOU-06", answer: "Redfern Retail Ltd" });
  assert.ok(!checkInstruction(input, now).answers.some((a) => a.id === "YOU-06"));
});

test("an optional question that nobody asked is left out", () => {
  const input = instructionInput();
  input.answers.push({ id: "EMP-13", answer: "declined" }, { id: "EMP-12", answer: "Contract" });
  const ids = checkInstruction(input, now).answers.map((a) => a.id);
  assert.ok(ids.includes("EMP-12") && ids.includes("EMP-14"), "a required question keeps its unknown");
  assert.ok(!ids.includes("EMP-13"));
});
