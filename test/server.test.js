import { test } from "node:test";
import assert from "node:assert/strict";
import { buildServer } from "../src/server.js";
import { computeTwilioSignature, createWsToken } from "../src/security.js";
import { openStore } from "../src/store.js";
import { endTurn, fakeAnthropic, testConfig, textEvents } from "./helpers.js";

const callParams = { CallSid: "CA42", From: "+15551234567", To: "+15557654321" };

async function newServer(steps = [{ events: textEvents("Hello."), final: endTurn("Hello.") }], config = {}) {
  const store = openStore();
  const app = await buildServer({ config: { ...testConfig, ...config }, anthropic: fakeAnthropic(steps), store, logger: false });
  app.addHook("onClose", async () => store.close());
  await app.ready();
  return Object.assign(app, { store });
}

function signedTwimlRequest(params = callParams) {
  return {
    method: "POST",
    url: "/twiml",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      "x-twilio-signature": computeTwilioSignature(testConfig.twilioAuthToken, `https://${testConfig.publicDomain}/twiml`, params),
    },
    payload: new URLSearchParams(params).toString(),
  };
}

test("health check answers", async () => {
  const app = await newServer();
  const res = await app.inject({ method: "GET", url: "/health" });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { status: "ok", activeCalls: 0 });
  await app.close();
});

test("/twiml refuses requests that Twilio did not sign", async () => {
  const app = await newServer();
  const req = signedTwimlRequest();
  const res = await app.inject({ ...req, headers: { ...req.headers, "x-twilio-signature": "forged" } });
  assert.equal(res.statusCode, 403);
  await app.close();
});

test("/twiml returns Conversation Relay TwiML with a call-bound token", async () => {
  const app = await newServer();
  const res = await app.inject(signedTwimlRequest());
  assert.equal(res.statusCode, 200);
  assert.match(res.headers["content-type"], /text\/xml/);
  assert.match(res.body, /<ConversationRelay url="wss:\/\/example\.ngrok\.app\/ws\?token=CA42\./);
  assert.match(res.body, /ttsProvider="ElevenLabs"/);
  assert.match(res.body, /language="en-GB"/);
  assert.match(res.body, /welcomeGreeting="Hello, you&apos;ve reached the Example Legal intake line/);
  assert.match(res.body, /hints="Example Legal,ACAS,employment tribunal,/);
  assert.match(res.body, /events="speaker-events"/);
  await app.close();
});

test("/ws closes connections that have no valid token", async () => {
  const app = await newServer();
  const ws = await app.injectWS("/ws");
  const code = await new Promise((resolve) => ws.on("close", resolve));
  assert.equal(code, 1008);
  ws.terminate();
  await app.close();
});

test("/ws runs a call end to end with a valid token", async () => {
  const app = await newServer();
  const token = createWsToken(testConfig.wsTokenSecret, "CA42");
  const ws = await app.injectWS(`/ws?token=${encodeURIComponent(token)}`);
  const received = [];
  const done = new Promise((resolve) =>
    ws.on("message", (data) => {
      const message = JSON.parse(data.toString());
      received.push(message);
      if (message.last) resolve();
    }),
  );

  ws.send(JSON.stringify({ type: "setup", callSid: "CA42", from: "+15551234567" }));
  ws.send(JSON.stringify({ type: "prompt", voicePrompt: "Hello", last: true }));
  await done;

  assert.deepEqual(received, [
    { type: "text", token: "Hello.", last: false },
    { type: "text", token: "", last: true },
  ]);
  ws.terminate();
  await app.close();
});

test("/ws refuses a setup for a different call than the token", async () => {
  const app = await newServer();
  const token = createWsToken(testConfig.wsTokenSecret, "CA42");
  const ws = await app.injectWS(`/ws?token=${encodeURIComponent(token)}`);
  const closed = new Promise((resolve) => ws.on("close", resolve));
  ws.send(JSON.stringify({ type: "setup", callSid: "CA_OTHER" }));
  assert.equal(await closed, 1008);
  ws.terminate();
  await app.close();
});

test("/twiml turns a call away when every line is busy, also before the first call connects", async () => {
  const app = await newServer(undefined, { maxCalls: 1 });
  const first = await app.inject(signedTwimlRequest());
  assert.match(first.body, /<ConversationRelay /);

  const second = await app.inject(signedTwimlRequest({ ...callParams, CallSid: "CA43" }));
  assert.equal(second.statusCode, 200);
  assert.match(second.body, /<Say language="en-GB">Sorry, all our lines are busy right now\. Please try again in a few minutes\.<\/Say><Hangup\/>/);
  assert.doesNotMatch(second.body, /ConversationRelay/);
  await app.close();
});

test("a busy line frees up when the call ends", async () => {
  const app = await newServer(undefined, { maxCalls: 1 });
  await app.inject(signedTwimlRequest());
  const ws = await app.injectWS(`/ws?token=${encodeURIComponent(createWsToken(testConfig.wsTokenSecret, "CA42"))}`);
  ws.send(JSON.stringify({ type: "setup", callSid: "CA42", from: "+15551234567" }));
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual((await app.inject({ method: "GET", url: "/health" })).json(), { status: "ok", activeCalls: 1 });
  assert.match((await app.inject(signedTwimlRequest({ ...callParams, CallSid: "CA43" }))).body, /busy/);

  const [line] = app.websocketServer.clients;
  const closed = new Promise((resolve) => line.on("close", resolve));
  line.terminate();
  await closed;
  assert.match((await app.inject(signedTwimlRequest({ ...callParams, CallSid: "CA44" }))).body, /<ConversationRelay /);
  ws.terminate();
  await app.close();
});
