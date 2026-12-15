# Twilio Hackathon: development log

This log has one entry for each session, with the newest entry first. `/project-kit:close-session` writes the entries. `/project-kit:start-session` reads them. Each person adds an entry for each session or merged pull request.

## 15th December 2026: Call flow, instructions and simulator

**Done**
- Wrote the full intake prompt and the questionnaires for employment, intellectual property, corporate, real estate and other matters.
- Added the `submit_instruction` and `end_call` tools, the SQLite store and the team inboxes at `/inbox`.
- Added the text simulator (`npm run simulate`) and the caller briefs in `docs/TEST-CALLS.md`.
- Fixed a fault in `CallSession`: a caller who spoke during a tool call could break the message history.
- Made the local port configurable with `PORT`, also in Docker.
- The suite has 38 tests. A typed call also passed against a local stand-in for the Anthropic API.

**Decisions**
- See the decisions log in `docs/OVERVIEW.md`: one prompt, form checks in code, SQLite, a password on the inboxes, and the notice at the start of the call.

**Not tested yet**
- No test used the real model, because there is no Anthropic key yet. The prompt needs test calls.
- Twilio does not document whether `end` waits for speech. Check the goodbye on the first live call.

**Next**
- [ ] Add an Anthropic key and run the scenarios in `docs/TEST-CALLS.md`.
- [ ] Adjust the prompt from the results.

## 15th December 2026: Project kit set up

**Done**
- Set up the project with the project kit: `CLAUDE.md`, `docs/TECHNICAL.md`, this log, milestones and a checked stack.
- Moved the development log from `docs/OVERVIEW.md` to this file.
- Added the place to get each value to `.env.example`.
- Added Docker Engine and Node.js to the stack.

**Decisions**
- The project name is Twilio Hackathon. The repository name stays `legal-intake-voice-agent`.
- We start a new build. The November 2026 prototype is a guide only. Its questionnaires and prompts are owned by Paul and we can adapt them.
- The project kit files hold procedures and the session log. `docs/OVERVIEW.md` holds the shared picture of the system.

**Milestones**
1. First live call: Haiku 5.5 answers a real Twilio call in an en-GB voice, and interruptions work.
2. Call flow and instructions: questionnaires, persona and guardrails run a full call, and `submit_instruction` lands in a team inbox.
3. System 2 and tell it once: Sonnet fills in answers from the story of the caller, and Haiku asks only the gaps.
4. Risk check: the conflict check flags matches, and the limitation clock shows on instructions.
5. Callback memory and SMS: a returning caller continues their matter, and the follow-up SMS sends.
6. Testing page and dashboard: judges see their own call live, with the latency meter and scorecard.
7. Resilience and deployment: fallbacks and silence handling work, and the hosted deployment has safeguards.
8. Submission: video, description and public repository submitted by 24th January 2027.

**Next**
- [ ] Get the Twilio account, promo code, a US number, the Anthropic key and the ngrok domain.
- [ ] Make the first live call (milestone 1).
- [ ] Choose the hosting provider and deploy for the first time by 20th December 2026.
- [ ] Invite the collaborator to GitHub, Twilio and the Devpost team.

## 14th December 2026: Starter set up

**Done**
- Set up the project from the `cr-anthropic-demo` starter by Twilio. Moved to Anthropic SDK 1.21 and Claude Haiku 5.5.
- Fixed the tool calling of the starter. It read tool input before the input arrived and did not return results to the model.
- Interruptions now stop generation. Added a fallback line and a refusal line.
- Added Twilio signature checks and per-call WebSocket tokens. Removed the tokens from the logs.
- Added a Docker image (Node.js 24 Alpine, non-root user, health check) and a Compose file with an ngrok tunnel. Tested the image in a container.
- Added 18 tests, the private repository, the living overview, `CONTRIBUTING.md` and CI.

**Decisions**
- See the decisions log in `docs/OVERVIEW.md`. It has 10 decisions from 14th December 2026.

**Next**
- [ ] Make the first live call.
