import { NO_CHANGES, questionsOn } from "./changes.js";
import { findReference, newReference } from "./reference.js";
import { FormFiller, renderTranscript } from "./form-filler.js";
import { createIntakeTools, draftInstruction, saveInstruction } from "./tools.js";
import { CallSession } from "./voice-agent.js";

// How long to wait, after a hang-up, for the form filler to hear the last words.
const LAST_WORDS_MS = 8000;

// One call, however it reaches us: the voice model that talks, the form filler
// that listens, and the tools. `onForm` gets everything that happens to the
// forms, for a page or a terminal to show. `formCode` opens the form on a
// screen. `formOnScreen` means that the caller sees it from the start.
//
// `callerKey` stands for the caller's number, and `earlier` is their last call.
// If they confirm that it was them, this call carries on from there. Then
// `onResumed(callSid)` says whether a screen already has the forms.
//
// A caller can also carry on from any number with the three-word reference of
// the earlier call, which the agent tells them at the end.
//
// `silenceMs` and `maxCallMs` are the limits of a phone call (see CallSession).
// `keypad` means that the caller can type digits on their phone.
export function createCall({ callSid, from, send, anthropic, config, store, log, endDelay, silenceMs, maxCallMs, keypad = false, changes = NO_CHANGES, formCode, formOnScreen, callbacks, callerKey = "", earlier = null, onResumed = () => ({}), onForm = () => {}, onSubmitted = () => {} }) {
  let recordId = callSid; // the first call, if the caller rang back: one record for each matter
  let reference = newReference(); // the reference of that first call
  // A withheld number is remembered too, so that the reference can find the call.
  // The key matches no number, so nobody else's call can find it.
  const memoryKey = callerKey || `withheld:${callSid}`;
  let resumed = false;
  let held = earlier ? [] : null; // until we know who is calling, nothing goes on the form that they can see
  let turns = 0;
  const show = (event) => {
    remember();
    if (held) held.push(event);
    else onForm(event);
  };
  const release = () => {
    const events = held ?? [];
    held = null;
    filler.checkCaller = false;
    events.forEach(onForm);
    if (events.length) remember();
  };
  const filler = new FormFiller({ callSid, from, anthropic, config, log, changes, formCode, earlier, emit: show });
  const accepted = new Map(); // work type -> the instruction that the voice model sent
  const drafts = new Set(); // work types saved from the form alone
  let declined = false;
  let closing = null;

  const saving = { store, changes, known: (workType) => filler.answersFor(workType), typed: filler.typed, accepted, recordId: () => recordId, reference: () => reference, callSid, from };
  const session = new CallSession({
    callSid,
    from,
    send,
    anthropic,
    config,
    log,
    endDelay,
    silenceMs,
    maxCallMs,
    keypad,
    listener: filler,
    changes,
    formCode,
    formOnScreen,
    earlier,
    tools: createIntakeTools({
      ...saving,
      resume,
      summaryMissing,
      unrecorded: () => filler.unrecorded(),
      languages: config.languages ?? [],
      switchLanguage: (code) => {
        // Conversation Relay has a <Language> for each code (see twiml.js), so the code is enough.
        send({ type: "language", ttsLanguage: code, transcriptionLanguage: code });
        session.language = code;
        filler.languageChanged(code);
        log.info({ callSid, language: code }, "caller changed the language");
      },
      onDeclined: () => (declined = true),
      onSubmitted: (instruction) => {
        filler.markRecorded(instruction.workType);
        show({ type: "sent", workType: instruction.workType, urgent: instruction.urgent, ...(instruction.fastTrack && { fastTrack: true }) });
        onSubmitted(instruction);
      },
    }),
  });

  // Keep what a caller needs to carry on, in case the line drops. One write for
  // each batch of changes.
  let writing = null;
  function remember() {
    if (!callbacks) return;
    writing ??= setImmediate(write);
  }
  function write() {
    clearImmediate(writing);
    writing = null;
    if (!callbacks || held) return;
    // Nothing to carry on with yet. Do not hide an earlier call behind a bare "hello".
    if (!filler.matters.length && (!filler.answers.size || (earlier && !resumed))) return;
    const { recorded, ...forms } = filler.snapshot();
    const confirmed = recorded.filter((workType) => !drafts.has(workType));
    try {
      store.rememberCall({
        caller: memoryKey,
        callSid,
        state: { ...forms, recorded: confirmed, finished: confirmed.length > 0 && confirmed.length === filler.matters.length, recordId, reference, accepted: [...accepted], drafts: [...drafts] },
      });
    } catch (err) {
      log.error({ callSid, err }, "could not remember the call");
    }
  }

  // Nothing goes to a team before the caller has heard a summary. Ask for it once
  // and no more than once, because a caller may not want to wait for it.
  let askedInTurn = 0;
  function summaryMissing() {
    if (filler.transcript.some(({ who, text }) => who === "agent" && /\b(that|this) (right|correct)\b/i.test(text))) return false;
    askedInTurn ||= turns;
    return askedInTurn === turns;
  }

  // The caller confirmed that the earlier call was theirs, or gave its reference.
  async function resume(said = "") {
    if (resumed || !callbacks) return null;
    let found = earlier && { callerKey, callSid: earlier.callSid };
    if (said) {
      const words = findReference(said);
      found = words ? callbacks.findByReference(words) : null;
      if (found?.callSid === callSid) found = null;
    }
    if (!found) return null;
    const state = await callbacks.take(found.callerKey, found.callSid);
    if (!state) return null;
    resumed = true;
    recordId = state.recordId;
    reference = state.reference || reference;
    for (const [workType, input] of state.accepted) accepted.set(workType, input);
    const { onScreen = false, watched = false } = onResumed(found.callSid);
    held = null; // the earlier forms come first
    filler.restore(state, { onScreen });
    if (watched) filler.formOpened();
    // The team has these as "not confirmed". The call is open again, so they are too.
    if (onScreen) for (const workType of state.drafts) onForm({ type: "reopen", workType });
    if (!onScreen) for (const workType of state.recorded) onForm({ type: "sent", workType });
    write();

    const forms = ["every", ...filler.matters].flatMap((form) => questionsOn(form, changes));
    return {
      earlier_call: renderTranscript(state.transcript),
      on_the_forms: forms.filter((q) => filler.answers.has(q.id)).map((q) => `${q.label}: ${filler.answers.get(q.id)}`),
      with_the_teams: state.recorded,
      next: state.finished ? "Ask what they would like to add or change." : "Carry on from the point where that call stopped.",
    };
  }

  filler.start();

  function saveDraft(workType) {
    const draft = draftInstruction({ workType, answers: filler.answers, from, changes });
    const data = draft && { ...draft, referenceWords: reference };
    return data && store.saveInstruction({ callSid: recordId, callerNumber: from, workType, data });
  }

  // The caller hung up before the agent recorded everything. Pass on what they
  // said, marked as not confirmed, unless they asked us not to.
  async function saveRest() {
    let timer;
    await Promise.race([filler.settled(), new Promise((resolve) => (timer = setTimeout(resolve, LAST_WORDS_MS)))]);
    clearTimeout(timer);
    filler.close();
    release();
    if (declined) {
      clearImmediate(writing);
      return store.forgetCall(memoryKey, callSid);
    }
    for (const workType of filler.unrecorded()) {
      const instruction = saveDraft(workType);
      if (!instruction) continue;
      drafts.add(workType);
      filler.markRecorded(workType);
      show({ type: "sent", workType, urgent: instruction.urgent, early: true });
      onSubmitted(instruction);
    }
    write();
  }

  const call = {
    callSid,
    filler,
    get reference() {
      return reference;
    },
    handlePrompt(text) {
      // Two turns are enough to say who is calling.
      turns += 1;
      if (turns > 2) release();
      return session.handlePrompt(text);
    },
    handleInterrupt: (heard) => session.handleInterrupt(heard),
    waitForCaller: (spoken) => session.waitForCaller(spoken),
    callerActive: () => session.callerActive(),
    formOpened: () => filler.formOpened(),

    // The caller typed an answer on the form. It also corrects what a team already has.
    edit(id, text) {
      if (!filler.type(id, text)) return;
      const form = filler.formOf.get(id);
      const concerns = (workType) => form === "every" || form === workType;
      try {
        for (const [workType, input] of accepted) if (concerns(workType)) saveInstruction(input, saving);
        for (const workType of drafts) if (concerns(workType)) saveDraft(workType);
      } catch (err) {
        log.error({ callSid, err }, "could not correct a recorded instruction");
      }
    },

    // Resolves when everything the caller said is saved.
    close() {
      session.close();
      closing ??= saveRest()
        .catch((err) => log.error({ callSid, err }, "could not save the rest of the call"))
        .finally(() => callbacks?.open.delete(callSid));
      return closing;
    },
  };
  callbacks?.open.set(callSid, call);
  return call;
}
