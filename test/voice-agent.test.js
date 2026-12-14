import { test } from "node:test";
import assert from "node:assert/strict";
import { CallSession } from "../src/voice-agent.js";
import { endTurn, fakeAnthropic, silentLog, testConfig, textEvents } from "./helpers.js";

function newSession(anthropic, extra = {}) {
  const sent = [];
  const session = new CallSession({
    callSid: "CA1",
    from: "+15551234567",
    send: (message) => sent.push(message),
    anthropic,
    config: testConfig,
    log: silentLog,
    ...extra,
  });
  return { session, sent };
}

test("streams tokens to Conversation Relay and ends the turn", async () => {
  const anthropic = fakeAnthropic([{ events: textEvents("Right, ", "a dismissal."), final: endTurn("Right, a dismissal.") }]);
  const { session, sent } = newSession(anthropic);

  await session.handlePrompt("I was dismissed last week.");

  assert.deepEqual(sent, [
    { type: "text", token: "Right, ", last: false },
    { type: "text", token: "a dismissal.", last: false },
    { type: "text", token: "", last: true },
  ]);
  assert.equal(session.messages.length, 2);
  assert.equal(session.messages[1].role, "assistant");
});

test("sends the voice model settings, with a cached system prompt", async () => {
  const anthropic = fakeAnthropic([{ events: [], final: endTurn("") }]);
  const { session } = newSession(anthropic);

  await session.handlePrompt("Hello");

  const [request] = anthropic.requests;
  assert.equal(request.model, "claude-haiku-5-5");
  assert.deepEqual(request.output_config, { effort: "low" });
  assert.deepEqual(request.thinking, { type: "disabled" });
  assert.deepEqual(request.system[0].cache_control, { type: "ephemeral" });
  assert.equal(request.tools, undefined);
});

test("an interruption stops the stream and tells the model what the caller heard", async () => {
  const anthropic = fakeAnthropic([
    { events: textEvents("So you were ", "dismissed on ", "the thirtieth"), delayMs: 20, final: endTurn("unused") },
    { events: textEvents("Sorry, go ahead."), final: endTurn("Sorry, go ahead.") },
  ]);
  const { session, sent } = newSession(anthropic);

  const firstTurn = session.handlePrompt("I was dismissed.");
  await new Promise((resolve) => setTimeout(resolve, 30));
  session.handleInterrupt("So you were");
  await firstTurn;

  assert.equal(sent.some((m) => m.last === true), false, "an interrupted turn must not send last=true");
  assert.equal(session.messages.at(-1).role, "assistant", "partial speech is kept so history stays in order");

  await session.handlePrompt("Actually it was the twenty-ninth.");
  const lastUserMessage = anthropic.requests[1].messages.at(-1);
  assert.match(lastUserMessage.content, /The caller heard only: "So you were"/);
  assert.match(lastUserMessage.content, /twenty-ninth/);
});

test("a failed model request speaks a fallback line instead of going silent", async () => {
  const anthropic = fakeAnthropic([{ events: [], error: new Error("network down") }]);
  const { session, sent } = newSession(anthropic);

  await session.handlePrompt("Hello?");

  assert.equal(sent.length, 1);
  assert.equal(sent[0].last, true);
  assert.match(sent[0].token, /trouble at my end/);
});

test("a refusal speaks a polite line and keeps the call going", async () => {
  const anthropic = fakeAnthropic([{ events: [], final: { stop_reason: "refusal", content: [] } }]);
  const { session, sent } = newSession(anthropic);

  await session.handlePrompt("Something off-limits");

  assert.equal(sent.at(-1).last, true);
  assert.match(sent.at(-1).token, /can't help with that/);
});

test("runs a tool and continues the turn with its result", async () => {
  const toolUse = { type: "tool_use", id: "tool_1", name: "lookup_caller", input: {} };
  const anthropic = fakeAnthropic([
    { events: [], final: { stop_reason: "tool_use", content: [toolUse] } },
    { events: textEvents("Welcome back."), final: endTurn("Welcome back.") },
  ]);
  const tool = {
    definition: { name: "lookup_caller", description: "Look up a returning caller", input_schema: { type: "object", properties: {} } },
    run: async (_input, context) => ({ returning: true, from: context.from }),
  };
  const { session, sent } = newSession(anthropic, { tools: [tool] });

  await session.handlePrompt("Hi, it's me again.");

  const toolResult = anthropic.requests[1].messages.at(-1).content[0];
  assert.equal(toolResult.type, "tool_result");
  assert.equal(toolResult.tool_use_id, "tool_1");
  assert.deepEqual(JSON.parse(toolResult.content), { returning: true, from: "+15551234567" });
  assert.equal(anthropic.requests[0].tools[0].name, "lookup_caller");
  assert.equal(sent.at(-1).last, true);
});
