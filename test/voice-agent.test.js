import { test } from "node:test";
import assert from "node:assert/strict";
import { CallSession, SILENT_GOODBYE_LINE, STILL_THERE_LINE, TIME_UP_LINE, withoutAsides } from "../src/voice-agent.js";
import { endTurn, fakeAnthropic, silentLog, testConfig, textEvents, toolTurn } from "./helpers.js";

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
  const anthropic = fakeAnthropic([{ events: textEvents("Right, ", "a dismissal. ", "When", " was that?"), final: endTurn("Right, a dismissal. When was that?") }]);
  const { session, sent } = newSession(anthropic);

  await session.handlePrompt("I was dismissed last week.");

  assert.deepEqual(sent, [
    { type: "text", token: "Right, a dismissal. ", last: false },
    { type: "text", token: "When was that?", last: false },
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
    { events: textEvents("I see. ", "So you were ", "dismissed on ", "the thirtieth"), delayMs: 20, final: endTurn("unused") },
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

const slowTool = (name, ms) => ({
  definition: { name, description: "", input_schema: { type: "object", properties: {} } },
  run: () => new Promise((resolve) => setTimeout(() => resolve({ ok: true }), ms)),
});

test("a caller who speaks during a tool call does not break the history", async () => {
  const anthropic = fakeAnthropic([
    { events: textEvents("One moment."), final: toolTurn("slow", {}, "One moment.") },
    { events: textEvents("Of course."), final: endTurn("Of course.") },
  ]);
  const { session } = newSession(anthropic, { tools: [slowTool("slow", 40)] });

  const first = session.handlePrompt("Yes, that's right.");
  await new Promise((resolve) => setTimeout(resolve, 15));
  await session.handlePrompt("Oh, one more thing.");
  await first;

  assert.deepEqual(session.messages.map((m) => m.role), ["user", "assistant", "user", "user", "assistant"]);
  assert.equal(session.messages[2].content[0].type, "tool_result");
  assert.equal(anthropic.requests.length, 2);
});

test("a newer prompt cancels one that is still waiting", async () => {
  const anthropic = fakeAnthropic([
    { events: textEvents("So ", "you ", "were"), delayMs: 10, final: endTurn("unused") },
    { events: textEvents("Go on."), final: endTurn("Go on.") },
  ]);
  const { session } = newSession(anthropic);

  const first = session.handlePrompt("First.");
  await new Promise((resolve) => setTimeout(resolve, 15));
  await Promise.all([first, session.handlePrompt("Second."), session.handlePrompt("Third.")]);

  assert.equal(anthropic.requests.length, 2, "the second prompt never reaches the model");
  assert.equal(anthropic.requests.at(-1).messages.filter((m) => m.role === "user").length, 3);
  assert.equal(session.messages.at(-1).content[0].text, "Go on.");
});

test("a form cut off at the output limit is not run or kept", async () => {
  const cutOff = { ...toolTurn("slow", {}, "One moment."), stop_reason: "max_tokens" };
  const { session, sent } = newSession(fakeAnthropic([{ events: textEvents("One moment."), final: cutOff }]), { tools: [slowTool("slow", 0)] });

  await session.handlePrompt("Yes.");

  assert.equal(sent.at(-1).last, true);
  assert.equal(typeof session.messages.at(-1).content, "string");
});

test("a reply with no words speaks a line instead of leaving silence", async () => {
  const { session, sent } = newSession(fakeAnthropic([{ events: [], final: { stop_reason: "end_turn", content: [] } }]));
  await session.handlePrompt("Hello?");
  assert.match(sent.at(-1).token, /trouble at my end/);
  assert.equal(session.messages.length, 2);
});

function endingCall(endDelay, extra = {}) {
  const tools = [{ definition: slowTool("end_call").definition, run: async (_input, { endCall }) => endCall() ?? {} }];
  const anthropic = fakeAnthropic([
    { events: textEvents("Goodbye."), final: toolTurn("end_call", {}, "Goodbye.") },
    { events: textEvents("Go ahead."), final: endTurn("Go ahead.") },
  ]);
  return { anthropic, ...newSession(anthropic, { tools, endDelay, ...extra }) };
}

test("the call ends after the goodbye has had time to play", async () => {
  const { session, sent, anthropic } = endingCall(() => 15);
  await session.handlePrompt("No, that's all.");
  assert.deepEqual(sent.at(-1), { type: "text", token: "", last: true });
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.deepEqual(sent.at(-1), { type: "end" });
  assert.equal(anthropic.requests.length, 1, "no second goodbye");
});

test("speaking over the goodbye keeps the call open", async () => {
  const { session, sent } = endingCall(() => 15);
  await session.handlePrompt("No, that's all.");
  session.handleInterrupt("Good");
  await session.handlePrompt("Wait, one more thing.");
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(sent.some((m) => m.type === "end"), false);
});

test("a goodbye over the goodbye still ends the call, and a new question keeps it open", async () => {
  const endCall = { definition: { name: "end_call", description: "", input_schema: { type: "object", properties: {} } }, run: async (_input, { endCall }) => (endCall(), {}) };
  const run = async (answer) => {
    const anthropic = fakeAnthropic([
      { events: textEvents("Goodbye."), final: toolTurn("end_call", {}, "Goodbye.") },
      { events: textEvents(answer), final: endTurn(answer) },
    ]);
    const { session, sent } = newSession(anthropic, { tools: [endCall], endDelay: () => 10 });
    await session.handlePrompt("That's all.");
    await session.handlePrompt("Thanks, bye.");
    await new Promise((resolve) => setTimeout(resolve, 30));
    return sent.filter((m) => m.type === "end").length;
  };
  assert.equal(await run("Goodbye, Sam."), 1);
  assert.equal(await run("Of course, go ahead."), 0);
});

test("the model's own thoughts are never spoken, and not kept in the history", async () => {
  const aloud = "The caller is not Chloe, so I should not resume. I need to say this is a demo.\n\nThanks for telling me, Mark. What has happened?";
  const anthropic = fakeAnthropic([{ events: textEvents(...aloud.split(/(?<= )/)), final: endTurn(aloud) }]);
  const { session, sent } = newSession(anthropic);
  await session.handlePrompt("No, this is Mark.");
  assert.equal(sent.map((m) => m.token).join(""), "Thanks for telling me, Mark. What has happened?");
  assert.equal(session.messages.at(-1).content[0].text, "Thanks for telling me, Mark. What has happened?");
  for (const line of ["I can't share what another caller said.", "Wait until you hear from the team.", "I need your phone number."]) assert.equal(withoutAsides(line), line);
});

test("the last words before a tool call are spoken before the model has written the form", async () => {
  const events = [...textEvents("I'll pass that on now."), { type: "content_block_stop", index: 0 }, { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: "{" } }];
  const anthropic = fakeAnthropic([{ events, delayMs: 120, final: toolTurn("slow", {}, "I'll pass that on now.") }, { events: textEvents("Done."), final: endTurn("Done.") }]);
  const { session, sent } = newSession(anthropic, { tools: [slowTool("slow", 0)] });
  const turn = session.handlePrompt("Yes.");
  await new Promise((resolve) => setTimeout(resolve, 320));
  assert.equal(sent[0]?.token, "I'll pass that on now.");
  await turn;
  assert.equal(sent.map((m) => m.token).join(""), "I'll pass that on now. Done.");
});

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const question = { events: textEvents("When did it happen?"), final: endTurn("When did it happen?") };

test("a silent caller hears one prompt, then a goodbye, and the call ends", async () => {
  const { session, sent } = newSession(fakeAnthropic([question]), { silenceMs: 20, endDelay: () => 0 });
  await session.handlePrompt("They sacked me.");
  await wait(30);
  assert.deepEqual(sent.at(-1), { type: "text", token: STILL_THERE_LINE, last: true });
  await wait(30);
  assert.deepEqual(sent.slice(-2), [{ type: "text", token: SILENT_GOODBYE_LINE, last: true }, { type: "end" }]);
  session.close();
});

test("the model hears about the prompt for silence, and the count starts again when the caller speaks", async () => {
  const anthropic = fakeAnthropic([question]);
  const { session, sent } = newSession(anthropic, { silenceMs: 20, endDelay: () => 0 });
  await session.handlePrompt("They sacked me.");
  await wait(30);
  await session.handlePrompt("Sorry, last Friday.");
  assert.match(anthropic.requests[1].messages.at(-1).content, /While the caller was silent, you said: "Are you still there\? Take your time\."\]\n\nSorry, last Friday\./);
  await wait(30);
  assert.deepEqual(sent.at(-1), { type: "text", token: STILL_THERE_LINE, last: true }, "a new silence gets a prompt, not a goodbye");
  session.close();
});

test("a caller who has started to speak is not asked whether they are still there", async () => {
  const { session, sent } = newSession(fakeAnthropic([question]), { silenceMs: 20, endDelay: () => 0 });
  session.waitForCaller("Hello, what has happened?");
  session.callerActive();
  await wait(40);
  assert.deepEqual(sent, []);
  session.close();
});

test("no prompt for silence after the goodbye, or after the call has closed", async () => {
  const { session, sent } = endingCall(() => 0, { silenceMs: 10 });
  await session.handlePrompt("No, that's all.");
  await wait(30);
  assert.equal(sent.some((m) => m.token === STILL_THERE_LINE), false);

  const other = newSession(fakeAnthropic([question]), { silenceMs: 10, endDelay: () => 0 });
  await other.session.handlePrompt("They sacked me.");
  other.session.close();
  await wait(30);
  assert.equal(other.sent.some((m) => m.token === STILL_THERE_LINE), false);
});

test("near the time limit the model is told to sum up, and at the limit the call ends with a fixed line", async () => {
  const anthropic = fakeAnthropic([{ ...question, delayMs: 30 }, question]);
  const { session, sent } = newSession(anthropic, { maxCallMs: 40, endDelay: () => 0 });
  await wait(5);
  await session.handlePrompt("They sacked me.");
  assert.match(anthropic.requests[0].messages.at(-1).content, /About one minute of this call is left/);
  const late = session.handlePrompt("And another thing.");
  await wait(40);
  await late;
  assert.deepEqual(sent.slice(-2), [{ type: "text", token: TIME_UP_LINE, last: true }, { type: "end" }]);
  await session.handlePrompt("Hello?");
  assert.equal(anthropic.requests.length, 2, "nothing the caller says after the goodbye reaches the model");
  session.close();
});
