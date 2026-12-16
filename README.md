# Legal intake voice agent

A phone line for a law firm's new enquiries. The caller tells their story. The agent asks only what is missing, and sends a structured instruction to the right team. With a six-digit code, the caller can watch their form fill in on a screen, and correct it while they talk. Built on Twilio Conversation Relay and Claude, for the Twilio Voice AI Hackathon (Track 1).

All names and data are fictitious. The agent gives no legal advice.

**Status:** the call flow, the live form and the team inboxes work in simulated calls. The first real phone call waits for Twilio access.

| Document | What's in it |
|---|---|
| [docs/OVERVIEW.md](docs/OVERVIEW.md) | **Start here.** Living overview: status, architecture, how a call works, code map, decisions log |
| [docs/TECHNICAL.md](docs/TECHNICAL.md) | Install, configure, run, test and deploy, step by step |
| [docs/TEST-CALLS.md](docs/TEST-CALLS.md) | Callers and stories for test calls |
| [docs/DEVLOG.md](docs/DEVLOG.md) | Development log, newest first |
| [CONTRIBUTING.md](CONTRIBUTING.md) | How we work: issues, branches, pull requests, definition of done, secrets |
| [PLAN.md](PLAN.md) | Plan, timeline and hackathon rules checklist |

## How it works

1. A call reaches the Twilio number. Twilio requests `/twiml`.
2. The server checks Twilio's signature and replies with TwiML that connects the call to Conversation Relay, with a short-lived token bound to the call.
3. Conversation Relay handles speech recognition (Deepgram), the voice (ElevenLabs, en-GB) and interruptions, and exchanges text with the server over `/ws`.
4. For each caller turn, Claude Haiku 5.5 streams its reply back as it is generated. If the caller interrupts, the reply stops and the model is told what the caller actually heard.
5. Claude Sonnet 5.5 listens in the background and fills in the forms. Its notes tell the voice model what is answered, so that the caller does not repeat anything.
6. The agent reads out a six-digit code. On the web page, the code opens the form of that call, live.
7. The caller confirms one summary, and each matter goes to the inbox of its team.
8. If the line drops, the caller rings back. The agent recognises the number, checks who is calling and carries on from the same question.

## Run it locally (Docker)

You need Docker (on Windows: Docker Engine in WSL2, or Docker Desktop), an Anthropic API key, an upgraded Twilio account with a phone number, and a free ngrok account with a reserved domain.

1. Copy `.env.example` to `.env` and fill in the required values.
2. Start the app and the tunnel:

   ```bash
   docker compose --profile tunnel up --build
   ```

3. In the Twilio Console, set the number's **A call comes in** webhook to `https://<PUBLIC_DOMAIN>/twiml` (HTTP POST).
4. Call the number.

Without Twilio credentials yet, set `INSECURE_DEV_MODE=true` and run `docker compose up --build` to try the server on `http://localhost:8080/health`.

## Deploy

Any container host works if it is always on (no scaling to zero), keeps WebSocket connections open for 15+ minutes, mounts a persistent volume at `/data`, and runs exactly one instance. Set the variables from `.env.example` in the host's secret store and point the Twilio webhook at the host's domain.

## Develop without Docker

```bash
npm install
npm test
npm run simulate   # type a call instead of phoning; needs only ANTHROPIC_API_KEY
npm start          # reads .env if present; team inboxes at /inbox
```

## Configuration

See `.env.example`. Required: `ANTHROPIC_API_KEY`, `PUBLIC_DOMAIN`, `TWILIO_AUTH_TOKEN`, `WS_TOKEN_SECRET`. The server refuses to start without them unless `INSECURE_DEV_MODE=true`.

## Credits

Started from Twilio's [Conversation Relay + Anthropic starter](https://github.com/pkamp3/cr-anthropic-demo) (MIT).
