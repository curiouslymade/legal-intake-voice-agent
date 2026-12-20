// What each team needs to know before it calls the client back. England and Wales.
// The prompt, the submit_instruction checks and the inbox all read from here.
//
// need: "required"    ask unless the caller already said it ("unknown" is an answer)
//       "optional"    never ask, but write it down if the caller says it
//       "conditional" ask only when `when` applies
// section, label: how the question appears to the team
// page: the title of the form that the caller sees
// urgent: a close date or a document that needs a response makes the matter urgent

const required = (id, section, label, ask, extra = {}) => ({ id, section, label, ask, need: "required", ...extra });
const optional = (id, section, label, ask, extra = {}) => ({ id, section, label, ask, need: "optional", ...extra });
const conditional = (id, section, label, when, ask, extra = {}) => ({ id, section, label, ask, need: "conditional", when, ...extra });
const urgent = { urgent: true };

// Words from these questionnaires that speech recognition can mishear. Conversation
// Relay passes them to Deepgram as hints. The firm name is added in twiml.js.
export const SPEECH_HINTS = [
  "ACAS",
  "employment tribunal",
  "settlement agreement",
  "whistleblowing",
  "restrictive covenants",
  "trade mark",
  "cease and desist",
  "heads of terms",
  "term sheet",
  "shareholders' agreement",
  "dilapidations",
  "break clause",
];

// Form sections, in the order they appear.
export const SECTIONS = ["Who", "What happened", "Dates and deadlines", "Paperwork", "What they want"];

// The first page, shared by every team. Asked once, whatever the problem is.
export const EVERY_CALL = {
  label: "About the caller",
  page: "Nice to meet you",
  team: "Shared with every team",
  questions: [
    required("YOU-01", "Who", "Full name", "Full name."),
    required("YOU-02", "Who", "Phone number", "Best phone number."),
    required("YOU-03", "Who", "Email address", "Email address."),
    required("YOU-04", "Who", "Calling for", "Are they calling for themselves or for a business? For a business, its name and their role."),
    required("YOU-05", "What happened", "In a few words", "In their own words, what has happened?"),
    required("YOU-06", "Who", "Others involved", "Names of any other people or organisations involved."),
    required("YOU-07", "Dates and deadlines", "Deadlines", "Any deadlines, hearing dates or letters that ask for a response.", urgent),
  ],
};

export const WORK_TYPES = {
  employment: {
    label: "Employment",
    page: "Your job",
    team: "Employment team",
    signals:
      "dismissal, redundancy, discrimination, harassment, grievance, disciplinary, whistleblowing, unpaid wages or holiday pay, settlement agreement, restrictive covenants, an employee leaving with clients or data, tribunal claim",
    questions: [
      required("EMP-01", "Who", "Employee or employer", "Are they the employee or worker, or the employer? A person who was sacked is the employee, so do not ask."),
      required("EMP-02", "Who", "Employer and size", "Who is the employer, and roughly how many staff?"),
      required("EMP-03", "Who", "Job title and start date", "Job title, and when the employment started."),
      required("EMP-04", "What happened", "How it ended", "Is the employment still going? If not, when and how did it end: dismissed, resigned, redundancy or contract ended?", urgent),
      required("EMP-05", "What happened", "Main issue", "Which best describes the issue: dismissal, discrimination or harassment, whistleblowing, redundancy, pay, a settlement agreement, restrictive covenants, or something else?"),
      required("EMP-06", "Dates and deadlines", "Date it happened", "Date of the main thing they are unhappy about.", urgent),
      required("EMP-07", "Dates and deadlines", "ACAS contacted", "Has anyone contacted ACAS about early conciliation? If so, when, and is there a certificate number?", urgent),
      optional("EMP-08", "What happened", "Grievance or appeal", "Has a grievance or appeal been raised, and what happened?"),
      conditional("EMP-09", "What happened", "Protected characteristic", "the issue is discrimination or harassment", "Which characteristic do they think it relates to? Accept that they would rather discuss it with a lawyer."),
      required("EMP-10", "Dates and deadlines", "Offer, and deadline to sign", "Has a settlement agreement or payment been offered? Is there a deadline to sign?", urgent),
      conditional("EMP-11", "Dates and deadlines", "Tribunal claim received", "the caller is the employer", "Has a tribunal claim form been received, and when was it sent?", urgent),
      optional("EMP-12", "Paperwork", "Documents they have", "What documents do they have: contract, handbook, letters, emails, payslips?"),
      optional("EMP-13", "Who", "Annual salary", "Approximate annual salary. Accept a decline."),
      required("EMP-14", "What they want", "Outcome they want", "What outcome are they hoping for?"),
    ],
  },
  intellectual_property: {
    label: "Intellectual property",
    page: "Your ideas and brand",
    team: "Intellectual Property team",
    signals:
      "brand, logo, trade mark, copycat, counterfeit, patent, invention, copyright, copied content or photos, product design, who owns software or code, confidential information taken, domain name, licence, cease and desist letter",
    questions: [
      required("IP-01", "What happened", "What is involved", "What is involved: a name, brand or logo; an invention; creative work, content or software; a product design; confidential information; a domain name; or not sure?"),
      required("IP-02", "Who", "Their position", "Are they the owner wanting to stop someone, accused of infringing, wanting to register or protect something, or doing a deal such as a licence, sale or purchase? If somebody copied them, they are the owner, so do not ask."),
      required("IP-03", "What happened", "In one sentence", "In one sentence, what is it? For a name or logo, the business that uses it is enough, so do not ask. For an invention, never ask how it works. Ask only whether it has been shown, published or sold yet."),
      required("IP-04", "Paperwork", "Registered, and where", "Is it registered? Where, and are there registration numbers?"),
      optional("IP-05", "Dates and deadlines", "First used or created", "When did they first use or create it?"),
      conditional("IP-06", "Who", "Other party", "it is a dispute", "Who is the other party, what are they doing, where, and when was it first noticed?"),
      required("IP-07", "Dates and deadlines", "Letters, and deadline to reply", "Has a letter been sent or received, such as a cease and desist? What date, and is there a response deadline? If the caller plans to send one themselves, say the team will want to look at it with them before anything goes out, and note it.", urgent),
      optional("IP-08", "What happened", "Impact so far", "Impact so far: lost sales, confused customers, roughly how much?"),
      optional("IP-09", "Paperwork", "Evidence they have", "Evidence they hold: screenshots, test purchases, dated designs, contracts."),
      conditional("IP-10", "Dates and deadlines", "Deal details and signing date", "it is a deal", "Who is the other side, what rights, which countries, and is there a target signing date?", urgent),
      required("IP-11", "What they want", "Outcome they want", "What outcome are they hoping for?"),
    ],
  },
  corporate: {
    label: "Corporate",
    page: "Your company",
    team: "Corporate team",
    signals:
      "company, shares, shareholders, buying or selling a business, investment, fundraising, term sheet, heads of terms, directors, board, joint venture, restructuring, articles, shareholders' agreement, setting up a company",
    questions: [
      required("CORP-01", "What happened", "Type of matter", "Which best describes it: setting up a company, buying or selling a business or shares, raising investment, a shareholders' agreement or dispute, director duties or a board issue, restructuring, a joint venture, or something else?"),
      required("CORP-02", "Who", "Company", "Company name, company number if they know it, and where it is incorporated."),
      required("CORP-03", "Who", "Their role", "Their role: director, shareholder, founder, investor, buyer or seller."),
      optional("CORP-04", "Who", "Shareholders and split", "Who the shareholders are, and roughly how the shares are split."),
      conditional("CORP-05", "What happened", "The deal", "it is a transaction", "Who is the other side, is it shares or assets, and is the value under one million pounds, one to ten million, or over ten million?"),
      conditional("CORP-06", "Dates and deadlines", "Terms signed, exclusivity", "it is a transaction", "Has a term sheet or heads of terms been signed? Is there an exclusivity period?", urgent),
      conditional("CORP-07", "Dates and deadlines", "Target signing date", "it is a transaction", "Is there a target signing or completion date?", urgent),
      optional("CORP-08", "Who", "Other advisers", "Any other advisers involved: accountants, corporate finance, other lawyers?"),
      optional("CORP-09", "What happened", "Regulated sector", "Does the business work in a regulated or sensitive area, such as financial services, defence, energy, data or AI?"),
      conditional("CORP-10", "What happened", "The disagreement", "it is a dispute", "Is there a shareholders' agreement, what is the disagreement, and is any meeting or deadline coming up?", urgent),
      optional("CORP-11", "Paperwork", "Confidentiality agreement", "Is there a confidentiality agreement with the other side?"),
      required("CORP-12", "What they want", "Outcome they want, and when", "What outcome are they hoping for, and by when?"),
    ],
  },
  real_estate: {
    label: "Real estate",
    page: "Your property",
    team: "Real Estate team",
    signals:
      "property, premises, office, shop, warehouse, land, lease, landlord, tenant, rent, buying or selling property, development, planning, break clause, dilapidations, a notice about a lease, mortgage",
    questions: [
      required("RE-01", "What happened", "Commercial or residential", "Is the property commercial or residential? A shop, bakery, office or other workplace is commercial, so do not ask."),
      required("RE-02", "What happened", "Type of matter", "Which is it: buying, selling, granting or taking a lease, renewing or ending a lease, a dispute over rent, repairs or dilapidations, development or planning, or refinancing?"),
      required("RE-03", "Who", "Their role", "Their role: buyer, seller, landlord, tenant, lender or developer."),
      required("RE-04", "What happened", "Property", "Property address, or at least the town and postcode, and what kind of property it is."),
      optional("RE-05", "Paperwork", "Freehold or leasehold", "Freehold or leasehold, if known."),
      optional("RE-06", "What happened", "Price, rent or value", "Price, rent or rough value."),
      required("RE-07", "Who", "Other party and solicitors", "Who is the other party, and do they have solicitors yet?"),
      required("RE-08", "Dates and deadlines", "Key dates", "Key dates: target exchange or completion, lease expiry, or break date.", urgent),
      required("RE-09", "Dates and deadlines", "Notices, and date on them", "Has any notice been served or received, such as a notice about renewing or ending the lease, a break notice or a rent review notice? What date is on it? Do not explain what the notice means.", urgent),
      conditional("RE-10", "Paperwork", "Heads of terms", "it is a transaction", "Have heads of terms been agreed?"),
      optional("RE-11", "Who", "Lender involved", "Is a lender involved?"),
      optional("RE-12", "What happened", "Planning or title issues", "Any known planning, environmental or title issues?"),
      required("RE-13", "What they want", "Outcome they want, and when", "What outcome are they hoping for, and by when?"),
    ],
  },
  other: {
    label: "Other matters",
    page: "Your situation",
    team: "Client Services",
    signals:
      "anything outside the four teams, such as personal injury, family, crime, immigration, wills, or a general commercial contract",
    questions: [
      required("OTH-01", "What happened", "Area of law", "Which area it falls into: personal injury, family, crime, immigration, wills and private client, general commercial contract, or something else. Decide this yourself. Do not ask the caller to classify it."),
      required("OTH-02", "What happened", "What happened", "In a couple of sentences, what has happened?"),
      required("OTH-03", "Dates and deadlines", "Key dates", "Are there any key dates?", urgent),
    ],
  },
};

export function questionsFor(workType) {
  return WORK_TYPES[workType]?.questions ?? [];
}

const tag = (question) =>
  (question.need === "conditional" ? `[only if ${question.when}]` : `[${question.need}]`) + (question.urgent ? " [urgent]" : "");

export function renderQuestionnaires() {
  const render = (title, questions) => [`## ${title}`, ...questions.map((q) => `${q.id} ${tag(q)} ${q.ask}`)].join("\n");
  return [
    render(`${EVERY_CALL.label} (shared by every matter)`, EVERY_CALL.questions),
    ...Object.entries(WORK_TYPES).map(([key, { label, team, questions }]) => render(`${label} (work_type "${key}", ${team})`, questions)),
  ].join("\n\n");
}

export function renderSignals() {
  return Object.values(WORK_TYPES)
    .map(({ label, signals }) => `- ${label}: ${signals}.`)
    .join("\n");
}
