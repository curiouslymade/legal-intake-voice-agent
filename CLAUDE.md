# Twilio Hackathon

A phone agent for a fictional UK law firm. A caller describes their legal problem in their own words. The agent asks only the questions that remain, checks for risks and sends an instruction to the firm. It is our entry for Track 1 (The Voice AI Agent) of the Twilio Voice AI Hackathon, with a submission deadline of 25th January 2027.

The GitHub repository is `curiouslymade/legal-intake-voice-agent`. It is private until shortly before submission.

## Project record

This project uses the project kit. `/project-kit:start-session` and `/project-kit:close-session` keep these files up to date.

| Content | File |
|---|---|
| Shared picture of the system: status, architecture, call flow, decisions | `docs/OVERVIEW.md` (the living document) |
| Install, configuration and run procedures | `docs/TECHNICAL.md` |
| Work done, decisions and next tasks | `docs/DEVLOG.md` (newest entry first) |
| Plan, timeline and hackathon rules checklist | `PLAN.md` |
| Team workflow: issues, branches, pull requests, definition of done | `CONTRIBUTING.md` |
| Environment variables, and the place to get each one | `.env.example` |
| Feature milestones (the timeline above the prompt) | `.claude/milestones.json` |
| Libraries, services and tools, with checks | `.claude/stack.json` (the Project Kit pane) |
| Local and live address of the app | `.claude/app.json` (the App section of the pane) |

## Work rules

- Start each session with `/project-kit:start-session`. End each session with `/project-kit:close-session`.
- Two people work on this repository. Follow `CONTRIBUTING.md`. Do not push to `main`. Use a branch and a pull request.
- Update `docs/OVERVIEW.md` in the same pull request as each change to behaviour, architecture, configuration or a decision.
- Check each library with the kit before you suggest or install it. Do not use a flagged (✗) library.
- Record each new library, service or tool in the stack, with its purpose.
- Record the local server address and the live address with `set_app_links` when they change.
- Add each new environment variable to `.env.example`. Do not commit `.env`.
- Record each decision and its reason in the development log and in the decisions log of `docs/OVERVIEW.md`.
- Use only fictitious data. Do not use real firm names, real people, real case details or trademarks.
- Keep the hackathon rules in `PLAN.md` section 2 in view. Do not change the code, the video or the live app after submission until 19th February 2027.
- Write all documents in ASD-STE100 style, at approximately 80%. See "Writing style".

## Writing style

Write each document in Simplified Technical English (ASD-STE100), at approximately 80% conformance:

- Use British English. Do not use contractions, em dashes, en dashes, semicolons or exclamation marks.
- Write a procedure as a numbered list, with one instruction in each sentence. Use the imperative.
- Keep procedural sentences to 20 words or fewer, and descriptive sentences to 25 words or fewer.
- Use the active voice and simple tenses.
- Use one term for one item.
- Write dates as `21st November 2026`.
- Keep code, commands, file paths and names exactly as they are.

## Conventions

- Node.js ES modules (`"type": "module"`). No build step and no TypeScript.
- Source code is in `src/`. Tests are in `test/`, with the name `*.test.js`, and use `node:test`.
- Tests do not use the network or real keys. Use the fakes in `test/helpers.js`.
- Pin each dependency to an exact version in `package.json`.
- Read all configuration through `loadConfig` in `src/config.js`. Do not read `process.env` in other files.
- Do not write secrets, tokens or full caller numbers to the logs.
- Use the models `claude-haiku-5-5` (voice, System 1) and `claude-sonnet-5-5` (background, System 2).
- Use LF line endings. `.gitattributes` enforces this.
- The November 2026 prototype in `C:\Projects\Archive\Agentic Legal Triage` is a guide only. Write new code. Do not copy its code.
