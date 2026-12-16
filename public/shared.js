export const $ = (selector) => document.querySelector(selector);
export const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
export const calm = matchMedia("(prefers-reduced-motion: reduce)");

export const pause = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => (clearTimeout(timer), reject(signal.reason)), { once: true });
  });

export const { name, areas, sections, everyCall, typedCalls } = await (await fetch("/api/questionnaires")).json();
export const forms = { every: everyCall, ...areas };

// ---------- What somebody changed on the Questions tab ----------

const KEY = "question-changes";
function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved?.added && saved.need && saved.closed) return saved;
  } catch {}
  return { added: [], need: {}, closed: [] };
}
export const changes = load();
export function saveChanges() {
  try {
    localStorage.setItem(KEY, JSON.stringify(changes));
  } catch {} // private windows: the changes last until the page closes
}
export function resetChanges() {
  Object.assign(changes, { added: [], need: {}, closed: [] });
  saveChanges();
}
export const changed = () => changes.added.length > 0 || changes.closed.length > 0 || Object.keys(changes.need).length > 0;

const prefix = (form) => forms[form].questions[0].id.split("-")[0];
const addedTo = (form) => changes.added.filter((q) => q.id.startsWith(`${prefix(form)}-`));
export const questionsOn = (form) => [...forms[form].questions, ...addedTo(form).map((q) => ({ ...q, page: q.label, added: true }))];
export const needOf = (q) => changes.need[q.id] ?? (q.need === "required" ? "required" : "optional");

// Added questions are numbered from 101, so they never clash with ours.
export function addQuestion(form, { label, section, need }) {
  const last = Math.max(100, ...addedTo(form).map((q) => Number(q.id.split("-")[1])));
  changes.added.push({ id: `${prefix(form)}-${last + 1}`, label, section, need });
  saveChanges();
}
