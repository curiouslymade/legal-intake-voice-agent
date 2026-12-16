import { $, addQuestion, areas, changed, changes, el, forms, needOf, questionsOn, resetChanges, saveChanges, sections } from "./shared.js";

const CHOICES = [["required", "Always ask"], ["optional", "If it comes up"], ["off", "Don’t ask"]];
let selected = "employment";
let adding = false;

const label = (text, control) => el("label", { className: "control" }, el("span", { textContent: text }), control);
function select(options, value) {
  const node = el("select", {}, ...options.map(([key, text]) => new Option(text, key)));
  node.value = value;
  return node;
}

function drawForms() {
  $("#areas").replaceChildren(
    ...Object.entries(forms).map(([key, form]) => {
      const closed = changes.closed.includes(key);
      const open = el("button", { type: "button", textContent: form.label, onclick: () => ((selected = key), (adding = false), draw()) });
      if (key === selected) open.setAttribute("aria-current", "true");
      const item = el("li", { className: closed ? "off" : "" }, open);
      // Somebody has to take what no other team can, so "Other matters" stays on.
      if (key in areas && key !== "other") {
        const toggle = el("input", {
          type: "checkbox",
          checked: !closed,
          onchange: () => {
            changes.closed = toggle.checked ? changes.closed.filter((k) => k !== key) : [...changes.closed, key];
            saveChanges();
            draw();
          },
        });
        toggle.setAttribute("role", "switch");
        toggle.ariaLabel = `Take ${form.label} calls`;
        item.append(toggle);
      }
      return item;
    }),
  );
}

function questionRow(q) {
  const text = el("span", { className: "q", textContent: q.label });
  if (q.when) text.append(el("small", { textContent: `Only if ${q.when}` }));
  // An added question is removed instead of switched off.
  const choice = select(q.added ? CHOICES.slice(0, 2) : CHOICES, needOf(q));
  choice.ariaLabel = `When to ask: ${q.label}`;
  const row = el("div", { className: `row${choice.value === "off" ? " off" : ""}` }, text);
  choice.onchange = () => {
    const usual = q.need === "required" ? "required" : "optional";
    if (q.added) changes.added.find((a) => a.id === q.id).need = choice.value;
    else if (choice.value === usual) delete changes.need[q.id];
    else changes.need[q.id] = choice.value;
    saveChanges();
    draw();
  };
  if (q.added) {
    text.append(el("small", { textContent: "Added by you" }));
    row.append(
      el("button", {
        type: "button",
        className: "link",
        textContent: "Remove",
        ariaLabel: `Remove: ${q.label}`,
        onclick: () => {
          changes.added = changes.added.filter((a) => a.id !== q.id);
          saveChanges();
          draw();
        },
      }),
    );
  }
  row.append(choice);
  return row;
}

function newQuestion() {
  const words = el("input", { type: "text", maxLength: 120, required: true, autocomplete: "off" });
  const section = select(sections.map((s) => [s, s]), "What happened");
  const need = select(CHOICES.slice(0, 2), "required");
  const close = () => ((adding = false), draw());
  const form = el(
    "form",
    { className: "new-question" },
    label("Question", words),
    el("div", { className: "pair" }, label("Section", section), label("When to ask", need)),
    el("div", { className: "actions" }, el("button", { className: "btn primary", textContent: "Add question" }), el("button", { type: "button", className: "btn", textContent: "Cancel", onclick: close })),
  );
  form.onsubmit = (event) => {
    event.preventDefault();
    if (!words.value.trim()) return;
    addQuestion(selected, { label: words.value.trim(), section: section.value, need: need.value });
    close();
  };
  return form;
}

function drawForm() {
  const form = forms[selected];
  const questions = questionsOn(selected);
  const sheet = el(
    "div",
    { className: "editor" },
    el("header", { className: "sheet-head" }, el("h2", { textContent: form.label }), el("p", { textContent: form.team })),
    adding
      ? newQuestion()
      : el("button", { type: "button", className: "btn", id: "add-question", textContent: "Add a question", onclick: () => ((adding = true), draw(), $(".new-question input").focus()) }),
  );
  for (const section of sections) {
    const rows = questions.filter((q) => q.section === section);
    if (rows.length) sheet.append(el("h3", { textContent: section }), ...rows.map(questionRow));
  }
  const note = el("p", { className: "note", textContent: "Changes are saved in this browser. They apply to typed calls and the sample. Phone calls keep the standard questions for now. " });
  if (changed()) note.append(el("button", { type: "button", className: "link", textContent: "Undo all changes", onclick: () => (resetChanges(), draw()) }));
  $("#form-editor").replaceChildren(sheet, note);
}

export function draw() {
  drawForms();
  drawForm();
}
