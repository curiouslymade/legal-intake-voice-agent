import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildServer } from "../src/server.js";
import { EVERY_CALL, questionsFor, SECTIONS, WORK_TYPES } from "../src/questionnaires.js";
import { openStore } from "../src/store.js";
import { SAMPLE_CALL } from "../public/sample-call.js";
import { fakeAnthropic, testConfig } from "./helpers.js";

test("serves the call page, its files and the questionnaires", async (t) => {
  const store = openStore();
  const app = await buildServer({ config: testConfig, anthropic: fakeAnthropic([]), store, logger: false });
  t.after(async () => (await app.close(), store.close()));

  const page = await app.inject({ url: "/" });
  assert.equal(page.statusCode, 200);
  const css = readFileSync(new URL("../public/app.css", import.meta.url), "utf8");
  const links = [...page.body.matchAll(/(?:href|src)="(\/[^"]+)"/g), ...css.matchAll(/url\("(\/[^"]+)"\)/g)].map((m) => m[1]);
  for (const url of [...links, "/shared.js", "/call-page.js", "/handoff.js", "/questions.js", "/sample-call.js"]) assert.equal((await app.inject({ url })).statusCode, 200, url);
  assert.equal((await app.inject({ url: "/fonts/../../package.json" })).statusCode, 404);

  assert.match(page.body, /<title>Example Legal<\/title>/);
  const { areas } = (await app.inject({ url: "/api/questionnaires" })).json();
  assert.equal(areas.employment.questions[0].label, "Employee or employer");
  assert.equal(areas.employment.questions[0].ask, undefined, "the agent's wording stays on the server");
});

test("every question has a form label and a known section", () => {
  for (const type of Object.keys(WORK_TYPES)) {
    for (const q of questionsFor(type)) assert.ok(q.label && q.ask && SECTIONS.includes(q.section), q.id);
  }
});

test("the sample call fills in every required question", () => {
  const steps = SAMPLE_CALL.flatMap((line) => Object.values(line.on ?? {}).flat());
  const answered = new Set(steps.filter(([step]) => step === "answer").map(([, id]) => id));
  for (const q of EVERY_CALL.questions) assert.ok(answered.has(q.id), q.id);
  for (const [, type] of steps.filter(([step]) => step === "matter")) {
    for (const q of questionsFor(type)) if (q.need === "required") assert.ok(answered.has(q.id), q.id);
  }
});
