import { NO_CHANGES, questionsOn } from "./changes.js";
import { EVERY_CALL, WORK_TYPES } from "./questionnaires.js";

const URGENT_WINDOW_DAYS = 92;
const DAY_MS = 24 * 60 * 60 * 1000;
const PARTIAL_DATE = /^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/;

const text = (description) => ({ type: "string", description });

const submitInstructionDefinition = {
  name: "submit_instruction",
  description:
    "Records one legal matter and sends it to the right team. Call it once for each matter, only after the caller has confirmed your summary. Calling it again for the same work_type on this call replaces the earlier record.",
  input_schema: {
    type: "object",
    additionalProperties: false,
    properties: {
      work_type: { type: "string", enum: Object.keys(WORK_TYPES) },
      caller_name: text("Full name of the caller, or \"declined\"."),
      caller_phone: text("Best phone number, digits only with a leading + if given, or \"declined\"."),
      caller_email: text("Email address as confirmed, or \"unknown\" or \"declined\"."),
      client_type: { type: "string", enum: ["individual", "business"] },
      organisation: text("Business name and the caller's role, if they are calling for a business."),
      other_parties: {
        type: "array",
        items: { type: "string" },
        description: "Name of every other person and organisation in this matter, one per item. Used for the conflict check. Empty if none.",
      },
      matter_summary: text("Two to four factual sentences, as confirmed by the caller. No legal opinion."),
      answers: {
        type: "array",
        description:
          "One item for each questionnaire question that has an answer. Every [required] question for this work_type must be here, with \"unknown\" or \"declined\" if there is no answer. Include answers the caller gave in their story.",
        items: {
          type: "object",
          additionalProperties: false,
          properties: { id: text("Question ID, for example EMP-03."), answer: text("The answer in a few words.") },
          required: ["id", "answer"],
        },
      },
      key_dates: {
        type: "array",
        description: "Every date mentioned for this matter. Empty if none.",
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            event: text("What happened or will happen, for example Dismissal."),
            date: text("YYYY-MM-DD, or YYYY-MM or YYYY if that is all the caller knows."),
          },
          required: ["event", "date"],
        },
      },
      urgency: { type: "string", enum: ["urgent", "standard"] },
      urgency_reason: text("Short reason if urgent, with the date."),
      advice_requested: text("Any question the caller asked about advice, chances, time limits or fees, so that the team can answer it."),
    },
    required: [
      "work_type",
      "caller_name",
      "caller_phone",
      "caller_email",
      "client_type",
      "other_parties",
      "matter_summary",
      "answers",
      "key_dates",
      "urgency",
    ],
  },
};

const endCallDefinition = {
  name: "end_call",
  description: "Hangs up. Call it in the same reply as your goodbye, only when the caller has nothing more to add or does not want to continue.",
  input_schema: { type: "object", properties: {}, additionalProperties: false },
};

const resumeCallDefinition = {
  name: "resume_call",
  description: "Gets the earlier call from the same number, so that you can carry on from there. Call it only when this number rang before and the caller has confirmed that it was them.",
  input_schema: { type: "object", properties: {}, additionalProperties: false },
};

const NOT_ASKED = /^(unknown|declined|none|n\/a|not (applicable|asked|known|discussed|mentioned|stated))\.?$/i;

const isText = (value) => typeof value === "string" && value.trim() !== "";
const clean = (value) => (typeof value === "string" ? value.trim() : "");

// The first date within the window from now on, if any. A month or a year on
// its own is too vague to judge here, so the model's own view stands.
function closeFutureDate(keyDates, now) {
  const today = Date.parse(now.toISOString().slice(0, 10));
  return keyDates.find(({ date }) => {
    const days = date.length === 10 ? (Date.parse(date) - today) / DAY_MS : NaN;
    return days >= 0 && days <= URGENT_WINDOW_DAYS;
  });
}

// Questions added to the shared first page go with every matter.
function questionsToPassOn(workType, changes) {
  const added = new Set(changes.added.map((q) => q.id));
  return [...questionsOn(workType, changes), ...questionsOn("every", changes).filter((q) => added.has(q.id))];
}

function answersToPassOn(questions, given, changes) {
  const added = new Set(changes.added.map((q) => q.id));
  return questions.filter((q) => given.has(q.id)).map((q) => ({
    id: q.id,
    answer: given.get(q.id),
    ...(added.has(q.id) && { label: q.label }), // the inbox knows the wording of every other question
  }));
}

// The model fills the form, and this checks it. Every problem goes back to the
// model in one message, so that it can ask the caller or correct the form.
//
// `known` holds answers that the form filler heard. They fill gaps in the form.
// `typed` holds what the caller typed on the form: ID -> answer. It always wins.
export function checkInstruction(input, now = new Date(), known = [], changes = NO_CHANGES, typed = new Map()) {
  if (typed.size && input) {
    const { caller_name, caller_phone, caller_email } = input;
    input = { ...input, caller_name: typed.get("YOU-01") ?? caller_name, caller_phone: typed.get("YOU-02") ?? caller_phone, caller_email: typed.get("YOU-03") ?? caller_email };
  }
  const type = Object.hasOwn(WORK_TYPES, input?.work_type ?? "") ? WORK_TYPES[input.work_type] : null;
  if (!type) throw new Error(`work_type must be one of: ${Object.keys(WORK_TYPES).join(", ")}.`);

  const problems = [];
  for (const field of ["caller_name", "caller_phone", "caller_email", "matter_summary"]) {
    if (!isText(input[field])) problems.push(`${field} is missing. Ask for it, or use "declined".`);
  }
  if (!["individual", "business"].includes(input.client_type)) problems.push('client_type must be "individual" or "business".');
  if (!["urgent", "standard"].includes(input.urgency)) problems.push('urgency must be "urgent" or "standard".');

  const otherParties = Array.isArray(input.other_parties) ? input.other_parties.map(clean).filter(Boolean) : null;
  if (!otherParties) problems.push("other_parties must be a list of names.");

  const answers = Array.isArray(input.answers) ? input.answers.filter((a) => isText(a?.id) && isText(a?.answer)) : [];
  // For a question that nobody had to ask, "unknown" only means that nobody asked.
  const optional = new Set(questionsToPassOn(input.work_type, changes).filter((q) => q.need !== "required").map((q) => q.id));
  const given = new Map(answers.filter((a) => !(optional.has(a.id.trim().toUpperCase()) && NOT_ASKED.test(a.answer.trim()))).map((a) => [a.id.trim().toUpperCase(), a.answer.trim()]));
  for (const { id, answer } of known) {
    if (!given.has(id) || /^unknown$/i.test(given.get(id))) given.set(id, answer);
  }
  const questions = questionsToPassOn(input.work_type, changes);
  for (const { id } of questions) if (typed.has(id)) given.set(id, typed.get(id));
  const ids = new Set([...questionsOn(input.work_type), ...questions].map((q) => q.id));
  // The shared page has its own fields above, so its IDs are only a repeat here.
  const shared = new Set(EVERY_CALL.questions.map((q) => q.id));
  const foreign = [...given.keys()].filter((id) => !ids.has(id) && !shared.has(id));
  if (foreign.length) problems.push(`These IDs do not belong to ${input.work_type}: ${foreign.join(", ")}.`);
  const missing = questions.filter((q) => q.need === "required" && !given.has(q.id)).map((q) => q.id);
  if (missing.length) {
    problems.push(`Required answers are missing: ${missing.join(", ")}. Use what the caller already said, or ask. Use "unknown" if they do not know.`);
  }

  const keyDates = Array.isArray(input.key_dates) ? input.key_dates : [];
  const badDates = keyDates.filter((d) => !isText(d?.event) || !isText(d?.date) || !PARTIAL_DATE.test(d.date));
  if (badDates.length) problems.push("Each key_dates item needs an event and a date as YYYY-MM-DD, YYYY-MM or YYYY.");

  if (problems.length) throw new Error(problems.join(" "));

  // The model can mark a matter urgent. It cannot miss a close future date.
  const close = closeFutureDate(keyDates, now);
  const urgent = input.urgency === "urgent" || Boolean(close);
  const reason = clean(input.urgency_reason) || (close ? `${close.event}: ${close.date}` : "");

  return {
    team: type.team,
    callerName: clean(input.caller_name),
    callerPhone: clean(input.caller_phone),
    callerEmail: clean(input.caller_email),
    clientType: input.client_type,
    organisation: clean(input.organisation),
    otherParties,
    summary: clean(input.matter_summary),
    answers: answersToPassOn(questions, given, changes),
    keyDates: keyDates.map(({ event, date }) => ({ event: event.trim(), date })),
    urgent,
    urgencyReason: urgent ? reason : "",
    adviceRequested: clean(input.advice_requested).replace(/^(none|nothing|no|n\/a)\.?$/i, ""),
  };
}

// Checks an instruction from the voice model and saves it. Saving the same
// matter again on one call replaces the earlier record. `recordId` gives the
// call that the records belong to, if the caller rang back to carry on.
export function saveInstruction(input, { store, changes, known = () => [], typed, accepted, recordId, callSid, from }) {
  const data = checkInstruction(input, new Date(), known(input?.work_type), changes, typed);
  accepted?.set(input.work_type, input);
  return store.saveInstruction({ callSid: recordId?.() ?? callSid, callerNumber: from, workType: input.work_type, data });
}

const WRITTEN_DATE = /\b\d{1,2} [A-Z][a-z]+ \d{4}\b/;

// For a caller who hung up before the agent recorded a matter: an instruction
// from the form alone. The team sees that nobody confirmed it.
export function draftInstruction({ workType, answers, from = "", changes = NO_CHANGES, now = new Date() }) {
  const questions = questionsToPassOn(workType, changes);
  if (!questions.some((q) => answers.has(q.id))) return null;
  const shared = (id) => answers.get(id) ?? "";
  const business = shared("YOU-04") && !/^(themselves|yourself|not known)/i.test(shared("YOU-04"));

  // A date near today on a question that has a time limit, past or future.
  const close = [...questions, ...EVERY_CALL.questions]
    .filter((q) => q.urgent)
    .map((q) => ({ label: q.label, date: WRITTEN_DATE.exec(answers.get(q.id) ?? "")?.[0] }))
    .find(({ date }) => date && Math.abs(Date.parse(`${date} UTC`) - now) <= URGENT_WINDOW_DAYS * DAY_MS);

  return {
    team: WORK_TYPES[workType].team,
    callerName: shared("YOU-01") || "Name not given",
    callerPhone: shared("YOU-02") || from,
    callerEmail: shared("YOU-03"),
    clientType: business ? "business" : "individual",
    organisation: business ? shared("YOU-04") : "",
    otherParties: shared("YOU-06") ? [shared("YOU-06")] : [],
    summary: shared("YOU-05") || "The caller hung up before they gave a summary.",
    answers: answersToPassOn(questions, answers, changes),
    keyDates: [],
    urgent: Boolean(close),
    urgencyReason: close ? `${close.label}: ${close.date}` : "",
    adviceRequested: "",
    unconfirmed: true,
  };
}

// The tools for one call. `onSubmitted` runs after each instruction is saved.
export function createIntakeTools({ unrecorded = () => [], onSubmitted = () => {}, onDeclined = () => {}, resume = async () => null, summaryMissing = () => false, ...saving }) {
  let reminded = false;
  return [
    {
      definition: submitInstructionDefinition,
      async run(input, context) {
        if (summaryMissing()) {
          throw new Error('The caller has not confirmed a summary. Give one summary of all the matters now, and end with: "Have I got that right, and is there anything to add?" Record them after the caller answers.');
        }
        const instruction = saveInstruction(input, { ...saving, ...context });
        onSubmitted(instruction);
        return { recorded: true, team: instruction.team, urgent: instruction.urgent };
      },
    },
    {
      definition: endCallDefinition,
      async run(_input, { endCall }) {
        // A matter that nobody recorded never reaches a team. Stop the goodbye
        // once, and no more than once, because the caller may not want it passed on.
        const left = unrecorded();
        if (left.length && !reminded) {
          reminded = true;
          throw new Error(
            `The call is still open. These matters are not recorded: ${left.join(", ")}. Call submit_instruction for each one now, with what the caller has said and "unknown" for the rest. Then say goodbye and call end_call. If the caller does not want a matter passed on, call end_call again.`,
          );
        }
        if (left.length) onDeclined();
        endCall();
        return { ending: true };
      },
    },
    {
      definition: resumeCallDefinition,
      async run() {
        const earlier = await resume();
        if (!earlier) throw new Error("There is no earlier call to carry on with. Say nothing about it, and ask what has happened.");
        return earlier;
      },
    },
  ];
}
