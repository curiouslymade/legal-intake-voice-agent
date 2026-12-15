import { questionsFor, WORK_TYPES } from "./questionnaires.js";

const URGENT_WINDOW_DAYS = 92;
const DAY_MS = 24 * 60 * 60 * 1000;
const PARTIAL_DATE = /^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/;

const text = (description) => ({ type: "string", description });

const submitInstructionDefinition = {
  name: "submit_instruction",
  description:
    "Records one legal matter and sends it to the right team. Call it once for each matter, only after the caller has confirmed your summary of that matter. Calling it again for the same work_type on this call replaces the earlier record.",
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

// The model fills the form, and this checks it. Every problem goes back to the
// model in one message, so that it can ask the caller or correct the form.
export function checkInstruction(input, now = new Date()) {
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
  const given = new Map(answers.map((a) => [a.id.trim().toUpperCase(), a.answer.trim()]));
  const questions = questionsFor(input.work_type);
  const known = new Set(questions.map((q) => q.id));
  const foreign = [...given.keys()].filter((id) => !known.has(id));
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
    answers: questions.filter((q) => given.has(q.id)).map((q) => ({ id: q.id, answer: given.get(q.id) })),
    keyDates: keyDates.map(({ event, date }) => ({ event: event.trim(), date })),
    urgent,
    urgencyReason: urgent ? reason : "",
    adviceRequested: clean(input.advice_requested),
  };
}

// The tools for one call. `onSubmitted` runs after each instruction is saved.
export function createIntakeTools({ store, onSubmitted = () => {} }) {
  return [
    {
      definition: submitInstructionDefinition,
      async run(input, { callSid, from }) {
        const data = checkInstruction(input);
        const instruction = store.saveInstruction({ callSid, callerNumber: from, workType: input.work_type, data });
        onSubmitted(instruction);
        return { recorded: true, team: instruction.team, urgent: instruction.urgent };
      },
    },
    {
      definition: endCallDefinition,
      async run(_input, { endCall }) {
        endCall();
        return { ending: true };
      },
    },
  ];
}
