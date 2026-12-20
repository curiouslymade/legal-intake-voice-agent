import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.js";

const env = { ANTHROPIC_API_KEY: "x", PUBLIC_DOMAIN: "example.ngrok.app", TWILIO_AUTH_TOKEN: "t", WS_TOKEN_SECRET: "s" };

test("the limits of the phone line have safe defaults", () => {
  const config = loadConfig(env);
  assert.equal(config.maxCalls, 5);
  assert.equal(config.maxCallMs, 15 * 60_000);
  assert.equal(config.silenceMs, 8000);
});

test("the limits of the phone line can be changed, but not switched off", () => {
  const config = loadConfig({ ...env, MAX_CALLS: "2", MAX_CALL_MINUTES: "10", SILENCE_SECONDS: "12" });
  assert.equal(config.maxCalls, 2);
  assert.equal(config.maxCallMs, 10 * 60_000);
  assert.equal(config.silenceMs, 12_000);
  for (const value of ["0", "-1", "2.5", "ten"]) {
    assert.throws(() => loadConfig({ ...env, MAX_CALLS: value }), /MAX_CALLS must be a whole number of 1 or more/);
  }
});
