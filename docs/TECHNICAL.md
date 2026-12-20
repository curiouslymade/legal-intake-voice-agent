# Twilio Hackathon: technical guide

This guide gives the procedures to install, configure, run and deploy Twilio Hackathon. `/project-kit:close-session` keeps this guide up to date.

## Overview

A phone agent for a fictional UK law firm. A caller describes their legal problem in their own words. The agent asks only the questions that remain, checks for risks and sends an instruction to the firm.

The system has these parts:

- **Twilio Conversation Relay** answers the call. It turns speech into text (Deepgram) and text into speech (ElevenLabs, en-GB). It also detects interruptions.
- **The app** is one Node.js server in one Docker container. Twilio calls its `/twiml` webhook at the start of each call. Conversation Relay then connects to its `/ws` WebSocket.
- **System 1** is Claude Haiku 5.5. It streams a reply to each caller turn.
- **System 2** is Claude Sonnet 5.5. It works in the background and fills in the forms. The call graph and the risk checks are not built yet.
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

### Try a call on the call page

The page shows the forms as the agent fills them in. You type the words of the caller. Each call uses a small amount of API credit.

1. Enter your `ANTHROPIC_API_KEY` in `.env`.
2. Set `INSECURE_DEV_MODE=true` in `.env`.
3. Start the server: `npm start`
4. Open `http://localhost:8080/`, or use the port in `PORT`.
5. Select **Start a typed call**.
6. Read the notice, then select **I understand, start the call**.
7. Type what the caller says, then press Enter.
8. To end the call, select the hang-up button.

Select **Watch a sample call** to see a recorded script. It does not use API credit.

When the call ends, select **What next?** to see where each matter goes. Select **See the forms** to go back.

### Correct an answer

1. Select the answer, or the pencil next to it.
2. Type the correct answer, then press Enter.
3. To keep the old answer, press Escape.

This works during a typed call, and on the form of a phone call.

### See the form of a phone call

1. Call the number, then say what has happened.
2. Listen for the six-digit code that the agent reads out.
3. Open the call page.
4. Enter the code, then select **Open my form**.

The code works until 10 minutes after the call. A link such as `https://<host>/#482719` opens the form without step 4.

### Ring back

1. During a typed call, say what has happened.
2. Select the hang-up button.
3. Select **Call back**.
4. Tell the agent that it is you.

The agent carries on from the same question. **Start again** starts a new call as a new caller.

On the phone, ring again from the same number within 24 hours. This does not work with a withheld number.

### Add a question

1. Open the call page, then select **Questions**.
2. Select the area of law.
3. Select **Add a question**.
4. Type the question, then choose the section and when to ask it.
5. Select **Add question**.
6. Start a typed call.

The browser keeps the changes. Phone calls do not use them yet.

### Change the name

1. Set `FIRM_NAME` in `.env`.
2. Start the server again.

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
| The page cannot find a call with a code. | Make sure that the call is in progress, or ended less than 10 minutes ago. A restart of the server clears all codes. |
| `/twiml` returns 403. | Make sure that `TWILIO_AUTH_TOKEN` is correct and that `PUBLIC_DOMAIN` matches the webhook URL. |
| The call connects, then the agent says that it has trouble. | Check the logs for an Anthropic error. Make sure that `ANTHROPIC_API_KEY` is correct. |
| `docker` is not found in PowerShell on Windows. | Run Docker commands in Ubuntu: `wsl -d Ubuntu -- bash -lc "docker compose up --build"` |
| The ngrok container does not start. | Make sure that `NGROK_AUTHTOKEN` and `PUBLIC_DOMAIN` are set in `.env`. |
| A caller hears "all our lines are busy". | The server has `MAX_CALLS` calls in progress. Wait for a call to end, or set a higher `MAX_CALLS`. |
| The server stops at start with a message about `MAX_CALLS`, `MAX_CALL_MINUTES` or `SILENCE_SECONDS`. | Set a whole number of 1 or more, or remove the variable to use the default. |
| The server stops at start with a message about `EXTRA_LANGUAGES`. | Write each code as in the Conversation Relay table, for example `pl-PL`, separated by commas. Leave the variable empty to keep every call in one language. |
| Calls do not connect, and Twilio reports error 64101. | A code in `EXTRA_LANGUAGES` may have no default voice. Remove the codes one at a time to find it. |
