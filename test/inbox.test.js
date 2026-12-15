import { test } from "node:test";
import assert from "node:assert/strict";
import { buildServer } from "../src/server.js";
import { hasInboxPassword } from "../src/inbox.js";
import { openStore } from "../src/store.js";
import { createIntakeTools } from "../src/tools.js";
import { fakeAnthropic, instructionInput, testConfig } from "./helpers.js";

const basic = (password) => `Basic ${Buffer.from(`team:${password}`).toString("base64")}`;

async function newServer(t, config = {}) {
  const store = openStore();
  const app = await buildServer({ config: { ...testConfig, ...config }, anthropic: fakeAnthropic([]), store, logger: false });
  t.after(async () => {
    await app.close();
    store.close();
  });
  const [submit] = createIntakeTools({ store });
  const get = (url, authorization = basic("inbox-password")) => app.inject({ url, headers: { authorization } });
  return { app, submit, get };
}

test("the inbox needs the password on every route", async (t) => {
  const { app, get } = await newServer(t);
  for (const url of ["/inbox", "/inbox/version"]) {
    assert.equal((await app.inject({ url })).statusCode, 401);
    assert.equal((await get(url, basic("wrong"))).statusCode, 401);
    assert.equal((await get(url)).statusCode, 200);
  }
});

test("password check handles malformed headers", () => {
  for (const header of [undefined, "", "Basic", "Bearer x", "Basic !!!", basic("")]) assert.equal(hasInboxPassword(header, "pw"), false);
  assert.equal(hasInboxPassword(basic("a:b"), "a:b"), true);
});

test("without a password the inbox is off, except in insecure dev mode", async (t) => {
  const off = await newServer(t, { inboxPassword: "" });
  assert.equal((await off.app.inject({ url: "/inbox" })).statusCode, 404);
  const dev = await newServer(t, { inboxPassword: "", insecureDevMode: true });
  assert.equal((await dev.app.inject({ url: "/inbox" })).statusCode, 200);
});

test("shows instructions under their team, and escapes what callers say", async (t) => {
  const { submit, get } = await newServer(t);
  await submit.run(instructionInput({ caller_name: "<script>alert(1)</script>" }), { callSid: "CA1", from: "" });

  const all = await get("/inbox");
  assert.match(all.body, /&lt;script&gt;alert\(1\)/);
  assert.doesNotMatch(all.body, /<script>alert/);
  assert.match(all.headers["content-security-policy"], /default-src 'none'/);
  assert.match((await get("/inbox?team=employment")).body, /Redfern Retail Ltd/);
  assert.doesNotMatch((await get("/inbox?team=corporate")).body, /Redfern Retail Ltd/);
  assert.equal((await get("/inbox?team=constructor")).statusCode, 200);
});
