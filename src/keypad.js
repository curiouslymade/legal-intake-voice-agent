// Keys that the caller presses on their phone. Conversation Relay sends one
// message for each key. The digits go to the agent as one entry when the caller
// presses hash, or when they stop for a moment. Star clears the entry.
const PAUSE_MS = 3000;
const MAX_DIGITS = 20;

export class Keypad {
  constructor({ onEntry, pauseMs = PAUSE_MS }) {
    this.onEntry = onEntry;
    this.pauseMs = pauseMs;
    this.digits = "";
    this.timer = null;
  }

  press(key) {
    clearTimeout(this.timer);
    if (key === "#") return this.finish();
    if (key === "*") {
      this.digits = "";
      return;
    }
    if (!/^\d$/.test(key ?? "")) return;
    if (this.digits.length < MAX_DIGITS) this.digits += key;
    this.timer = setTimeout(() => this.finish(), this.pauseMs);
  }

  finish() {
    clearTimeout(this.timer);
    const digits = this.digits;
    this.digits = "";
    if (digits) this.onEntry(digits);
  }

  close() {
    clearTimeout(this.timer);
    this.digits = "";
  }
}

// What the agent and the form filler get for an entry.
export const keypadEntry = (digits) => `[Keypad: ${digits}]`;
