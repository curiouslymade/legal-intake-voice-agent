// A phone call without the phone: you type what the caller says. It runs the
// same call session, prompt and tools as a real call, on the real model.
//   npm run simulate
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { pathToFileURL } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import { loadConfig } from "./config.js";
import { welcomeGreeting } from "./prompts.js";
import { openStore } from "./store.js";
import { createCall } from "./call.js";
import { EVERY_CALL, WORK_TYPES } from "./questionnaires.js";

const HELP = `You are the caller. Type what you would say, then press Enter.
  /cut <words>   you interrupted: the agent is told that you heard only these words
  /quit          hang up
`;

const LABELS = new Map([EVERY_CALL, ...Object.values(WORK_TYPES)].flatMap((form) => form.questions.map((q) => [q.id, q.label])));

export async function simulate({ config, anthropic, store, input, output, from = "+447700900000" }) {
  const write = (text) => output.write(text);
  let ended = false;
  const problems = [];
  const notes = [];

  const session = createCall({
    callSid: `SIM-${randomUUID()}`,
    from,
    anthropic,
    config,
    endDelay: () => 0,
    store,
    log: {
      info: ({ ttftMs } = {}) => ttftMs !== undefined && write(`[${ttftMs} ms] `),
      warn: (details, message) => problems.push(`${message}${details.reason ? `: ${details.reason}` : ""}`),
      error: ({ err } = {}, message) => problems.push(`${message}: ${err?.message ?? ""}`),
    },
    onForm: (event) => {
      if (event.type === "matter") notes.push(`Form: ${WORK_TYPES[event.workType].label}`);
      if (event.type === "answer") notes.push(`  ${LABELS.get(event.id)}: ${event.text}`);
    },
    onSubmitted: (i) => write(`\n[${i.reference} sent to ${i.team}${i.fastTrack ? ", call back within the hour" : i.urgent ? ", urgent" : ""}] `),
    send: (message) => {
      if (message.type === "text") write(message.token);
      if (message.type === "language") write(`[Language: ${message.ttsLanguage}] `);
      if (message.type === "end") {
        ended = true;
        rl.close();
      }
    },
  });

  const rl = createInterface({ input, output });
  write(`${HELP}\nAgent: ${welcomeGreeting(config.firmName)}\n`);
  rl.setPrompt("\nYou: ");
  rl.prompt();

  for await (const line of rl) {
    const said = line.trim();
    if (said === "/quit") break;
    if (said.startsWith("/cut ")) {
      session.handleInterrupt(said.slice(5).trim());
      write("[Now type what you said over the agent]\n");
    } else if (said) {
      write("\nAgent: ");
      await session.handlePrompt(said);
      write("\n");
      await session.filler.settled();
      for (const line of [...notes.splice(0), ...problems.splice(0)]) write(`[${line}]\n`);
      // The end message follows the goodbye on a zero-length timer.
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    if (ended) break;
    if (!rl.closed) rl.prompt(); // piped input can end early
  }

  await session.close();
  rl.close();
  write(`\n[${ended ? "The agent ended the call" : "You hung up"}]\n`);
}

async function main() {
  const config = loadConfig(process.env, { forCalls: false });
  const store = openStore(config.dataDir);
  try {
    await simulate({ config, anthropic: new Anthropic(), store, input: process.stdin, output: process.stdout });
  } finally {
    store.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
