import { test } from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { loadConfig } from "../src/config.js";
import { simulate } from "../src/simulator.js";
import { openStore } from "../src/store.js";
import { endTurn, fakeAnthropic, instructionInput, testConfig, textEvents, toolTurn } from "./helpers.js";

test("a typed call records an instruction and ends when the agent hangs up", async () => {
  const anthropic = fakeAnthropic([
    { events: textEvents("Have I got that right?"), final: endTurn("Have I got that right?") },
    { events: textEvents("I'll record that now."), final: toolTurn("submit_instruction", instructionInput(), "I'll record that now.") },
    { events: textEvents("Recorded. Anything else?"), final: endTurn("Recorded. Anything else?") },
    { events: textEvents("Goodbye."), final: toolTurn("end_call", {}, "Goodbye.") },
  ]);
  const store = openStore();
  const input = new PassThrough();
  const output = new PassThrough();
  let screen = "";
  output.on("data", (chunk) => (screen += chunk));

  const call = simulate({ config: testConfig, anthropic, store, input, output });
  input.write("I was dismissed.\n/cut Have I\nYes, that's right.\nNo, thanks.\nnever sent\n");
  await call;

  assert.equal(anthropic.requests.length, 4);
  assert.match(anthropic.requests[1].messages.at(-1).content, /heard only: "Have I"\]\n\nYes/);
  assert.match(screen, /INS-0001 sent to Employment team, urgent/);
  assert.match(screen, /The agent ended the call/);
  assert.match(store.listInstructions()[0].callSid, /^SIM-/);
  store.close();
});

test("the simulator needs only the Anthropic key", () => {
  assert.doesNotThrow(() => loadConfig({ ANTHROPIC_API_KEY: "x" }, { forCalls: false }));
  assert.throws(() => loadConfig({ ANTHROPIC_API_KEY: "x" }), /PUBLIC_DOMAIN, TWILIO_AUTH_TOKEN, WS_TOKEN_SECRET/);
  assert.throws(() => loadConfig({}, { forCalls: false }), /ANTHROPIC_API_KEY/);
});
