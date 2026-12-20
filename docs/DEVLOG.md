# Twilio Hackathon: development log

This log has one entry for each session, with the newest entry first. `/project-kit:close-session` writes the entries. `/project-kit:start-session` reads them. Each person adds an entry for each session or merged pull request.

## 20th December 2026: Five improvements for callers

**Done**
- Progress cues. The form notes give the number of answers that are left. The agent says "Just two more questions" or "Now, the lease", at most twice in a call.
- Urgent fast track. For a hearing, eviction, arrest or deadline in the next few days, the agent asks only for a name, a number and the date. It promises a call back within the hour during office hours. The inbox shows "Call back within the hour" and puts these matters first. A key date in the next 7 days also puts a matter on the fast track.
- Three-word reference (`src/reference.js`). The agent says the reference, for example "amber river lantern", before the goodbye. A caller can say it from any number within 24 hours to carry on. The inbox shows it.
- Keypad entry (`src/keypad.js`). The caller can tap a phone number or a date and press hash. The agent gets the digits as one turn.
- Other languages. The agent can change to Polish, Romanian, Ukrainian, Spanish or French with the `switch_language` tool. The TwiML has one `<Language>` element for each one (`EXTRA_LANGUAGES`). The silence prompt and the goodbyes are translated. The forms and the instructions stay in English.
- A call from a withheld number is remembered for its reference only.
- The suite has 104 tests.

**Known limits**
- No real phone call was made. Check the keypad messages and the change of language on the first real call.
- A native speaker must check the translated fixed lines in `src/voice-agent.js` before the line is public.
- After a change of language, the agent does not offer the form code, because the code sentence is in English.
- Somebody who guesses a reference gets the earlier call. Each call can try two references. Use a stronger check for real clients.
- The welcome greeting is in English only.

**Next**
- [ ] Run typed calls on the real model for the fast track, the reference and a call in Polish.
- [ ] On the first real call, tap a number on the keypad and ask for Polish.
- [ ] Ask a native speaker to check the translated lines.

## 20th December 2026: Limits of the phone line, silence and hints

**Done**
- `/twiml` limits the calls at the same time (`MAX_CALLS`, default 5). Above the limit, Twilio says that all lines are busy and hangs up. Calls that are still connecting count too.
- Each phone call has a time limit (`MAX_CALL_MINUTES`, default 15). One minute before, the model gets a note to go to the summary. At the limit, the server says a fixed goodbye and ends the call. Matters that are not recorded go to the team from the form.
- A silent caller hears "Are you still there? Take your time." after `SILENCE_SECONDS` (default 8). After a second silence, the agent says goodbye and ends the call.
- The TwiML sends speech recognition hints: the firm name and legal words such as ACAS and dilapidations. It also asks for speaker events, so that a caller who is still speaking does not hear the silence prompt.
- Fixed the 7 tests in `test/live-calls.test.js` that Node.js 22 cancelled. The test now keeps the process alive while it waits for the delay after a wrong code.
- The suite has 89 tests. They pass on Node.js 22 and Node.js 24.

**Known limits**
- Conversation Relay does not say when the speech ends. The silence wait uses the same estimate as the goodbye.
- The documentation does not show the speaker event message. The server accepts it in two forms and logs `info` messages at debug level.

**Next**
- [ ] On the first real call, set `LOG_LEVEL=debug` and check the speaker event message.
- [ ] On the first real call, stay silent after a question and check the wait.
- [ ] Tell the judges each limit in the testing instructions.

## 16th December 2026: Callback

**Done**
- A caller who rings back from the same number within 24 hours can carry on (`src/callbacks.js`). The agent asks "Is that Chloe?", then continues at the same question.
- The earlier matter stays in one record. A matter that was not confirmed at the hang-up becomes confirmed after the second call.
- If the form is open on a screen, it goes live again and says "Welcome back, Chloe".
- If somebody else answers, the agent says nothing about the earlier call and starts a new one.
- A caller can also ring back after a finished call to add or change something.
- Withheld numbers are never recognised.
- Added **Call back** to the call bar after a typed call.
- The sample call now has a dropped line and a callback. It takes about 95 seconds.
- The server speaks the sentence with the code. Each sentence of the model is checked before it is spoken.
- `submit_instruction` asks once for a summary if the caller did not hear one.
- An optional question that nobody asked no longer shows as "declined" in the inbox.

**Measured**
- Simulated phone calls on the real models: a dropped line, a callback after a finished call, and a different person on the same number. All gave the correct result.
- The two-matter call takes about 4.3 to 4.6 minutes.
- The agent still sometimes asks one question that the caller already answered: 1 time in 12 repeats of a difficult turn.
- The suite has 80 tests.

**Known limits**
- Somebody who can fake the number and says "yes" gets access to the earlier call for 24 hours. Use a stronger check for real clients.
- The conversation of each call stays in `intake.db` for 24 hours. Old calls are deleted when the server starts and when a number is looked up.
- Two callers who share one number: the agent asks for the latest caller only.

**Next**
- [ ] Test a real dropped line when Twilio gives access.

## 16th December 2026: Live form with a code, corrections and a shorter call

**Done**
- Added a six-digit code for each phone call (`src/live-calls.js`). The agent reads it out. The caller enters it on the page and sees the form.
- A link with the code after `#`, for example `/#482719`, opens the form at once. A text message can use this link later.
- The caller can select an answer and type over it. The correction shows as a tracked change. It also corrects an instruction that a team already has.
- Shortened the call. The agent groups its questions, does not read answers back and gives one summary of all the matters.
- Matters that are not recorded at a hang-up now go to the team. The inbox and the hand-off view show that nobody confirmed them.
- Rewrote the sample call. It starts with an empty code box. The agent reads out the code, the form opens, and the caller corrects a surname.
- Tested five simulated phone calls on the real models, with a browser that opened the form.

**Faults that the test calls found, now fixed**
- The agent did not offer the code. A note now tells it to.
- The agent talked about question IDs when a tool refused a form.
- A caller who said "thanks, goodbye" over the goodbye stopped the hang-up for good.
- The form stopped if a page turned while the caller typed.
- System 2 wrote "Not stated" as an answer.

**Measured**
- The two-matter test call: 10 to 14 caller turns and about 4.1 to 4.5 minutes. The earlier call had 22 turns and took about 7.1 minutes. The times are estimates at 150 words a minute.
- The first word typically takes less than 0.6 seconds. One turn that also recorded an instruction took 3.2 seconds.
- The suite has 67 tests.

**Known limits**
- No real phone call was made. Twilio access is necessary for that.
- The code is spoken only. Text messages need a Twilio number and sender registration.
- If the caller does not open the form, the agent does not always read the phone number back.
- The calls in progress are in memory. A restart of the server stops them and their codes.

**Next**
- [ ] Make the first real call when Twilio gives access.

## 15th December 2026: New call page, hand-off view and added questions

**Done**
- Rebuilt the call page in the Day theme of the Two Moons design system. The transcript is on the left and the form is on the right.
- Gave the product the working name Oncetold. `FIRM_NAME` sets it.
- Replaced the page turning with a title that rolls to the correct form. Replaced the handwriting with Jost.
- Gave each form a title for the caller, for example "Your job". The first page greets the caller by name.
- Added four form styles: Thread, Headline, Redline and Ledger. Thread is the default. Removed a fifth style, Cards.
- Added a notice that the caller accepts before a typed call starts.
- Made the call controls a pill with a hang-up button.
- Put faint papers behind the form. They fan out while the page finds the correct form.
- Added the hand-off view. It opens from the **What next?** button after the call and shows the priority and team of each matter.
- Added questions on the Questions tab. Typed calls send the changes to the agent (`src/changes.js`).
- Replaced the fonts in `public/fonts/` with Jost and Poiret One. Both have open licences.
- Changed the headline to the first question of the agent: "What's happened?".
- Kept the Questions tab at one width for all areas of law.
- Tested a typed call on the real models with one added question. The agent asked it, and the inbox shows the answer.
- The suite has 56 tests.

**Decisions**
- See the decisions log in `docs/OVERVIEW.md`: the working name, the design system and how changes to questions travel.

**Known limits**
- Phone calls do not use changes from the Questions tab.

**Next**
- [ ] Choose the name and the form style for the video.

## 15th December 2026: System 2 fills in the forms live

**Done**
- Added the form filler (`src/form-filler.js`). Sonnet 5.5 listens to the call and fills in the forms.
- Added a first page that all teams share, with seven questions about the caller.
- Connected the call page to live typed calls. The simulator also prints the answers as they arrive.
- The voice model gets notes of what is answered, what is needed and which matters are not recorded.
- The local server now accepts connections from this computer only. Set `HOST` to change this.
- Tested on the real models with a simulated caller. The first word arrives in about 0.5 seconds. The right form appears in 2 to 4 seconds.
- The suite has 52 tests.

**Faults found in the test calls, and corrected**
- The agent ended a call and did not record the second matter. `end_call` now refuses once.
- The agent suggested an accident date that the caller did not give. The prompt now forbids this.
- The agent asked the same question again and again. It now continues and comes back to the question later.

**Decisions**
- See the decisions log in `docs/OVERVIEW.md`: the shared first page, structured answers, the `end_call` check and typed calls in development only.

**Known limits**
- If the caller hangs up before the agent records a matter, that matter is lost.
- The per-call knowledge graph does not exist yet.
- The Questions tab did not change the questions of the agent. A later entry corrects this.

**Next**
- [ ] Run all the scenarios in `docs/TEST-CALLS.md`.
- [ ] Save the forms when the caller hangs up early.
- [ ] Decide on voice calls from the browser. They need the Twilio account.

## 15th December 2026: Call page prototype

**Done**
- Built a prototype of the call page at `/`. It plays a sample call, finds the form for the topic and writes the answers on it.
- Added the Questions tab. It shows the questions for each area of law.
- Gave each question a short form label and a section in `src/questionnaires.js`.
- Added two fonts with open licences to `public/fonts/`: Caveat and Public Sans.

**Next**
- [x] Agree the structure of the Questions tab.
- [ ] Decide on calls from the browser. The plan excluded them.
- [x] Connect the page to live typed calls.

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
