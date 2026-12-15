// What each team needs to know before it calls the client back. England and Wales.
// The prompt, the submit_instruction checks and the inbox all read from here.
//
// need: "required"    ask unless the caller already said it ("unknown" is an answer)
//       "optional"    ask only if it flows naturally
//       "conditional" ask only when `when` applies
// urgent: a close date or a document that needs a response makes the matter urgent

const required = (id, ask, extra = {}) => ({ id, ask, need: "required", ...extra });
const optional = (id, ask, extra = {}) => ({ id, ask, need: "optional", ...extra });
const conditional = (id, when, ask, extra = {}) => ({ id, ask, need: "conditional", when, ...extra });
const urgent = { urgent: true };

export const WORK_TYPES = {
  employment: {
    label: "Employment",
    team: "Employment team",
    signals:
      "dismissal, redundancy, discrimination, harassment, grievance, disciplinary, whistleblowing, unpaid wages or holiday pay, settlement agreement, restrictive covenants, an employee leaving with clients or data, tribunal claim",
    questions: [
      required("EMP-01", "Are they the employee or worker, or the employer?"),
      required("EMP-02", "Who is the employer, and roughly how many staff?"),
      required("EMP-03", "Job title, and when the employment started."),
      required("EMP-04", "Is the employment still going? If not, when and how did it end: dismissed, resigned, redundancy or contract ended?", urgent),
      required("EMP-05", "Which best describes the issue: dismissal, discrimination or harassment, whistleblowing, redundancy, pay, a settlement agreement, restrictive covenants, or something else?"),
      required("EMP-06", "Date of the main thing they are unhappy about.", urgent),
      required("EMP-07", "Has anyone contacted ACAS about early conciliation? If so, when, and is there a certificate number?", urgent),
      optional("EMP-08", "Has a grievance or appeal been raised, and what happened?"),
      conditional("EMP-09", "the issue is discrimination or harassment", "Which characteristic do they think it relates to? Accept that they would rather discuss it with a lawyer."),
      required("EMP-10", "Has a settlement agreement or payment been offered? Is there a deadline to sign?", urgent),
      conditional("EMP-11", "the caller is the employer", "Has a tribunal claim form been received, and when was it sent?", urgent),
      optional("EMP-12", "What documents do they have: contract, handbook, letters, emails, payslips?"),
      optional("EMP-13", "Approximate annual salary. Accept a decline."),
      required("EMP-14", "What outcome are they hoping for?"),
    ],
  },
  intellectual_property: {
    label: "Intellectual property",
    team: "Intellectual Property team",
    signals:
      "brand, logo, trade mark, copycat, counterfeit, patent, invention, copyright, copied content or photos, product design, who owns software or code, confidential information taken, domain name, licence, cease and desist letter",
    questions: [
      required("IP-01", "What is involved: a name, brand or logo; an invention; creative work, content or software; a product design; confidential information; a domain name; or not sure?"),
      required("IP-02", "Are they the owner wanting to stop someone, accused of infringing, wanting to register or protect something, or doing a deal such as a licence, sale or purchase?"),
      required("IP-03", "In one sentence, what is it? For an invention, never ask how it works. Ask only whether it has been shown, published or sold yet."),
      required("IP-04", "Is it registered? Where, and are there registration numbers?"),
      optional("IP-05", "When did they first use or create it?"),
      conditional("IP-06", "it is a dispute", "Who is the other party, what are they doing, where, and when was it first noticed?"),
      required("IP-07", "Has a letter been sent or received, such as a cease and desist? What date, and is there a response deadline? If the caller plans to send one themselves, say the team will want to look at it with them before anything goes out, and note it.", urgent),
      optional("IP-08", "Impact so far: lost sales, confused customers, roughly how much?"),
      optional("IP-09", "Evidence they hold: screenshots, test purchases, dated designs, contracts."),
      conditional("IP-10", "it is a deal", "Who is the other side, what rights, which countries, and is there a target signing date?", urgent),
      required("IP-11", "What outcome are they hoping for?"),
    ],
  },
  corporate: {
    label: "Corporate",
    team: "Corporate team",
    signals:
      "company, shares, shareholders, buying or selling a business, investment, fundraising, term sheet, heads of terms, directors, board, joint venture, restructuring, articles, shareholders' agreement, setting up a company",
    questions: [
      required("CORP-01", "Which best describes it: setting up a company, buying or selling a business or shares, raising investment, a shareholders' agreement or dispute, director duties or a board issue, restructuring, a joint venture, or something else?"),
      required("CORP-02", "Company name, company number if they know it, and where it is incorporated."),
      required("CORP-03", "Their role: director, shareholder, founder, investor, buyer or seller."),
      optional("CORP-04", "Who the shareholders are, and roughly how the shares are split."),
      conditional("CORP-05", "it is a transaction", "Who is the other side, is it shares or assets, and is the value under one million pounds, one to ten million, or over ten million?"),
      conditional("CORP-06", "it is a transaction", "Has a term sheet or heads of terms been signed? Is there an exclusivity period?", urgent),
      conditional("CORP-07", "it is a transaction", "Is there a target signing or completion date?", urgent),
      optional("CORP-08", "Any other advisers involved: accountants, corporate finance, other lawyers?"),
      optional("CORP-09", "Does the business work in a regulated or sensitive area, such as financial services, defence, energy, data or AI?"),
      conditional("CORP-10", "it is a dispute", "Is there a shareholders' agreement, what is the disagreement, and is any meeting or deadline coming up?", urgent),
      optional("CORP-11", "Is there a confidentiality agreement with the other side?"),
      required("CORP-12", "What outcome are they hoping for, and by when?"),
    ],
  },
  real_estate: {
    label: "Real estate",
    team: "Real Estate team",
    signals:
      "property, premises, office, shop, warehouse, land, lease, landlord, tenant, rent, buying or selling property, development, planning, break clause, dilapidations, a notice about a lease, mortgage",
    questions: [
      required("RE-01", "Is the property commercial or residential?"),
      required("RE-02", "Which is it: buying, selling, granting or taking a lease, renewing or ending a lease, a dispute over rent, repairs or dilapidations, development or planning, or refinancing?"),
      required("RE-03", "Their role: buyer, seller, landlord, tenant, lender or developer."),
      required("RE-04", "Property address, or at least the town and postcode, and what kind of property it is."),
      optional("RE-05", "Freehold or leasehold, if known."),
      optional("RE-06", "Price, rent or rough value."),
      required("RE-07", "Who is the other party, and do they have solicitors yet?"),
      required("RE-08", "Key dates: target exchange or completion, lease expiry, or break date.", urgent),
      required("RE-09", "Has any notice been served or received, such as a notice about renewing or ending the lease, a break notice or a rent review notice? What date is on it? Do not explain what the notice means.", urgent),
      conditional("RE-10", "it is a transaction", "Have heads of terms been agreed?"),
      optional("RE-11", "Is a lender involved?"),
      optional("RE-12", "Any known planning, environmental or title issues?"),
      required("RE-13", "What outcome are they hoping for, and by when?"),
    ],
  },
  other: {
    label: "Other",
    team: "Client Services",
    signals:
      "anything outside the four teams, such as personal injury, family, crime, immigration, wills, or a general commercial contract",
    questions: [
      required("OTH-01", "Which area it falls into: personal injury, family, crime, immigration, wills and private client, general commercial contract, or something else. Decide this yourself. Do not ask the caller to classify it."),
      required("OTH-02", "In a couple of sentences, what has happened?"),
      required("OTH-03", "Are there any key dates?", urgent),
    ],
  },
};

export function questionsFor(workType) {
  return WORK_TYPES[workType]?.questions ?? [];
}

const tag = (question) =>
  (question.need === "conditional" ? `[only if ${question.when}]` : `[${question.need}]`) + (question.urgent ? " [urgent]" : "");

export function renderQuestionnaires() {
  return Object.entries(WORK_TYPES)
    .map(([key, { label, team, questions }]) =>
      [`## ${label} (work_type "${key}", ${team})`, ...questions.map((q) => `${q.id} ${tag(q)} ${q.ask}`)].join("\n"),
    )
    .join("\n\n");
}

export function renderSignals() {
  return Object.values(WORK_TYPES)
    .map(({ label, signals }) => `- ${label}: ${signals}.`)
    .join("\n");
}
