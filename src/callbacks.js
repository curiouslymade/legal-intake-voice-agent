// The numbers that Twilio gives when a caller withholds theirs: ANONYMOUS,
// RESTRICTED, BLOCKED, UNKNOWN and UNAVAILABLE on a phone keypad. Many callers
// share them, so they identify nobody.
const WITHHELD = new Set(["+266696687", "+7378742833", "+2562533", "+8656696", "+86282452253"]);

export const callerKey = (number) => (/^\+\d{8,15}$/.test(number ?? "") && !WITHHELD.has(number) ? number : "");

// "Ms Chloe Evans" -> "Chloe". Empty if the form has no usable name.
export function firstNameOf(fullName = "") {
  const [first] = fullName.replace(/^(mr|mrs|ms|miss|mx|dr|prof)\.?\s+/i, "").split(/[\s,]+/);
  return /^\p{L}[\p{L}'’-]{1,20}$/u.test(first) && !/^(not|would|unknown|declined)$/i.test(first) ? first : "";
}

// Recent calls, by the caller's number, so that somebody who rings back can
// carry on. A number can belong to several people, so nothing about the
// earlier call is used until the caller has said who they are.
export class Callbacks {
  constructor({ store }) {
    this.store = store;
    this.open = new Map(); // call SID -> a call in progress, or one that still saves its last words
  }

  // The latest call from this number, if any: just enough to greet them.
  // With `callSid`, only if that call is the one.
  find(key, callSid) {
    const row = key ? this.store.findCall(key) : null;
    if (!row || (callSid !== undefined && row.callSid !== callSid)) return null;
    return { callSid: row.callSid, firstName: firstNameOf(new Map(row.state.answers).get("YOU-01")), finished: row.state.finished };
  }

  // The latest call with this three-word reference, from any number.
  findByReference(reference) {
    const row = reference ? this.store.findCallByReference(reference) : null;
    return row ? { callerKey: row.caller, callSid: row.callSid } : null;
  }

  // Hands the earlier call over to the new one. The line may have dropped only
  // seconds ago, or Twilio may not know it yet, so let that call finish first.
  async take(key, callSid) {
    await this.open.get(callSid)?.close();
    const row = this.store.findCall(key, callSid);
    this.store.forgetCall(key, callSid);
    return row?.state ?? null;
  }
}
