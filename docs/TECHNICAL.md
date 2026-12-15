# Twilio Hackathon: technical guide

This guide gives the procedures to install, configure, run and deploy Twilio Hackathon. `/project-kit:close-session` keeps this guide up to date.

## Overview

A phone agent for a fictional UK law firm. A caller describes their legal problem in their own words. The agent asks only the questions that remain, checks for risks and sends an instruction to the firm.

The system has these parts:

- **Twilio Conversation Relay** answers the call. It turns speech into text (Deepgram) and text into speech (ElevenLabs, en-GB). It also detects interruptions.
- **The app** is one Node.js server in one Docker container. Twilio calls its `/twiml` webhook at the start of each call. Conversation Relay then connects to its `/ws` WebSocket.
- **System 1** is Claude Haiku 5.5. It streams a reply to each caller turn.
- **System 2** is Claude Sonnet 5.5. It works in the background on extraction, the call graph and risk checks. It is not built yet.
- **The store** is one SQLite file, `intake.db`, in the `/data` volume. It uses the SQLite module of Node.js.
- **The team inboxes** at `/inbox` show the instructions for each team. They need a password.

`docs/OVERVIEW.md` gives the full architecture, the call flow and the status of each part.

## Requirements

Install these items on the computer before you start. The Project Kit pane (`.claude/stack.json`) shows the full list, with checks.

- Node.js 22.13 or later. The container uses Node.js 24.
- Docker Engine with Docker Compose. On Windows, use Docker Engine in WSL2 (Ubuntu), or Docker Desktop.
- Git, and access to the GitHub repository `curiouslymade/legal-intake-voice-agent`.

You also need these accounts:

- An Anthropic API key, with a spend limit on the workspace.
- An upgraded Twilio account. A trial account cannot use Conversation Relay.
- A Twilio phone number for your own tests. Do not share a number with another developer.
- A free ngrok account with a reserved static domain.

## Install

1. Clone the repository: `git clone https://github.com/curiouslymade/legal-intake-voice-agent.git`
2. Go into the folder: `cd legal-intake-voice-agent`
3. Install the dependencies: `npm install`
4. Run the tests to check the installation: `npm test`

## Configure

1. Copy `.env.example` to `.env`.
2. Enter a value for each variable. `.env.example` gives the place to get each value.
3. Set `PUBLIC_DOMAIN` to your reserved ngrok domain, without `https://`.
4. Generate a value for `WS_TOKEN_SECRET` with the command in `.env.example`.
5. In the Twilio Console, open your phone number.
6. Set **A call comes in** to `https://<PUBLIC_DOMAIN>/twiml`, with HTTP POST.

## Run

### Try a call without a phone

The simulator runs the same agent as a real call. You type the words of the caller. It needs only `ANTHROPIC_API_KEY`, and each call uses a small amount of API credit.

1. Enter your `ANTHROPIC_API_KEY` in `.env`.
2. Start the simulator: `npm run simulate`
3. Type what the caller says, then press Enter.
4. To interrupt the agent, type `/cut` and the words that you heard. Then type what you say next.
5. To hang up, type `/quit`.

`docs/TEST-CALLS.md` has callers and stories to use.

### See the team inboxes

1. Set `INBOX_PASSWORD` in `.env`.
2. If you do not have Twilio credentials yet, set `INSECURE_DEV_MODE=true`.
3. Start the server: `npm start`
4. Open `http://localhost:8080/inbox`.
5. Sign in with any user name and the password.

The page updates when a new instruction arrives. `npm run simulate` and `npm start` use the same `./data` folder, so simulated calls also show there. The Docker app uses its own volume.

### Take real calls

To run the app and the tunnel in Docker:

1. Start the containers: `docker compose --profile tunnel up --build`
2. Make sure that `http://localhost:8080/health` returns a response.
3. Call your Twilio number.

To run the app without Docker:

1. Start the server: `npm start`
2. Start a tunnel to the port in `PORT` on your reserved ngrok domain.
3. Call your Twilio number.

To try the server before you have Twilio credentials:

1. Set `INSECURE_DEV_MODE=true` in `.env`.
2. Start the app: `docker compose up --build`
3. Open `http://localhost:8080/health`.

Do not use `INSECURE_DEV_MODE=true` on a public host.

## Test

1. Run the tests: `npm test`
2. Make sure that all tests pass. The tests do not use the network or real keys.

GitHub Actions (`.github/workflows/ci.yml`) runs the tests on each push and pull request. It also builds the Docker image and checks `/health`.

## Build and deploy

1. Build the image: `docker build -t legal-intake-voice:latest .`
2. Use a host that is always on. It must not scale to zero.
3. Make sure that the host keeps WebSocket connections open for 15 minutes or more.
4. Mount a persistent volume at `/data`.
5. Run exactly one instance.
6. Set the variables from `.env.example` in the secret store of the host.
7. Set the webhook of the production Twilio number to `https://<host>/twiml`.

The hosting provider is not chosen yet. See the open questions in `docs/OVERVIEW.md`.

## Troubleshooting

| Problem | Fix |
|---|---|
| The server stops at start with a message about a missing variable. | Enter a value for that variable in `.env`. |
| The port is already in use. | Set `PORT` in `.env` to a free port, for example 8090. Use that port in each local address. |
| `/inbox` returns 404. | Set `INBOX_PASSWORD` in `.env`, then start the server again. |
| `/twiml` returns 403. | Make sure that `TWILIO_AUTH_TOKEN` is correct and that `PUBLIC_DOMAIN` matches the webhook URL. |
| The call connects, then the agent says that it has trouble. | Check the logs for an Anthropic error. Make sure that `ANTHROPIC_API_KEY` is correct. |
| `docker` is not found in PowerShell on Windows. | Run Docker commands in Ubuntu: `wsl -d Ubuntu -- bash -lc "docker compose up --build"` |
| The ngrok container does not start. | Make sure that `NGROK_AUTHTOKEN` and `PUBLIC_DOMAIN` are set in `.env`. |
