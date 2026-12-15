# Project overview

**A living document.** It describes the system as it is now, not as planned. Every pull request that changes behaviour, architecture, configuration or a decision updates this file in the same pull request (see [CONTRIBUTING.md](../CONTRIBUTING.md)).

_Last updated: 15 December 2026_

| Read this for | Go to |
|---|---|
| What exists today and who is on it | [1. Status](#1-status) |
| How the parts fit together | [2. Architecture](#2-architecture) |
| What happens on a call | [3. How a call works](#3-how-a-call-works) |
| Where the code lives | [4. Code map](#4-code-map) |
| Why something is the way it is | [8. Decisions log](#8-decisions-log) |
| What changed recently | [DEVLOG.md](DEVLOG.md) |
| How to install, configure, run and deploy | [TECHNICAL.md](TECHNICAL.md) |
| The plan, timeline and hackathon rules | [PLAN.md](../PLAN.md) |

## What we are building

A phone line for a law firm's new enquiries. The caller tells their story in their own words. The agent works out which practice areas it touches, asks only for what is missing, checks every party for conflicts, and sends one structured instruction per matter to the right team. When the caller rings back, it picks up where they left off.

It is our entry for the [Twilio Voice AI Hackathon](https://twilio.devpost.com/), Track 1 (Voice AI Agent). Submission closes **25 January 2027, 5pm PT**. All firm names, callers and data are fictitious, and the agent gives no legal advice.

---

## 1. Status

Legend: ✅ built and tested · 🔨 in progress · ⬜ planned · ✂️ cut

| Capability | Status | Owner | Notes |
|---|---|---|---|
| Twilio webhook (`/twiml`) with signature check | ✅ | | Returns Conversation Relay TwiML |
| Per-call WebSocket token | ✅ | | `/ws` refuses connections without one |
| System 1: Haiku 5.5 streaming replies | ✅ | | Full intake prompt. Not yet tried on the real model |
| Interruption handling | ✅ | | Stops generation; tells the model what the caller heard |
| Fallback and refusal lines | ✅ | | Agent never goes silent on an error |
| Docker image and Compose (with ngrok) | ✅ | | Smoke-tested in a container |
| First real phone call | ⬜ | | Waiting for Twilio upgrade and number |
| Hosted deployment | ⬜ | | Host not chosen yet |
| Call flow: notice → story → matters → details → questions → wrap-up | 🔨 | | Built. Needs test calls with the real model |
| Questionnaires, persona and guardrails | 🔨 | | Four practice areas plus other. Needs test calls |
| `submit_instruction` tool and team inboxes | ✅ | | Required answers checked in code. `/inbox` needs a password |
| Agent ends the call | 🔨 | | Built. The wait for the goodbye is an estimate. Check it on a live call |
| Text simulator (`npm run simulate`) | ✅ | | Same session, prompt and tools as a real call |
| System 2: Sonnet 5.5 background worker | ⬜ | | Week 3 |
| Tell it once (answers filled from the story) | ⬜ | | Week 3 |
| Per-call knowledge graph | ⬜ | | Week 3 |
| Conflict check | ⬜ | | Week 4 |
| Limitation clock | ⬜ | | Week 4. Cut first if short of time |
| Callback recognition | ⬜ | | Week 4 |
| Follow-up SMS | ⬜ | | Needs SMS sender registration |
| Testing page and live dashboard | ⬜ | | Week 5 |
| Latency meter | ⬜ | | Week 5 |
| Post-call scorecard | ⬜ | | Week 5 |

---

## 2. Architecture

### Now

```mermaid
flowchart LR
    Caller[Caller's phone] --> Twilio[Twilio number]
    Twilio -->|POST /twiml| Server
    Twilio --> CR[Conversation Relay<br/>Deepgram STT · ElevenLabs voice]
    CR <-->|/ws text messages| Server
    subgraph Server[Server: Node 24 + Fastify, in Docker]
        Session[CallSession<br/>Haiku 5.5, streaming] -->|submit_instruction| Store[(SQLite<br/>/data/intake.db)]
        Store --> Inbox[Team inboxes<br/>/inbox]
    end
    Sim[Text simulator] --> Session
    Session <-->|Messages API| Anthropic[Anthropic API]
```

### Target (end of January)

```mermaid
flowchart TB
    C[Caller's phone] --> N[Twilio number]
    N --> CR[Conversation Relay]
    CR <-->|text over WebSocket| S
    subgraph S[Server]
        F[Call flow + tools]
        H[System 1: Haiku 5.5<br/>speaks every turn]
        W[System 2: Sonnet 5.5<br/>extracts, graph, risk checks]
        F <--> H
        F <--> W
    end
    S --> DB[(Matter store + graph<br/>keyed by caller number)]
    S --> SMS[Twilio SMS]
    DB --> D[Testing page + live dashboard]
```

**Key idea:** Twilio handles all audio (speech recognition, voice, turn-taking). The server only exchanges text, so two models can share the work: a fast one speaks, a stronger one thinks in the background and never makes the caller wait.

---

## 3. How a call works

As implemented today:

1. A call reaches the Twilio number. Twilio sends `POST /twiml`.
2. The server checks the `X-Twilio-Signature` header against `TWILIO_AUTH_TOKEN` and the public URL. Unsigned requests get `403`.
3. The server replies with TwiML: `<Connect><ConversationRelay …>` with the WebSocket URL, a welcome greeting, en-GB language, ElevenLabs voice and Deepgram transcription. The URL carries a token bound to the call SID, valid for 2 minutes.
4. Conversation Relay speaks the greeting and opens `wss://…/ws?token=…`. The server checks the token, then the `setup` message's `callSid` must match it.
5. Each finished caller utterance arrives as a `prompt` message. `CallSession` sends the history to Haiku 5.5 and streams each text chunk back as a `text` message (`last: false`), then sends `last: true`.
6. If the caller talks over the agent, Conversation Relay sends `interrupt` with `utteranceUntilInterrupt`. The server stops the model stream. On the caller's next turn, it adds a note saying which words the caller actually heard. Earlier turns are never edited, so the prompt cache stays valid.
7. If the model request fails or the model refuses, the agent speaks a fixed fallback line and the call continues.
8. When the caller confirms the summary of a matter, Haiku calls `submit_instruction`. The code checks the form. If a required answer is missing, the model gets the question IDs back and asks for them. "unknown" and "declined" are valid answers.
9. The instruction is saved, one for each matter on a call. A second submission for the same matter replaces the first. The code picks the team. It also marks the matter urgent if a future date is within 92 days.
10. After the goodbye, Haiku calls `end_call`. The server waits for about the length of the goodbye, then sends `end`. If the caller speaks first, the call stays open.
11. A new caller message waits for the stopped turn to finish. So a tool call always has its result in the history before the next message.
12. When the WebSocket closes, the session is cleaned up.

### Conversation Relay messages we handle

| Direction | Type | What we do |
|---|---|---|
| In | `setup` | Check call SID against token; start a `CallSession` |
| In | `prompt` | Run a turn |
| In | `interrupt` | Stop the turn; remember what the caller heard |
| In | `error` | Log it |
| Out | `text` | Stream reply tokens; `last: true` ends the turn |
| Out | `end` | Hang up after the goodbye |

---

## 4. Code map

| Path | Purpose |
|---|---|
| `src/server.js` | Fastify app: `/health`, `/twiml`, `/ws`, `/inbox`. Entry point |
| `src/voice-agent.js` | `CallSession`: one live call. Streaming, interruptions, tool loop, fallbacks |
| `src/prompts.js` | Welcome greeting, the voice system prompt (same for every call) and the context of each call |
| `src/questionnaires.js` | Practice areas, teams and questions. The prompt, form checks and inbox all read from here |
| `src/tools.js` | `submit_instruction` and `end_call`, with the form checks |
| `src/store.js` | SQLite store for instructions |
| `src/inbox.js` | Team inboxes page and its sign-in |
| `src/simulator.js` | Typed calls in the terminal |
| `src/twiml.js` | Builds the Conversation Relay TwiML |
| `src/security.js` | Twilio signature check; per-call WebSocket tokens |
| `src/config.js` | Reads and checks environment variables |
| `test/` | `node --test` suites; `helpers.js` has a fake Anthropic client |
| `Dockerfile`, `docker-compose.yml` | Container image; local run with optional ngrok tunnel |
| `.env.example` | **Source of truth for all settings** |
| `PLAN.md` | Plan, timeline, rules checklist (private planning; review before the repo goes public) |

---

## 5. Configuration

All settings are environment variables. [`.env.example`](../.env.example) lists every one with an explanation; keep it current.

| Setting | Current value | Why |
|---|---|---|
| Voice model | `claude-haiku-5-5` | Fastest current model; speaks every turn |
| Effort | `low` | Shorter time to first word |
| Thinking | `disabled` | No silent pause before speech |
| Max output | 4,096 tokens | Room for a full instruction form. Spoken replies are short |
| Language | `en-GB` | British English recognition and voice |
| Voice | ElevenLabs `Fahco4VZzobUeiPqni1S` | Twilio's default en-GB ElevenLabs voice. To be chosen properly |
| Transcription | Deepgram | Conversation Relay default |

---

## 6. Environments

One Twilio number can send calls to only one server at a time. So each developer tests on their **own** number, and the production number is never pointed at a laptop.

| Environment | Who | Twilio number | Webhook points to | Notes |
|---|---|---|---|---|
| Local | curiouslymade | _tbc_ | `https://<ngrok-domain>/twiml` | Own Anthropic key and ngrok domain |
| Local | collaborator | _tbc_ | `https://<ngrok-domain>/twiml` | Own Anthropic key and ngrok domain |
| Production | — | _tbc_ (the judges' number) | `https://<host>/twiml` | Frozen from 25 January to 19 February |

---

## 7. Running and testing

- **Tests:** `npm test` (no network, no keys). CI runs the tests and builds the Docker image on every push and pull request.
- **Local server:** see the [README](../README.md#run-it-locally-docker).
- **Windows:** run Docker from Ubuntu (WSL2).

### Targets

| Measure | Target |
|---|---|
| Time from caller finishing to first word | ~1 second |
| Call length per matter | Under 4 minutes |
| Test suite | Under 10 seconds |

---

## 8. Decisions log

Newest first. Add a row whenever we choose between real options. Never delete rows; mark them superseded.

| Date | Decision | Why | Rejected |
|---|---|---|---|
| 15 Dec 2026 | One prompt holds the whole call flow | Callers jump between matters; one cached prompt is fast and simple | A separate prompt for each stage, as in November |
| 15 Dec 2026 | Code checks each instruction, picks the team and catches close dates | The model can miss a question; the code cannot | Trusting the form as the model fills it |
| 15 Dec 2026 | Callers hear the AI and transcript notice, then carry on if they are happy to | The story starts in the first reply | A separate yes or no question first |
| 15 Dec 2026 | SQLite through the Node.js built-in module | No new package or server; fits one instance and one volume. Node.js still marks it experimental | Postgres; JSON files |
| 15 Dec 2026 | Inboxes need a password and are off without one | They hold callers' details on a public host | An open page |
| 15 Dec 2026 | Project name is Twilio Hackathon; repo name unchanged | Working name; renaming the repo breaks links | |
| 15 Dec 2026 | Fresh build, November prototype used as a guide only | Clean code designed for Conversation Relay | Porting the Python prototype |
| 14 Dec 2026 | Repo private until shortly before submission | Rules only require public at submission | Public from day one |
| 14 Dec 2026 | Interruptions append a note instead of editing history | Keeps prompt cache and thinking blocks valid | Truncating the earlier assistant turn (starter's approach) |
| 14 Dec 2026 | Per-call signed WebSocket token, plus Twilio signature check on `/twiml` | Stops anyone spending the Anthropic budget by connecting to `/ws` | Open WebSocket |
| 14 Dec 2026 | Voice model runs with thinking off and low effort | Lowest latency; thinking would add silence | Adaptive thinking |
| 14 Dec 2026 | One Docker container, one instance, `/data` volume | Call state lives in memory; portable across hosts | Serverless; multiple instances |
| 14 Dec 2026 | US inbound-only number; no outbound calls | Judges mostly US; avoids robocall consent rules and toll fraud | UK number; outbound trigger |
| 14 Dec 2026 | No fine-tuning | Facts belong in retrieval and prompts; would not show in the demo | Fine-tuned small model |
| 14 Dec 2026 | Haiku 5.5 speaks; Sonnet 5.5 works in the background | Fast replies without losing extraction quality | One model for both |
| 14 Dec 2026 | Conversation Relay with ElevenLabs voice | Recommended product; we own the model loop | Agent Connect; Media Streams; ElevenLabs Agents platform |
| 14 Dec 2026 | Start from Twilio's Anthropic starter (MIT) | Working streaming and interruptions on day one | Port the Python November project |

---

## 9. Development log

The development log is in [DEVLOG.md](DEVLOG.md), newest entry first. Add an entry for each working session or merged pull request: what changed, and anything the other person needs to know. `/project-kit:close-session` writes it for you.

---

## 10. Open questions

| Question | Owner | Status |
|---|---|---|
| Can a cloned or custom ElevenLabs voice be used through Conversation Relay? | | Ask at office hours, 21 Dec |
| Does Twilio Conversation Memory work with Conversation Relay? | | Ask at office hours |
| Are ElevenLabs and Deepgram billed through Twilio credit? | | Check pricing |
| Which SMS registration route suits a UK entrant? | | Ask in Discord |
| Hosting provider | | Decide by 20 Dec |

---

## 11. Glossary

| Term | Meaning |
|---|---|
| Conversation Relay | Twilio service that turns call audio into text for our server and speaks our text back. Handles interruptions and turn-taking |
| TwiML | Twilio's XML instructions for a call. `/twiml` returns it |
| Call SID | Twilio's unique ID for a call (`CA…`) |
| System 1 / System 2 | The fast speaking model (Haiku) and the slower background model (Sonnet) |
| Matter | One legal problem. One call can contain several |
| Instruction | The structured record of one matter sent to a team |
| Conflict check | Checking that the firm does not already act for, or against, someone involved |
| Limitation | The legal deadline for bringing a claim. Shown to the team only, never told to the caller |
| ACAS | UK conciliation service; employment claims usually need an ACAS step first |
