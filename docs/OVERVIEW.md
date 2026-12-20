# Project overview

**A living document.** It describes the system as it is now, not as planned. Every pull request that changes behaviour, architecture, configuration or a decision updates this file in the same pull request (see [CONTRIBUTING.md](../CONTRIBUTING.md)).

_Last updated: 20 December 2026_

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
| System 1: Haiku 5.5 streaming replies | ✅ | | Full intake prompt. Typed calls on the real model start to reply in about half a second |
| Interruption handling | ✅ | | Stops generation; tells the model what the caller heard |
| Fallback and refusal lines | ✅ | | Agent never goes silent on an error |
| Limits of the phone line | ✅ | | At most 5 calls at the same time, and 15 minutes for each call. Check on a live call |
| Silence handling | 🔨 | | One prompt, then a goodbye. Built and tested in code. The wait is an estimate. Check it on a live call |
| Speech recognition hints | 🔨 | | The firm name and legal words go to Deepgram. Check on a live call |
| Progress cues | 🔨 | | The agent says "Just two more questions" or "Now, the lease." Built in the prompt. Check on a live call |
| Urgent fast track | 🔨 | | A hearing, eviction, arrest or deadline in the next few days gives a short call and a call back within the hour. Tested in code. Check the call on the real model |
| Three-word reference | 🔨 | | The caller hears a reference such as "amber river lantern" at the end. With it, they can carry on from any number for 24 hours. Tested in code |
| Keypad entry | 🔨 | | The caller can tap a phone number or a date on the keypad. Tested in code. Check on a live call |
| Other languages | 🔨 | | The agent changes to Polish, Romanian, Ukrainian, Spanish or French. The team still gets English. A native speaker must check the fixed lines. Check on a live call |
| Docker image and Compose (with ngrok) | ✅ | | Smoke-tested in a container |
| First real phone call | ⬜ | | Waiting for Twilio upgrade and number |
| Hosted deployment | ⬜ | | Host not chosen yet |
| Call flow: notice → story → matters → details → questions → one summary → wrap-up | 🔨 | | Three typed calls on the real model reached the end. Needs all scenarios and a real call |
| Questionnaires, persona and guardrails | 🔨 | | Four practice areas plus other. A simulated call with two matters takes about 4 minutes, down from about 7. Needs live test calls |
| `submit_instruction` tool and team inboxes | ✅ | | Required answers checked in code. `/inbox` needs a password |
| Agent ends the call | 🔨 | | Built. The wait for the goodbye is an estimate. Check it on a live call |
| Text simulator (`npm run simulate`) | ✅ | | Same session, prompt and tools as a real call |
| System 2: Sonnet 5.5 form filler | ✅ | | Listens to both sides and fills in the forms. Typically takes 1 to 3 seconds. The caller does not wait |
| Tell it once (answers filled from the story) | 🔨 | | The voice model gets notes of what is answered, needed and not recorded. Needs all scenarios |
| Per-call knowledge graph | ⬜ | | Week 3 |
| Conflict check | ⬜ | | Week 4 |
| Limitation clock | ⬜ | | Week 4. Cut first if short of time |
| Callback recognition | ✅ | | A caller who rings back from the same number within 24 hours carries on from the same point. Tested with simulated phone calls on the real models |
| Follow-up SMS | ⬜ | | Needs SMS sender registration |
| Call page at `/` | 🔨 | | Transcript on the left, form on the right, in four styles. The caller accepts that this is an AI before a typed call starts. Fills in the forms during a live typed call (`INSECURE_DEV_MODE` only). Also plays a sample call and opens the form of a phone call |
| Hand-off view | ✅ | | Opens when the caller selects **What next?** after the call. Shows each matter, its priority and its team |
| Questions tab | 🔨 | | Add, remove or switch off questions, and close an area of law. The browser keeps the changes. Typed calls use them. Phone calls do not yet |
| Form of a phone call, opened with a code | ✅ | | The agent reads out a six-digit code. The caller enters it on the page and sees the form fill in. Tested with simulated phone calls on the real models. A text message with the code comes later |
| Typed corrections | ✅ | | The caller selects an answer and types over it. Speech does not replace a typed answer |
| Early hang-up | ✅ | | Matters that are not recorded go to the team from the form, marked as not confirmed |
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
5. Each finished caller utterance arrives as a `prompt` message. `CallSession` sends the history to Haiku 5.5 and streams each sentence back as a `text` message (`last: false`), then sends `last: true`.
6. If the caller talks over the agent, Conversation Relay sends `interrupt` with `utteranceUntilInterrupt`. The server stops the model stream. On the caller's next turn, it adds a note saying which words the caller actually heard. Earlier turns are never edited, so the prompt cache stays valid.
7. If the model request fails or the model refuses, the agent speaks a fixed fallback line and the call continues.
8. Haiku gives one summary of all the matters. When the caller confirms it, Haiku calls `submit_instruction` for each matter. The code checks the form. If a required answer is missing, the model gets the question IDs back and asks for them. "unknown" and "declined" are valid answers.
9. The instruction is saved, one for each matter on a call. A second submission for the same matter replaces the first. The code picks the team. It also marks the matter urgent if a future date is within 92 days.
10. After the goodbye, Haiku calls `end_call`. The server waits for about the length of the goodbye, then sends `end`. If the caller speaks first, the call stays open. If the next reply is only another goodbye, the call still ends.
11. A new caller message waits for the stopped turn to finish. So a tool call always has its result in the history before the next message.
12. `FormFiller` (System 2) hears each turn of the caller and the agent. Sonnet 5.5 returns the matters, the new answers and the question that the agent asks. One request runs at a time, and later turns share the next request.
13. The answers go on a shared first page and one form for each matter. Only a correction or an addition can replace an answer.
14. At the next turn, the voice model gets a short note if the forms changed. It lists what is answered, what is needed and which matters are not recorded. The form answers also fill gaps in `submit_instruction`.
15. If Haiku calls `end_call` before it records each matter, the tool refuses once and names the matters. A second `end_call` ends the call, because the caller may not want a matter passed on.
16. If System 2 fails, the call continues without it. The next turn catches up.
17. When the WebSocket closes, the server waits up to 8 seconds for System 2 to hear the last words. It then saves each matter that is not recorded, from the form alone. The inbox shows that the caller did not confirm it. If the caller did not want a matter passed on, it is not saved.
18. Each phone call has a random six-digit code in `LiveCalls`. From the second turn, the server speaks one fixed sentence with the code before the reply of the agent.
19. The page sends the code to `/watch`. The server replies with everything so far, then with each new event. The code works until 10 minutes after the call.
20. A wrong code costs one second and closes the connection. At most 20 connections can try a code at the same time. `/watch` accepts connections from the same site only.
21. When the caller opens the form, the voice model gets a note that it does not need to read answers back.
22. When the caller types an answer, the page sends it to the server. The answer stays on the form and speech cannot replace it. The voice model gets the exact spelling. A recorded instruction is saved again with the correction.
23. `Callbacks` finds the last call from the same number at `/twiml`. If there is one, the greeting asks "Is that Chloe?". The TwiML carries the SID of that call, and `/ws` gets it back in `setup`.
24. The voice model does not get the details of the earlier call yet. Until somebody confirms, nothing new goes on the form that they can see. A number can belong to several people.
25. If the caller confirms, Haiku calls `resume_call`. The tool returns the earlier conversation and the answers. The forms continue, and each matter stays in its first record.
26. If the form of the earlier call is still on a screen, it goes live again. The old code and the new code both open it.
27. If the line dropped a moment ago and the first call is still open, the server finishes that call first.
28. `submit_instruction` refuses once if the caller did not hear a summary.
29. Each sentence of the voice model is checked before it is spoken. A sentence in which the model thinks aloud is kept back and logged.
30. `/twiml` counts the calls in progress, and the calls that it let in less than 2 minutes ago that have not connected. At `MAX_CALLS`, Twilio says that all lines are busy and hangs up.
31. The TwiML gives Deepgram a list of hints: the firm name and legal words from `src/questionnaires.js`. It also asks for speaker events.
32. After the agent speaks, the server waits for the time that the words take to say, plus `SILENCE_SECONDS`. If the caller says nothing, the server says "Are you still there? Take your time." After a second silence, it says goodbye and ends the call. The model gets a note about the prompt on the next turn.
33. A `clientSpeaking` speaker event stops the wait, so that a caller who tells a long story does not hear the prompt.
34. One minute before `MAX_CALL_MINUTES`, the voice model gets a note to go to the summary. At the limit, the server says a fixed goodbye and ends the call. Matters that are not recorded go to the team from the form, as for an early hang-up.
35. The form notes give the number of required answers that are left. When few are left, the agent says "Just two more questions" or "Last question". It does this at most twice in a call.
36. On the urgent fast track, the agent asks only for a name, a phone number and the urgent date. It calls `submit_instruction` with `fast_track: true`. The code then passes on each question that nobody asked as "Not asked (urgent call)".
37. A key date in the next 7 days also puts a matter on the fast track. The inbox shows "Call back within the hour" and puts these matters first.
38. Each record has a three-word reference from `src/reference.js`, for example "amber river lantern". `submit_instruction` returns it, and the agent says it before the goodbye. The inbox shows it.
39. A caller can say the reference from any number. The agent calls `resume_call` with the words. The server finds the call of the last 24 hours with that reference and carries on, as for a caller who rings back. The agent can try two references on each call.
40. The TwiML sets `dtmfDetection`. Each key press arrives as a `dtmf` message. `Keypad` collects the digits until the caller presses hash or stops for 3 seconds. The agent then gets one turn, such as "[Keypad: 07700900123]". Star clears the digits. The server does not log digits.
41. The TwiML has one `<Language>` element for each code in `EXTRA_LANGUAGES`. When the caller asks for one of them or speaks one, the agent calls `switch_language`. The server sends a `language` message to Conversation Relay, and Twilio uses its default voice and speech model for that language.
42. After a change of language, the silence prompt and the goodbyes are in that language. The spoken code is in English, so it is not offered after a change. The form filler and `submit_instruction` stay in English.

### Conversation Relay messages we handle

| Direction | Type | What we do |
|---|---|---|
| In | `setup` | Check call SID against token; start a `CallSession` |
| In | `prompt` | Run a turn |
| In | `interrupt` | Stop the turn; remember what the caller heard |
| In | `dtmf` | Add the digit to the keypad entry |
| In | `info` (`clientSpeaking`) | Stop the silence wait. The documentation does not show this message, so the server also accepts `type: "clientSpeaking"`. Check the format on a live call |
| In | `error` | Log it |
| Out | `text` | Stream reply tokens; `last: true` ends the turn |
| Out | `language` | Change the language of speech and recognition |
| Out | `end` | Hang up after the goodbye |

---

## 4. Code map

| Path | Purpose |
|---|---|
| `src/server.js` | Fastify app: `/health`, `/twiml`, `/ws`, `/watch`, `/inbox`. Entry point |
| `src/voice-agent.js` | `CallSession`: one live call. Streaming, interruptions, tool loop, fallbacks |
| `src/call.js` | Puts one call together: the voice session, the form filler and the tools |
| `src/form-filler.js` | `FormFiller`: System 2 for one call |
| `src/callbacks.js` | `Callbacks`: recognises a number or a reference that rang before and hands over the earlier call |
| `src/reference.js` | Three-word references: the word list, a new reference, and the reference in what a caller says |
| `src/keypad.js` | `Keypad`: collects the keys that the caller presses into one entry |
| `src/live-calls.js` | `LiveCalls`: the codes of phone calls. `/watch`: the form of a phone call on a screen |
| `src/typed-calls.js` | `/talk`: typed calls for the call page. Development only |
| `src/prompts.js` | Welcome greeting, the voice system prompt (same for every call) and the context of each call |
| `src/questionnaires.js` | Practice areas, teams and questions. The prompt, form checks and inbox all read from here |
| `src/tools.js` | `submit_instruction` and `end_call`, with the form checks |
| `src/store.js` | SQLite store for instructions, and for calls of the last 24 hours |
| `src/inbox.js` | Team inboxes page and its sign-in |
| `src/changes.js` | Checks and applies changes from the Questions tab for one call |
| `src/pages.js` | Serves the files in `public/` and the questionnaires |
| `public/app.js` | Starts and ends calls, and changes the page and the form style |
| `public/call-page.js` | The forms and the transcript during a call |
| `public/handoff.js` | The view of where each matter goes after the call |
| `public/questions.js` | Questions tab |
| `public/shared.js` | Questionnaires and changes that the other page files use |
| `public/sample-call.js` | The scripted sample call |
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
| Form filler model | `claude-sonnet-5-5` | Stronger model, in the background. If it declines a request, the API retries on another model |
| Form filler effort | `low`, no thinking | The forms must keep up with the conversation |
| Name | `Oncetold` | Set `FIRM_NAME` to change it on the page and in the greeting. Working name |
| Host | `127.0.0.1`, or `0.0.0.0` in Docker | A local server is not open to the network |
| Language | `en-GB` | British English recognition and voice |
| Voice | ElevenLabs `Fahco4VZzobUeiPqni1S` | Twilio's default en-GB ElevenLabs voice. To be chosen properly |
| Transcription | Deepgram | Conversation Relay default |
| Calls at the same time | 5 (`MAX_CALLS`) | Keeps the cost of a public number under control during judging |
| Length of a call | 15 minutes (`MAX_CALL_MINUTES`) | The two-matter test call takes about 4.5 minutes |
| Silence before a prompt | 8 seconds (`SILENCE_SECONDS`) | Time to think, but no long dead air |
| Other languages | `pl-PL,ro-RO,uk-UA,es-ES,fr-FR` (`EXTRA_LANGUAGES`) | Large language groups in the UK that Twilio serves with ElevenLabs and Deepgram. Welsh, Urdu and Punjabi are not available |
| Keypad | On (`dtmfDetection`) | Numbers are the weakest part of speech recognition |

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
| 20 Dec 2026 | The agent changes language only when the caller asks or speaks another language | Automatic detection (`multi`) changes speech recognition for every English call too, and English is the main demonstration | `transcriptionLanguage="multi"` from the start |
| 20 Dec 2026 | Twilio's default voice for each extra language | No voice choice is necessary for each language, and the defaults are ElevenLabs and Deepgram | A voice ID for each language |
| 20 Dec 2026 | A three-word reference as well as the caller's number | A caller can carry on from another phone or a withheld number, and words are easier to remember than digits. 256 words give about 16.7 million references, and each call can try two | A number reference; the caller's number only |
| 20 Dec 2026 | The code can put a matter on the fast track, but only the agent can skip questions | A close hearing must not be missed. Questions that nobody asked must say so | Fast track from the model only |
| 20 Dec 2026 | Keypad entries reach the agent as one turn, with no words of the server | The agent decides what the digits answer. The form filler hears the same turn | Fill the phone number field directly |
| 20 Dec 2026 | The server says the silence prompt and the time-limit goodbye, not the model | Fixed lines cost no model call and cannot go wrong. The model gets a note | Ask the model for the words |
| 20 Dec 2026 | Estimate when the speech ends, and stop the wait at a `clientSpeaking` event | Conversation Relay does not say when the speech ends. The goodbye uses the same estimate | `partialPrompts`, which changes how every prompt arrives |
| 20 Dec 2026 | Limit calls at `/twiml`, and count calls that are still connecting | A caller above the limit hears a clear message from Twilio and costs nothing | Refuse the WebSocket, which leaves the caller in silence |
| 20 Dec 2026 | The limits cannot be switched off | The number is public during judging. A limit of 0 would be a mistake | 0 turns a limit off |
| 16 Dec 2026 | A caller who rings back must say who they are before the earlier call is used | Several people can share a number. The greeting gives a first name and nothing more | Continue at once on the number alone |
| 16 Dec 2026 | Keep a call for 24 hours | Enough for a dropped line or a forgotten detail, and personal data does not stay longer than necessary. Instructions stay | Keep every call |
| 16 Dec 2026 | Check each sentence before it is spoken | The voice model runs without thinking and sometimes reasoned aloud. The check adds about 0.1 seconds | Turn thinking on, which adds a silence |
| 16 Dec 2026 | The server speaks the code sentence | The model repeated the instruction to the caller | A note that asks the model to say it |
| 16 Dec 2026 | The agent reads out a code that opens the form | A person on the phone does not have the page open. A spoken code needs no SMS registration. A text message can carry the same code later | Text message only; no form for phone calls |
| 16 Dec 2026 | (Superseded) A note in the conversation tells the agent to offer the code | With a rule in the prompt only, the agent did not offer it in a test call | A rule in the prompt only |
| 16 Dec 2026 | What the caller types always wins | Speech recognition gets names wrong, and the caller knows the correct spelling | The last answer wins |
| 16 Dec 2026 | One summary at the end, and no read-back of each answer | The long test call took about 7 minutes, and much of it was checks and thanks | A summary for each matter |
| 16 Dec 2026 | Save unfinished matters after a hang-up, marked as not confirmed | The team can call back. Before, the matter was lost | Keep only confirmed matters |
| 15 Dec 2026 | The caller accepts a short notice before a typed call | A person must know that this is an AI before the call starts. Small text on the page was easy to miss | Small text under the buttons |
| 15 Dec 2026 | Working name Oncetold | The caller tells the story once. A quick web search found no product with this name. Not a trademark check | Wordfall, Saidwell, Earshot, Spoken For |
| 15 Dec 2026 | Call page uses the Day theme of the Two Moons design system | One style with our other work. Tracked changes suit corrected answers | Handwriting and turning pages |
| 15 Dec 2026 | Changes to questions travel with each typed call | No accounts or shared settings are necessary for the demonstration | Saved settings on the server |
| 15 Dec 2026 | One form for each area of law, after one shared first page | The caller gives names and contact details once | One form for each type of problem |
| 15 Dec 2026 | The form filler sends one structured answer and the code applies it | Simple to check and test. The page, the notes and the tools use the same forms | The form filler calls tools |
| 15 Dec 2026 | `end_call` refuses once if a matter is not recorded | In a test call, the agent said goodbye and did not record the second matter | A rule in the prompt only |
| 15 Dec 2026 | Typed calls on the page work only in development | They spend API credit without a Twilio signature | Typed calls on the public page |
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
