import { $, areas, calm, el, pause } from "./shared.js";

const SVG = "http://www.w3.org/2000/svg";
const ICONS = {
  urgent: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4 3 19.5h18L12 4Zm0 6v4.5m0 2.5v.01"/></svg>',
  standard: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  open: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M8.5 12h7"/></svg>',
};
function status(kind, words) {
  const node = el("p", { className: `status ${kind}`, innerHTML: ICONS[kind] });
  node.append(words);
  return node;
}

const root = $("#handoff");
const lines = document.createElementNS(SVG, "svg");
lines.setAttribute("aria-hidden", "true");
lines.classList.add("routes");
let routes = [];

// A soft curve from the right side of one box to the left side of another.
function shape({ path, from, to }) {
  const box = root.getBoundingClientRect();
  const [a, b] = [from.getBoundingClientRect(), to.getBoundingClientRect()];
  if (!a.width || !b.width) return;
  const [x1, y1] = [a.right - box.left + 8, a.top + a.height / 2 - box.top];
  const [x2, y2] = [b.left - box.left - 8, b.top + b.height / 2 - box.top];
  if (x2 <= x1) return path.setAttribute("d", ""); // stacked on a narrow screen
  const middle = (x1 + x2) / 2;
  path.setAttribute("d", `M${x1} ${y1}C${middle} ${y1} ${middle} ${y2} ${x2} ${y2}`);
}
const redraw = () => routes.forEach(shape);
new ResizeObserver(redraw).observe(root);

function route(from, to, dashed = false) {
  const path = document.createElementNS(SVG, "path");
  const line = { path, from, to };
  lines.append(path);
  routes.push(line);
  redraw();
  if (dashed) path.classList.add("dashed");
  else if (!calm.matches && path.getAttribute("d")) {
    const length = path.getTotalLength();
    path.animate(
      [
        { strokeDasharray: length, strokeDashoffset: length },
        { strokeDasharray: length, strokeDashoffset: 0 },
      ],
      { duration: 700, easing: "cubic-bezier(.4, 0, .2, 1)" },
    );
  }
}

function appear(node, delay = 0) {
  if (calm.matches) return;
  node.animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 360, delay, easing: "ease-out", fill: "backwards" });
}

// After the call: sort each matter, set its priority, and follow it to its team.
export async function showHandoff({ caller, matters }, signal) {
  const start = el(
    "div",
    { className: "from" },
    el("p", { className: "big", textContent: caller || "Your call" }),
    el("p", { textContent: matters.length === 1 ? "One matter" : `${matters.length} matters` }),
  );
  const cards = matters.map((matter) => ({
    ...matter,
    node: el("li", {}, el("p", { className: "title", textContent: matter.title }), el("p", { textContent: `${matter.answers === 1 ? "1 answer" : `${matter.answers} answers`}${matter.early ? ", not confirmed" : ""}` })),
  }));
  const teams = new Map(Object.entries(areas).map(([form, { team }]) => [form, el("li", {}, el("p", { className: "title", textContent: team }))]));

  routes = [];
  lines.replaceChildren();
  root.replaceChildren(
    el("h2", { textContent: "Where it goes next" }),
    el(
      "div",
      { className: "map" },
      start,
      el("ul", { className: "sorted", ariaLabel: "What you told us" }, ...cards.map((card) => card.node)),
      el("ul", { className: "teams", ariaLabel: "Teams" }, ...teams.values()),
    ),
    lines,
  );
  appear(start);
  [...teams.values()].forEach((node, i) => appear(node, 120 + i * 50));
  for (const { node } of cards) node.style.opacity = 0;
  await pause(600, signal);

  for (const { node } of cards) {
    node.style.opacity = "";
    route(start, node);
    appear(node, 320);
    await pause(750, signal);
  }
  for (const { node, form, sent, urgent, early, fastTrack } of cards) {
    node.classList.add("checking");
    await pause(600, signal);
    node.classList.remove("checking");
    const mark = sent ? status(urgent ? "urgent" : "standard", urgent ? "Urgent" : "Standard") : status("open", "Not confirmed, so not sent");
    node.append(mark);
    appear(mark);
    await pause(400, signal);
    const team = teams.get(form);
    route(node, team, !sent);
    if (!sent) continue;
    await pause(620, signal);
    team.classList.add("chosen");
    const note = el("p", { textContent: early ? `Received. ${urgent ? "Top of the list, to" : "They’ll"} check with you` : fastTrack ? "Received. Calling back within the hour" : urgent ? "Received. Top of the list" : "Received. In the queue" });
    team.append(note);
    redraw();
    appear(note);
    await pause(450, signal);
  }
}
