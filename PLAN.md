# Legal intake voice agent: Twilio Voice AI Hackathon plan

Created 14 December 2026. Track 1: The Voice AI Agent. Working name to be chosen by Paul (the FAQ advises against AI-generated names).

## The idea in one paragraph

A caller phones a law firm's intake line and tells their story in their own words. The agent works out which practice areas it touches, fills in each team's questionnaire from the story, and asks only what is missing. While the call runs, a background model builds a live picture of the people, dates and matters, checks every party for conflicts and starts a limitation clock. One structured instruction per matter lands in the right team's inbox. When the caller rings back, the agent picks up where they left off.

Builds on Paul's November 2026 proof of concept (`C:\Projects\Archive\Agentic Legal Triage`). Paul owns the questionnaires, prompts and routing rules outright. Everything else is new work after 1 December 2026.

---

## 1. Key dates

| Date (2026–27) | What |
|---|---|
| Today (14 Dec) | Register on Devpost. Only registered entrants can request a promo code |
| By 17 Dec | Request the $25 Twilio promo code (form on the Resources tab: `forms.gle/ovVrkQKSnznaJCSC8`). Takes 3 business days. No fulfilment 23 Dec to 4 Jan |
| Day the code arrives | Upgrade Twilio, buy the US number, **start SMS sender registration** (A2P 10DLC or toll-free verification; can take days to weeks) |
| By 20 Dec | First Docker deployment to the host, even if it only answers "hello" |
| Mon 21 Dec, 2–3pm GMT | EMEA office hours (Twilio Discord) |
| Wed 13 Jan, Mon 18 Jan 2–3pm GMT, Thu 21 Jan | Further office hours |
| Tue 20 Jan | Feature freeze (own deadline) |
| Fri 22 Jan, 12pm PT | Last day to request a promo code |
| **By Fri 22 Jan** | **Add a payment card and auto-recharge to Twilio.** The promo code expires on 25 Jan; a zero balance can suspend the account and the number during judging. Confirm the host, Anthropic and any free tiers run to 19 Feb |
| Sun 24 Jan | Submit (own deadline, one day early) |
| **Mon 25 Jan, 5pm PT (1am GMT 26 Jan)** | **Submission deadline. Promo code expires** |
| 4 to 16 Feb | Judging. Project must stay live and free to test until 16 Feb, 5pm PT |
| 19 Feb, 2pm PT | Winners announced. Change nothing (code, video, live app) until then |

---

## 2. Rules compliance checklist

Checked twice: once against the Official Rules, once against the About, Resources and FAQ pages.

### Eligibility and entry
- [x] Registered on Devpost ("Join Hackathon")
- [x] Adult, UK resident (not an excluded territory), no link to Twilio, Devpost or a judge's employer
- [x] No funding or contract from Twilio or Devpost (promo code is open to all)

### Project
- [ ] Built with **Conversation Relay** (one of the four allowed products)
- [ ] Real-time, interactive voice AI agent, Track 1
- [ ] Installs and runs consistently; works as shown in the video and description
- [ ] Existing project **significantly modified after 1 Dec 2026**, and the description says what changed
- [x] Authorised to use all third parties (Anthropic API; ElevenLabs and Deepgram through Twilio)
- [x] Original work, solely owned. Starter kit is MIT: keep its copyright notice and build substantially on it

### Submission
- [ ] Public GitHub repo with **all** source, assets and setup instructions (nothing left in a vendor dashboard)
- [ ] Open-source licence file (MIT), visible in the repo's About section
- [ ] No secrets in the repo (`.env` ignored, keys rotated if ever leaked)
- [ ] Text description: features, who it is for, how it uses Twilio, what was built after 1 Dec
- [ ] Demo video under 3 minutes, public on YouTube, in English
- [ ] Video shows a **real live call on a phone** (no mock-ups, no pre-recorded audio)
- [ ] Video has no third-party trademarks or unlicensed music (fictitious firm name, no logos)
- [ ] **Phone number included** in the submission (required even with other test options)
- [ ] Testing instructions, free and without restriction, until 16 Feb
- [ ] Architecture diagram (optional, included)

### After submission
- [ ] Live and unchanged until 19 Feb. Further work only in a fork
- [ ] Budget for Twilio, Anthropic and hosting costs from 25 Jan to 19 Feb (promo code has expired)

### Second-pass findings to keep in mind
1. The phone number is mandatory even though the About page says "or trigger".
2. Live until 16 Feb (rules) and frozen until 19 Feb (FAQ): do both.
3. "Without any restriction": abuse limits must not block judges. No PIN on the phone line. State every limit in the testing instructions.
4. Inbound only. No outbound trigger (US robocall consent rules for AI voices, toll fraud risk).
5. Keep the recording and AI notice at the start of the call (some US states need all-party consent). Say it is a demo for a fictitious firm and gives no legal advice.

---

## 3. Architecture

```mermaid
flowchart TB
    C[Caller's phone] --> N[Twilio number<br/>US, inbound only]
    N --> CR[Conversation Relay<br/>Deepgram STT · ElevenLabs en-GB voice · interruptions]
    CR <-->|text over WebSocket| S

    subgraph S[Server: Node + Fastify, from the Anthropic starter]
        F[Call flow + tools<br/>consent → story → matters → wrap-up]
        H[System 1: Haiku 5.5<br/>speaks every turn, streams]
        W[System 2: Sonnet 5.5<br/>extracts, builds graph, risk checks]
        F <--> H
        F <--> W
        W -->|notes, answered questions, STT hints| F
    end

    S --> DB[(Matter store + graph<br/>keyed by caller number)]
    S --> SMS[Twilio SMS<br/>reference + outstanding items]
    DB --> D[Testing page + live dashboard<br/>graph · questions ticked · inboxes · latency · scorecard]
```

### Components

| Component | Detail |
|---|---|
| Twilio number | US local number. First month free. Inbound voice and SMS only |
| Conversation Relay | `ttsProvider="ElevenLabs"`, en-GB voice (`<voiceId>-v4`), `transcriptionProvider="Deepgram"`, `language="en-GB"`, `interruptible="any"`, `ignoreBackchannel="true"`, `partialPrompts="true"`, `hints` updated mid-call |
| Call flow | Small state machine: consent → story → per-matter gaps → confirm → submit → wrap-up. Matter questionnaire loaded into the prompt when that matter starts |
| System 1 (Haiku 5.5) | `claude-haiku-5-5`, low effort, streamed straight to Conversation Relay. Cached system prompt. Target: first words within ~1 second |
| System 2 (Sonnet 5.5) | `claude-sonnet-5-5`, runs after each caller turn, never blocks speech. Writes answers, graph updates, risk flags and short notes back to System 1. Server-side fallbacks on |
| Tools | `submit_instruction` (from the old schema), `check_conflicts`, `lookup_caller`, `send_follow_up_sms` |
| Store | Calls, matters, answers, graph nodes and edges, keyed by caller number. Fictitious conflict list (clients and adverse parties) |
| Dashboard | Testing page, live per-call view, team inboxes, scorecard. Updated by server-sent events |
| Post-call check | Sonnet grades each call: no legal advice, all matters submitted, no repeated questions, guardrails held |
| Hosting | One Docker container on an always-on host. See "Deployment" below |

### Deployment (Docker)

The same image runs locally, on any container host, and on another machine.

| Part | Detail |
|---|---|
| Image | Node 24 on Alpine, runs as the non-root `node` user. No secrets in the image |
| Configuration | Environment variables only (`.env` locally, the host's secret store in production). `.env.example` lists them all |
| Health | `GET /health` for the host's health check and the Docker `HEALTHCHECK` |
| Data | `/data` volume for call history and callback memory. Must survive restarts and redeploys |
| Local | `docker compose up` runs the app. `docker compose --profile tunnel up` adds an ngrok container with a fixed domain, so the Twilio webhook never changes |
| Security | `/twiml` checks Twilio's request signature. It hands Conversation Relay a short-lived signed token, and `/ws` refuses connections without one, so nobody can spend the Anthropic budget by connecting directly |

**Host requirements** (Fly.io, Render, Railway, Azure Container Apps, or Cloud Run with one instance always running):
1. Always on: no scaling to zero. A cold start fails the first call.
2. WebSocket connections that stay open 15 minutes or more.
3. A persistent volume for `/data`.
4. A US East region, near Twilio's processing and the judges.
5. Exactly one instance: call state lives in the container.

**This machine:** Docker Engine 29.4 and Compose run inside Ubuntu (WSL2). Podman 5.8 is also installed on Windows. Run Docker commands from Ubuntu.

### What carries over from the November project

| Reused as is | Rebuilt |
|---|---|
| Questionnaires (`02`) | ElevenLabs workflow nodes → server state machine |
| Base persona, tone and guardrails (`03`) | `submit_instruction` client tool → server-side Claude tool |
| Instruction schema and routing table (`04`) | Post-call analysis → Sonnet scorecard |
| Demo caller scripts (`06`) | Browser web SDK app → Twilio phone call + dashboard |

---

## 4. Five improvements to lift the score

### 4.1 Tell it once (design, innovation)
The caller tells their story without interruption. Sonnet fills every questionnaire answer it can from the story. Haiku asks only the gaps and confirms rather than re-asks.
- **Visible:** "22 questions: 15 answered from the story, 7 asked", ticking off live.
- **Target:** under 4 minutes per matter.
- **Effort:** ~3 days.

### 4.2 No silence, graceful failure (technical implementation, design)
- Haiku acknowledges within ~1 second. Background work never makes the caller wait.
- `partialPrompts` lets Sonnet start before the caller finishes.
- Fallbacks: Sonnet slow or down → Haiku continues alone. Haiku fails → pre-written line, call continues. Silence → gentle prompt, then polite close.
- On interruption, keep only `utteranceUntilInterrupt` in the history.
- **Visible:** per-turn latency meter; one deliberate interruption in the video.
- **Effort:** ~3 days plus hardening week.

### 4.3 Live risk check (impact, innovation)
- **Conflict check:** each party added to the graph is checked against the fictitious client and adverse-party list. On a match, the agent says the firm may not be able to help with that matter and routes it to Client Services, without giving the reason.
- **Limitation clock:** deadlines worked out from dates on the call (for example employment tribunal: three months less one day), shown on the team's instruction as a countdown. **Never told to the caller** (no-advice guardrail).
- **Visible:** "Conflict: Redfern Retail Ltd is an existing client"; "Limitation: 41 days".
- **Effort:** ~3–4 days. Cut the limitation clock first if time runs short.

### 4.4 Picking up on callback (impact, innovation)
- After the call, one SMS: reference number and outstanding items. Depends on SMS sender registration being approved; if it is not approved by mid-January, show the message on the testing page instead.
- When the caller rings back from the same number, the agent recognises them, picks up the outstanding items, and updates the existing instruction.
- **Visible:** second short call in the video; inbox item moves from "outstanding: 2" to "complete".
- **Effort:** ~3 days.

### 4.5 Testing kit for judges (presentation, design)
- Testing page with three fictitious caller cards (single dismissal, two-matter cyclist, conflict case), the phone number, and a live view of the judge's own call (found by the last 4 digits of their number).
- Post-call scorecard.
- Doubles as the video set.
- **Effort:** ~3 days. Replaces the browser calling page.

---

## 5. Scope

| Priority | Items |
|---|---|
| **Must** | Conversation Relay + ElevenLabs voice; Haiku streaming with interruption handling; call flow with questionnaires; `submit_instruction`; team inboxes; Sonnet extraction; hosting, safeguards; video, repo, description |
| **Should** | 4.1 Tell it once; 4.2 No silence; 4.3 Conflict check; 4.4 Callback + SMS; 4.5 Testing kit; post-call scorecard |
| **Could** | 4.3 Limitation clock; STT hints from the graph; urgent callback booking; multilingual callers |
| **Won't** | Fine-tuning; firm-wide graph search; outbound calls; live transfer to a person; browser calling |

---

## 6. Timeline

| Week | Dates | Goal | Done when |
|---|---|---|---|
| 1 | 14–20 Dec | Accounts and first call | Promo code requested. Starter running in Docker with the ngrok container. Haiku 5.5 answers a real call in an en-GB ElevenLabs voice; interruptions work. First deployment to the host. Text-only test harness for prompts |
| 2 | 21–27 Dec | Call flow (light week) | Questionnaires, persona and guardrails carried over. State machine runs a full single-matter call. `submit_instruction` lands in an inbox. Office hours 21 Dec |
| 3 | 28 Dec–3 Jan | System 2 | Sonnet worker running per turn. Tell it once working. Graph stored per call |
| 4 | 4–10 Jan | Risk and memory | Conflict check, limitation clock, callback recognition, follow-up SMS |
| 5 | 11–17 Jan | Judges' view and resilience | Testing page and live dashboard. Fallbacks, silence handling, latency meter. Production deployment hardened (volume, health checks, uptime alert). Safeguards on |
| 6 | 18–24 Jan | Harden and ship | Feature freeze 20 Jan. Real-caller testing, latency tuning. Video, description, README, licence. Submit 24 Jan |
| — | 25 Jan–19 Feb | Frozen | Monitor spend and uptime only. No changes |

---

## 7. Judging criteria scorecard

All five criteria are equally weighted. Technical implementation is the first tie-break.

| Criterion | Original plan | With improvements | Proof in the submission |
|---|---|---|---|
| Technical implementation | 4.5 | 5 | Latency meter, interruption in video, fallbacks, two-model design in write-up |
| Design | 3.5 | 4.5 | Short calls, no repeated questions, natural en-GB voice, graceful failure |
| Potential impact | 4 | 4.5 | Instructions in team inboxes, conflict and limitation flags, callback |
| Innovation | 3.5–4 | 4.5 | Tell it once, live risk check, live graph |
| Presentation | 4.5 | 5 | Live call in first 10 seconds, split screen, testing kit |

---

## 8. Safeguards and costs

| Safeguard | Setting |
|---|---|
| Maximum call length | 12 minutes, agent wraps up politely at 10 |
| Calls per number | Generous daily cap (for example 15), stated in testing instructions |
| SMS | One per completed call, to the caller only. Prevents SMS pumping fraud |
| Twilio | Usage triggers for spend alerts. Voice geo permissions: no international outbound |
| Anthropic | Workspace spend limit. Prompt caching on |
| Twilio balance | Payment card and auto-recharge added before 22 Jan, so the account is not suspended when the promo code expires |
| WebSocket | Signed, short-lived token per call. Direct connections refused |
| Host | Health check and auto-restart. Uptime alert to Paul's phone |
| Data | Fictitious data only. Transcripts purged after 19 Feb |

Expected costs after the promo code expires (25 Jan to 19 Feb): Twilio number renewal, judges' call minutes and SMS, Anthropic usage, hosting. Set a total budget before submitting.

---

## 9. Demo video (under 3 minutes)

| Time | Shot |
|---|---|
| 0:00–0:12 | Phone rings, agent answers. Dashboard beside it starts filling in |
| 0:12–1:20 | Cyclist two-matter call: story told once, questions ticking off, one interruption handled, conflict check clear, limitation clock appears, two instructions land in two inboxes |
| 1:20–1:50 | Callback from the same number: agent picks up the missing dismissal letter, instruction moves to complete, SMS shown |
| 1:50–2:35 | How it works: Conversation Relay, ElevenLabs voice, Haiku 5.5 speaking, Sonnet 5.5 behind it, architecture diagram |
| 2:35–2:55 | Who it is for (law firm intake teams, after-hours callers) and close |

Write the script first. Record logged in. Cut dead air. No music unless royalty-free.

---

## 10. Submission package

- **Text description:** problem, audience, what the agent does, how Twilio powers it, what was built after 1 Dec (explicit list), limits.
- **Testing instructions:** phone number, the three caller cards, link to the testing page, limits, note that all data is fictitious.
- **Repo:** MIT licence, README with setup and architecture, `.env.example`, no secrets.
- **Architecture diagram:** section 3 as an image.

---

## 11. Open questions

1. Can a cloned or custom ElevenLabs voice be used through Conversation Relay? (Ask at office hours.)
2. Does Twilio Conversation Memory work with Conversation Relay, and is it worth using over our own store?
3. Are ElevenLabs and Deepgram usage billed through Twilio credits? (Check Twilio pricing.)
4. ~~Project name.~~ Decided 15 December: Twilio Hackathon.
5. Persistence: SQLite, decided 15 December. Graph rendering library: check packages before installing.

## 12. Actions this week

- [x] Register on Devpost
- [x] Create the Twilio account and request the promo code by 17 Dec (track + 1–2 sentence description). Waiting for the code
- [ ] When the code arrives: upgrade, buy a US number, start SMS sender registration (ask in the Discord which route suits a UK entrant)
- [ ] Anthropic API: API key created. Still to confirm: spend limit and rate-limit tier
- [ ] Free ngrok account with a reserved static domain
- [ ] Hosting account with a payment card; first deployment by 20 Dec
- [ ] Private GitHub repo with secret scanning on
- [ ] Decide how to call a US number from the UK cheaply
- [x] Clone the Anthropic starter (`pkamp3/cr-anthropic-demo`, branch `step4-tool-calling`) and update the SDK and models
- [x] Dockerfile and Compose file
- [ ] Choose the en-GB ElevenLabs voice
- [ ] Add office hours (21 Dec) to the calendar
