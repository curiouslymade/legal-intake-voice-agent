import { test } from "node:test";
import assert from "node:assert/strict";
import {
  computeTwilioSignature,
  createWsToken,
  validateTwilioSignature,
  verifyWsToken,
} from "../src/security.js";

const url = "https://example.ngrok.app/twiml";
const params = { CallSid: "CA123", From: "+15551234567", To: "+15557654321" };

test("accepts a correctly signed Twilio request", () => {
  const signature = computeTwilioSignature("token", url, params);
  assert.equal(validateTwilioSignature({ authToken: "token", url, params, signature }), true);
});

test("signature does not depend on parameter order", () => {
  const reordered = { To: params.To, CallSid: params.CallSid, From: params.From };
  assert.equal(computeTwilioSignature("token", url, reordered), computeTwilioSignature("token", url, params));
});

test("rejects tampered parameters, wrong token and missing signature", () => {
  const signature = computeTwilioSignature("token", url, params);
  assert.equal(validateTwilioSignature({ authToken: "token", url, params: { ...params, From: "+1999" }, signature }), false);
  assert.equal(validateTwilioSignature({ authToken: "other", url, params, signature }), false);
  assert.equal(validateTwilioSignature({ authToken: "token", url, params, signature: undefined }), false);
});

test("WebSocket token round-trips to the call SID", () => {
  const token = createWsToken("secret", "CA123");
  assert.equal(verifyWsToken("secret", token), "CA123");
});

test("WebSocket token is rejected when expired, forged or malformed", () => {
  const now = Date.now();
  const token = createWsToken("secret", "CA123", { ttlSeconds: 60, now });
  assert.equal(verifyWsToken("secret", token, { now: now + 61_000 }), null);
  assert.equal(verifyWsToken("other-secret", token), null);
  assert.equal(verifyWsToken("secret", token.replace("CA123", "CA999")), null);
  assert.equal(verifyWsToken("secret", "not-a-token"), null);
  assert.equal(verifyWsToken("secret", undefined), null);
});
