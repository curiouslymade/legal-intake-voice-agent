# Working on this project

Two people, six weeks, one hard deadline. These rules keep us out of each other's way. Read [docs/OVERVIEW.md](docs/OVERVIEW.md) first: it is the shared picture of the system.

## Who does what

| Person | GitHub | Owns |
|---|---|---|
| | @curiouslymade | _tbc_ |
| | _tbc_ | _tbc_ |

Split work by area so two people rarely edit the same file in the same week. Suggested areas: **voice** (call flow, prompts, System 1), **system-2** (Sonnet worker, graph, risk checks), **dashboard** (testing page, live view), **infra** (Docker, hosting, Twilio setup).

## The workflow

1. **Every piece of work starts as an issue.** Assign it to yourself before you start, add its area label and its milestone. If it isn't assigned, nobody is on it.
2. **Branch from `main`:** `feat/short-name`, `fix/short-name`, `docs/short-name` or `chore/short-name`.
3. **Never push to `main` directly.** GitHub can't enforce this while the repo is private on the free plan, so it's on us.
4. **Open a pull request early** (draft is fine) so the other person can see what's coming.
5. **The other person reviews.** Aim to review within 24 hours. Small pull requests get reviewed faster: aim for one change, under ~400 lines.
6. **Squash and merge** when CI is green and the review is approved. Delete the branch.

## Definition of done

A pull request is ready to merge when:

- [ ] CI is green (tests pass, Docker image builds).
- [ ] New behaviour has tests. Bugs get a test that failed before the fix.
- [ ] **`docs/OVERVIEW.md` is updated:** status table, anything in sections 2–7 that changed, a decisions log row for any real choice, and an entry in `docs/DEVLOG.md`.
- [ ] Every new setting is in `.env.example`, with a comment.
- [ ] No secrets, real personal data or real firm names anywhere, including test fixtures.
- [ ] New npm packages were safety-checked and are noted in the pull request.

## Secrets and accounts

- **Never** commit `.env`, keys or tokens, or paste them into issues, pull requests, chat or email. Share them through a password manager.
- **Anthropic:** each of us uses our own API key in our own `.env`, with a spend limit on the workspace.
- **Twilio:** one account (the hackathon entrant's). Invite the other person as a user in the Twilio Console. Each of us has **our own test number** pointed at our own ngrok domain. Nobody points the production number at a laptop.
- **ngrok:** each of us has our own free account and reserved domain.
- If a secret leaks, rotate it immediately and tell the other person. Deleting it in a later commit is not enough: it stays in the history.

## Local setup

```bash
git clone https://github.com/curiouslymade/legal-intake-voice-agent.git
cd legal-intake-voice-agent
cp .env.example .env        # fill in your own values
npm install
npm test
docker compose --profile tunnel up --build
```

Then set your test number's **A call comes in** webhook to `https://<your-ngrok-domain>/twiml`. On Windows, run Docker from Ubuntu (WSL2).

## Code conventions

- Node 24, ES modules, no build step. Keep dependencies few.
- Settings come from environment variables via `src/config.js`. No hard-coded keys, URLs or numbers.
- The agent's words are spoken aloud: no lists, symbols or formatting in anything sent to Conversation Relay.
- Call history is append-only. Don't edit earlier turns; add a note to the next one instead (see the decisions log).
- Commit messages: short imperative summary ("Add conflict check tool"), then a blank line and the why if it isn't obvious.

## Staying in sync

- **Before starting work:** pull `main`, read `docs/DEVLOG.md` and open pull requests.
- **Decisions:** if we choose between real options, it goes in the decisions log in the same pull request. Chat is not a record.
- **Blocked?** Add the `blocked` label and say what you're waiting for.
- **Weekly check-in** (15 minutes): look at the milestone, move anything that won't make it, agree the next week's split.

## Freeze dates

| Date | Rule |
|---|---|
| 20 January 2027 | Feature freeze. Only fixes, tests, docs and the video after this |
| 25 January 2027, 5pm PT | Submission. From here **nothing changes** in the repo, the deployment or the Devpost entry until winners are announced on 19 February |
| After 25 January | Any further work happens in a fork |

## Hackathon rules that affect code

- The repo must contain everything needed to run the project. Nothing may live only in a vendor dashboard.
- The repo must be public with the MIT licence visible before we submit. Check history for secrets before making it public.
- No third-party trademarks or real firm names in the code, demo data or video.
