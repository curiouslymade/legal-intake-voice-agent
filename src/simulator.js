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
import { createIntakeTools } from "./tools.js";
import { CallSession } from "./voice-agent.js";

const HELP = `You are the caller. Type what you would say, then press Enter.
  /cut <words>   you interrupted: the agent is told that you heard only these words
  /quit          hang up
`;

export async function simulate({ config, anthropic, store, input, output, from = "+447700900000" }) {
  const write = (text) => output.write(text);
  let ended = false;
  const errors = [];

  const session = new CallSession({
    callSid: `SIM-${randomUUID()}`,
    from,
    anthropic,
    config,
    endDelay: () => 0,
    log: {
      info: ({ ttftMs } = {}) => ttftMs !== undefined && write(`[${ttftMs} ms] `),
      warn: (details, message) => errors.push(`${message}${details.reason ? `: ${details.reason}` : ""}`),
      error: ({ err } = {}, message) => errors.push(`${message}: ${err?.message ?? ""}`),
    },
    tools: createIntakeTools({
      store,
      onSubmitted: (i) => write(`\n[${i.reference} sent to ${i.team}${i.urgent ? ", urgent" : ""}] `),
    }),
    send: (message) => {
      if (message.type === "text") write(message.token);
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
      for (const error of errors.splice(0)) write(`[${error}]\n`);
      // The end message follows the goodbye on a zero-length timer.
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    if (ended) break;
    if (!rl.closed) rl.prompt(); // piped input can end early
  }

  session.close();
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
