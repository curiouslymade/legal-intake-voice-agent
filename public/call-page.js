import { $, calm, changes, el, forms, areas, needOf, pause, questionsOn, sections } from "./shared.js";

const pile = $("#pile");
const tabs = $("#form-tabs");
const transcript = $("#transcript");
const EASE = "cubic-bezier(.2, .7, .2, 1)";

// Let fields glide to their new places when something changes between them.
function settle(sheet, change) {
  const fields = calm.matches || sheet.hidden ? [] : [...sheet.querySelectorAll(".field")];
  const before = fields.map((field) => field.getBoundingClientRect());
  change();
  fields.forEach((field, i) => {
    const now = field.getBoundingClientRect();
    const [x, y] = [before[i].left - now.left, before[i].top - now.top];
    if (before[i].width && now.width && (x || y)) field.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }], { duration: 380, easing: EASE });
  });
}

const IDLE_MS = 20_000;

// Everything that can happen on the page during a call.
export class CallPage {
  // `save(id, text)` sends an answer that the caller typed. Without it, nobody can type.
  constructor(signal, speaking, { save = null } = {}) {
    this.signal = signal;
    this.speaking = speaking;
    this.save = save;
    this.editing = null; // the pen waits while the caller types
    this.stopTyping = () => {}; // keeps what they typed
    this.instant = false; // write without animation, for what happened before the form opened
    this.sheets = new Map();
    this.pen = Promise.resolve(); // one hand, so one thing at a time
    this.caller = "";
    for (const node of [pile, tabs, transcript, $("#spoken")]) node.replaceChildren();
    this.papers = Array.from({ length: 3 }, () => el("div", { className: "paper", ariaHidden: "true" }));
    pile.append(...this.papers);
    this.addSheet("every");
  }

  // Queue a step for the pen. It never blocks the conversation.
  do([step, ...args]) {
    this.pen = this.pen
      .then(async () => {
        await this.editing;
        return this[step](...args);
      })
      .catch((err) => {
        if (!this.signal.aborted) throw err;
      });
    return this.pen;
  }

  get still() {
    return this.instant || calm.matches;
  }

  // ---------- Forms ----------

  addSheet(form) {
    const { page, team } = forms[form];
    const title = el("h2", { textContent: page });
    const groups = el("div", { className: "groups" });
    const node = el(
      "article",
      { className: "sheet" },
      el("header", { className: "sheet-head" }, title, el("p", { textContent: form === "every" ? "So nobody asks you twice" : `For ${team.endsWith("team") ? "the " : ""}${team}` })),
      groups,
    );
    const tab = el("button", { type: "button", textContent: form === "every" ? "You" : page, onclick: () => this.front(form) });
    const sheet = { form, node, title, groups, tab, rows: new Map(), questions: questionsOn(form), sent: false, urgent: false };
    for (const q of sheet.questions) if (needOf(q) === "required") this.addRow(sheet, q);

    this.sheets.set(form, sheet);
    pile.append(node);
    tabs.append(tab);
    this.front(form);
    return sheet;
  }

  front(form) {
    if (this.sheets.get(form).node.hidden) this.stopTyping();
    for (const [key, sheet] of this.sheets) {
      sheet.node.hidden = key !== form;
      if (key === form) sheet.tab.setAttribute("aria-current", "true");
      else sheet.tab.removeAttribute("aria-current");
    }
  }

  // Bring a form to the top, and give the eye time to follow.
  async turnTo(form) {
    const { node } = this.sheets.get(form);
    await this.editing;
    if (!node.hidden) return;
    this.front(form);
    if (this.still) return;
    node.animate([{ opacity: 0.3, transform: "translate(12px, 6px) rotate(1.2deg)" }, { opacity: 1, transform: "none" }], { duration: 380, easing: EASE });
    await pause(420, this.signal);
  }

  // A new matter: run through the forms until the right one comes up.
  async matter(workType) {
    if (changes.closed.includes(workType)) return;
    if (this.sheets.has(workType)) return this.turnTo(workType);
    this.addSheet(workType);
    await this.present(workType);
  }

  async present(workType) {
    if (this.still) return;
    const sheet = this.sheets.get(workType);
    const others = Object.keys(areas).filter((key) => key !== workType).map((key) => areas[key].page);
    const { node, title, tab } = sheet;
    const fields = [...node.querySelectorAll(".field, .group h3")];
    for (const part of fields) part.style.opacity = 0;
    tab.style.opacity = 0;
    node.classList.add("finding");
    // The papers underneath fan out and settle, like a file being sorted through.
    this.papers.forEach((paper, i) => {
      const side = i % 2 ? -1 : 1;
      paper.animate([{}, { transform: `translate(${side * (22 + i * 10)}px, ${4 + i * 3}px) rotate(${side * (2 + i * 0.8)}deg)`, offset: 0.4 }, {}], { duration: 1150, easing: "ease-in-out" });
    });
    node.animate([{ opacity: 0, transform: "translateY(16px)" }, { opacity: 1, transform: "none" }], { duration: 420, easing: EASE });
    await this.reel(title, [...others, ...others.slice(0, 2)], title.textContent);
    node.classList.remove("finding");

    const show = (part, delay) => {
      part.style.opacity = "";
      part.animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 320, delay, easing: EASE, fill: "backwards" });
    };
    show(tab, 0);
    fields.forEach((field, i) => show(field, i * 30));
    await pause(260, this.signal);
  }

  // Roll a title through other words to its final one.
  async reel(title, through, final) {
    if (!this.still) {
      const strip = el("span", { className: "reel", ariaHidden: "true" }, ...[...through, final].map((word) => el("span", { textContent: word })));
      title.replaceChildren(strip);
      const roll = strip.animate([{ transform: "none" }, { transform: `translateY(${(-100 * through.length) / (through.length + 1)}%)` }], {
        duration: 380 + through.length * 130,
        easing: "cubic-bezier(.35, 0, .15, 1)",
        fill: "forwards",
      });
      await Promise.race([roll.finished, pause(4000, this.signal)]);
    }
    title.textContent = final;
  }

  addRow(sheet, question) {
    const hand = el("span", { className: "hand" });
    const row = el("li", { className: "field" }, el("span", { className: "label", textContent: question.page }), hand);
    let group = [...sheet.groups.children].find((node) => node.dataset.section === question.section);
    if (!group) {
      group = el("section", { className: "group" }, el("h3", { textContent: question.section.replace("they want", "you want") }), el("ul", { className: "fields" }));
      group.dataset.section = question.section;
      const place = (node) => sections.indexOf(node.dataset.section);
      sheet.groups.insertBefore(group, [...sheet.groups.children].find((other) => place(other) > place(group)) ?? null);
    }
    const number = (id) => Number(id.split("-")[1]);
    row.dataset.id = question.id;
    const list = group.lastChild;
    list.insertBefore(row, [...list.children].find((other) => number(other.dataset.id) > number(question.id)) ?? null);
    sheet.rows.set(question.id, { row, hand, text: "" });
    if (this.save) {
      const change = el("button", { type: "button", className: "change", ariaLabel: `Type an answer: ${question.page}`, innerHTML: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19l-4 1z"/></svg>' });
      row.append(change);
      row.classList.add("editable");
      row.addEventListener("click", () => this.type(question.id, change));
    }
    return row;
  }

  // The caller types an answer. The call goes on, and the pen waits.
  type(id, button) {
    const entry = this.find(id)?.sheet.rows.get(id);
    if (!entry || this.editing) return;
    const input = el("input", { type: "text", className: "typing", value: entry.text, maxLength: 200, ariaLabel: button.ariaLabel, autocomplete: "off" });
    entry.row.classList.add("open");
    entry.hand.after(input);
    input.focus();
    input.select();
    this.editing = new Promise((resolve) => {
      let idle;
      const finish = (keep) => {
        if (!input.isConnected) return;
        const text = input.value.trim();
        clearTimeout(idle);
        input.onblur = null; // removing it also blurs it
        this.editing = null;
        this.stopTyping = () => {};
        input.remove();
        entry.row.classList.remove("open");
        if (keep && text && text !== entry.text) this.save(id, text);
        resolve();
      };
      // An answer that somebody left open must not hold up the rest of the form.
      const wait = () => {
        clearTimeout(idle);
        idle = setTimeout(finish, IDLE_MS, true);
      };
      wait();
      this.stopTyping = () => finish(true);
      input.oninput = wait;
      input.onblur = () => finish(true);
      input.onkeydown = ({ key }) => {
        if (key !== "Enter" && key !== "Escape") return;
        finish(key === "Enter");
        button.focus({ preventScroll: true });
      };
    });
  }

  // The same, played by the sample call: tap the answer and type over the mistake.
  async retype(id, text) {
    const { sheet } = this.find(id);
    const { row, hand, text: before } = sheet.rows.get(id);
    await this.turnTo(sheet.form);
    if (!this.still) {
      const input = el("input", { type: "text", className: "typing", value: before, readOnly: true, tabIndex: -1 });
      row.classList.add("open");
      hand.after(input);
      await pause(700, this.signal);
      let same = 0;
      while (before[same] === text[same]) same += 1;
      for (let end = before.length - 1; end >= same; end--) {
        input.value = before.slice(0, end);
        await pause(110, this.signal);
      }
      for (let end = same + 1; end <= text.length; end++) {
        input.value = text.slice(0, end);
        await pause(170, this.signal);
      }
      await pause(450, this.signal);
      input.remove();
      row.classList.remove("open");
    }
    await this.answer(id, text);
  }

  // The sample call: somebody types the code on a screen, and the form opens.
  async enterCode(code) {
    const input = $("#sample-code");
    for (const digit of code) {
      input.value += digit;
      if (input.value.length === 3) input.value += " ";
      if (!calm.matches) await pause(260, this.signal);
    }
    await pause(500, this.signal);
    this.instant = false;
    document.body.dataset.form = "open";
    const front = [...this.sheets.values()].find(({ node }) => !node.hidden).form;
    if (front !== "every") await this.present(front);
  }

  find(id) {
    for (const sheet of this.sheets.values()) {
      const question = sheet.questions.find((q) => q.id === id);
      if (question && needOf(question) !== "off") return { sheet, question };
    }
    return null;
  }

  async asking(id) {
    const found = this.find(id);
    for (const row of pile.querySelectorAll(".asking")) row.classList.remove("asking");
    const row = found?.sheet.rows.get(id)?.row;
    if (!row) return;
    await this.turnTo(found.sheet.form);
    settle(found.sheet.node, () => row.classList.add("asking"));
    this.reveal(row);
  }

  // Writes an answer. More detail goes after it. A different answer replaces it
  // the way a lawyer would: the old words struck out, the new ones underlined.
  async answer(id, text, quote, quiet) {
    if (quote) this.underline(quote);
    if (id === "YOU-04" && /^themselves$/i.test(text)) text = "Yourself"; // the team reads the other word
    const found = this.find(id);
    if (!found) return;
    const { sheet, question } = found;
    quiet &&= sheet.node.hidden;
    const still = quiet || this.still;
    if (!quiet) await this.turnTo(sheet.form);

    const isNew = !sheet.rows.has(id);
    settle(sheet.node, () => {
      if (isNew) this.addRow(sheet, question);
      const { row } = sheet.rows.get(id);
      row.classList.add("filled");
      row.classList.remove("asking");
    });
    const entry = sheet.rows.get(id);
    const { row, hand, text: before } = entry;
    if (!quiet) this.reveal(row);
    if (isNew && !still) row.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300 });

    let into = hand;
    let write = text;
    if (before && text.startsWith(before)) {
      write = text.slice(before.length).trim();
      if (!/^[,;.]/.test(write)) write = ` ${write}`;
    } else if (before) {
      into = el("ins");
      hand.replaceChildren(el("del", { textContent: before }), " ", into);
      if (!still) await pause(420, this.signal);
    }
    entry.text = text;

    for (const word of write.match(/\s*\S+/g) ?? []) {
      const ink = el("span", { className: "word", textContent: word });
      into.append(ink);
      if (still) continue;
      ink.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 280, easing: "ease-out" });
      await pause(55 + word.length * 9, this.signal);
    }
    if (id === "YOU-01") await this.greet(text);
    if (id === "OTH-01") await this.rename("other", text.replace(/\s*[(,;:].*$/, ""));
    if (!still) await pause(160, this.signal);
  }

  // The first page becomes theirs as soon as we know their name.
  async greet(fullName) {
    const [first] = fullName.replace(/^(mr|mrs|ms|miss|mx|dr|prof)\.?\s+/i, "").split(/\s+/);
    if (!first || first === this.caller || /^(not|would|unknown|declined)$/i.test(first)) return;
    this.caller = first;
    await this.rename("every", `Nice to meet you, ${first}`, first);
  }

  async rename(form, words, short = words) {
    const { title, tab, node } = this.sheets.get(form);
    if (!words || words.length > 32 || title.textContent === words) return;
    tab.textContent = short;
    if (node.hidden || this.still) title.textContent = words;
    else await this.reel(title, [title.textContent], words);
  }

  // Keep the line in use clear of the call controls.
  reveal(row) {
    if (!this.instant) row.scrollIntoView({ block: "nearest", behavior: calm.matches ? "auto" : "smooth" });
  }

  // `early`: the caller hung up, so a team gets it without their confirmation.
  // `fastTrack`: the team calls back within the hour.
  async sent(workType, urgent = false, early = false, fastTrack = false) {
    const sheet = this.sheets.get(workType);
    if (!sheet) return;
    sheet.urgent = urgent;
    sheet.fastTrack = fastTrack;
    if (sheet.sent) return;
    sheet.sent = true;
    sheet.early = early;
    await this.turnTo(workType);
    for (const row of sheet.node.querySelectorAll(".asking")) row.classList.remove("asking");
    sheet.node.append(
      el("p", { className: "sent", innerHTML: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>' }),
    );
    sheet.node.lastChild.append(`Sent to ${areas[workType].team}${early ? ", to check with you" : fastTrack ? ", to call you back within the hour" : ""}`);
    if (!this.instant) await pause(900, this.signal);
  }

  // The caller rang back, so a matter that went to a team unfinished is open again.
  reopen(workType) {
    const sheet = this.sheets.get(workType);
    if (!sheet?.sent) return;
    Object.assign(sheet, { sent: false, early: false, urgent: false, fastTrack: false });
    sheet.node.querySelector(".sent").remove();
  }

  async welcomeBack() {
    if (this.caller) await this.rename("every", `Welcome back, ${this.caller}`, this.caller);
  }

  // What happened to each matter, for the hand-off.
  outcome() {
    return {
      caller: this.caller,
      matters: [...this.sheets.values()]
        .filter((sheet) => sheet.form !== "every")
        .map(({ form, tab, sent, urgent, early, fastTrack, rows }) => ({ form, title: tab.textContent, sent, urgent, early, fastTrack, answers: [...rows.values()].filter((r) => r.text).length })),
    };
  }

  // ---------- Transcript ----------

  // A line from a live call. Words can be added as they arrive.
  line(who, text = "") {
    const turn = el("p", { className: `turn ${who}` });
    transcript.append(turn);
    const add = (more) => turn.append(el("span", { className: "word", textContent: more }));
    if (text) add(text);
    return { add, finish: () => $("#spoken").append(el("p", { textContent: `${who === "agent" ? "Assistant" : "You"}: ${turn.textContent}` })) };
  }

  // Something that happened to the line, between two calls.
  note(text) {
    transcript.append(el("p", { className: "turn note", textContent: text }));
    $("#spoken").append(el("p", { textContent: text }));
  }

  // Underline what the caller said when it goes on the form.
  underline(quote) {
    for (const turn of [...transcript.querySelectorAll(".turn.caller")].reverse()) {
      for (const word of turn.querySelectorAll(".word")) {
        for (const text of [...word.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE)) {
          const at = text.data.indexOf(quote);
          if (at === -1) continue;
          const found = text.splitText(at);
          found.splitText(quote.length);
          found.replaceWith(el("mark", { textContent: quote }));
          return;
        }
      }
    }
  }

  // A line of the scripted sample, word by word.
  async say({ who, say, on = {} }) {
    this.speaking(who);
    const turn = el("p", { className: `turn ${who}` });
    transcript.append(turn);
    $("#spoken").append(el("p", { textContent: `${who === "agent" ? "Assistant" : "You"}: ${say.replace(/\[\[\w+\|(.+?)\]\]/g, "$1")}` }));
    for (const part of say.split(/(\[\[\w+\|.+?\]\])/)) {
      const [, key, marked] = part.match(/^\[\[(\w+)\|(.+)\]\]$/) ?? [];
      const target = key ? turn.appendChild(el("mark")) : turn;
      // Keep punctuation that follows a marked phrase tight against it.
      for (const word of (marked ?? part).match(/\s*\S+\s*$|\s*\S+/g) ?? []) {
        target.append(el("span", { className: "word", textContent: word }));
        await pause(who === "agent" ? 170 : 210, this.signal);
        if (/[.?!]$/.test(word)) await pause(220, this.signal);
      }
      for (const step of on[key] ?? []) this.do(step);
    }
  }
}
