import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { questionsFor, WORK_TYPES } from "./questionnaires.js";

const REFRESH_MS = 4000;

const ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ENTITIES[c]);
const esc = escapeHtml;

const sha256 = (value) => createHash("sha256").update(value).digest();

// HTTP Basic sign-in with any user name. Comparing hashes keeps the check
// constant-time for passwords of any length.
export function hasInboxPassword(header, password) {
  const [scheme, encoded] = (header ?? "").split(" ");
  if (scheme?.toLowerCase() !== "basic" || !encoded) return false;
  const credentials = Buffer.from(encoded, "base64").toString();
  const colon = credentials.indexOf(":");
  if (colon === -1) return false;
  return timingSafeEqual(sha256(credentials.slice(colon + 1)), sha256(password));
}

const row = (term, value) => (value ? `<dt>${esc(term)}</dt><dd>${esc(value)}</dd>` : "");

const received = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/London" });

function card(item) {
  const questions = new Map(questionsFor(item.workType).map((q) => [q.id, q]));
  const open = item.answers.filter((a) => /^(unknown|declined)\b/i.test(a.answer)).length;
  return `<article class="${item.urgent ? "urgent" : ""}">
  <header>
    <h2>${esc(item.callerName)}</h2>
    ${item.fastTrack ? '<span class="flag">Call back within the hour</span>' : item.urgent ? '<span class="flag">Urgent</span>' : ""}
    <p class="meta">${esc(item.reference)} · ${esc(WORK_TYPES[item.workType]?.label ?? item.workType)} · ${esc(received.format(new Date(item.createdAt)))}${item.callSid.startsWith("SIM") ? " · simulated call" : ""}</p>
  </header>
  ${item.unconfirmed ? "<p><strong>The caller hung up early.</strong> They did not confirm this, so check it with them.</p>" : ""}
  <p>${esc(item.summary)}</p>
  <dl>
    ${row("Why urgent", item.urgencyReason)}
    ${row("Caller's reference", item.referenceWords)}
    ${row("Phone", item.callerPhone)}
    ${row("Email", item.callerEmail)}
    ${row("Calling for", item.clientType === "business" ? item.organisation || "A business" : "Themselves")}
    ${row("Other parties", item.otherParties.join(", ") || "None given")}
    ${row("Key dates", item.keyDates.map((d) => `${d.event}: ${d.date}`).join("; "))}
    ${row("Asked for advice on", item.adviceRequested)}
  </dl>
  <details data-key="${esc(item.reference)}">
    <summary>${item.answers.length} answers${open ? `, ${open} to follow up` : ""}</summary>
    <table>${item.answers
      .map((a) => `<tr><th scope="row">${esc(a.label ?? questions.get(a.id)?.label ?? a.id)}</th><td>${esc(a.answer)}</td></tr>`)
      .join("")}</table>
  </details>
</article>`;
}

const STYLE = `
:root { color-scheme: light dark; --line: light-dark(#d5d8dc, #3a3f45); --muted: light-dark(#59616a, #a3abb3); --urgent: light-dark(#a32014, #ff9c8f); --card: light-dark(#fff, #1c1f23); }
* { box-sizing: border-box; }
body { margin: 0 auto; max-width: 60rem; padding: 1.5rem 1rem 4rem; font: 1rem/1.5 system-ui, sans-serif; background: light-dark(#f5f6f7, #121416); }
h1 { font-size: 1.5rem; margin: 0 0 1rem; }
nav { display: flex; flex-wrap: wrap; gap: .25rem 1.25rem; border-bottom: 1px solid var(--line); margin-bottom: 1.25rem; }
nav a { color: inherit; text-decoration: none; padding: .5rem 0; border-bottom: 3px solid transparent; }
nav a:hover { border-color: var(--line); }
nav a[aria-current] { border-color: currentColor; font-weight: 600; }
article { background: var(--card); border: 1px solid var(--line); border-radius: .5rem; padding: 1rem 1.25rem; margin-bottom: 1rem; }
article header { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 .75rem; }
h2 { font-size: 1.125rem; margin: 0; }
.flag { color: var(--urgent); font-weight: 600; }
.meta { width: 100%; margin: 0; color: var(--muted); font-size: .875rem; }
dl { display: grid; grid-template-columns: max-content 1fr; gap: .25rem 1rem; margin: 0 0 .75rem; }
dt { color: var(--muted); }
dd { margin: 0; overflow-wrap: anywhere; }
summary { cursor: pointer; }
table { width: 100%; border-collapse: collapse; margin-top: .5rem; font-size: .9375rem; }
th, td { text-align: left; vertical-align: top; padding: .5rem .5rem .5rem 0; border-top: 1px solid var(--line); overflow-wrap: anywhere; }
th { width: 35%; font-weight: 400; color: var(--muted); }
@media (max-width: 34rem) { dl { grid-template-columns: 1fr; gap: 0; } dd { margin-bottom: .5rem; } }
`;

// Reload when something new arrives, and keep open sections open.
const script = (version) => `
const key = "open-answers";
const open = new Set(JSON.parse(sessionStorage.getItem(key) || "[]"));
for (const d of document.querySelectorAll("details")) {
  d.open = open.has(d.dataset.key);
  d.addEventListener("toggle", () => {
    d.open ? open.add(d.dataset.key) : open.delete(d.dataset.key);
    sessionStorage.setItem(key, JSON.stringify([...open]));
  });
}
setInterval(async () => {
  try {
    const res = await fetch("/inbox/version");
    if (res.ok && (await res.json()).version !== ${JSON.stringify(version)}) location.reload();
  } catch {}
}, ${REFRESH_MS});
`;

export function renderInbox({ instructions, version, team, firmName, nonce }) {
  const selected = Object.hasOwn(WORK_TYPES, team ?? "") ? team : null;
  const count = (key) => instructions.filter((i) => !key || i.workType === key).length;
  const tab = (key, label) =>
    `<a href="/inbox${key ? `?team=${key}` : ""}"${key === selected ? ' aria-current="page"' : ""}>${esc(label)} (${count(key)})</a>`;
  const shown = instructions
    .filter((i) => !selected || i.workType === selected)
    .sort((a, b) => Number(Boolean(b.fastTrack)) - Number(Boolean(a.fastTrack)) || Number(b.urgent) - Number(a.urgent) || b.createdAt.localeCompare(a.createdAt));

  return `<!DOCTYPE html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Team inboxes: ${esc(firmName)}</title>
<style nonce="${nonce}">${STYLE}</style>
</head>
<body>
<h1>Team inboxes</h1>
<nav aria-label="Teams">${tab(null, "All")}${Object.entries(WORK_TYPES)
    .map(([key, { team: name }]) => tab(key, name))
    .join("")}</nav>
<main>${shown.map(card).join("\n") || "<p>No instructions yet. They appear here as soon as a caller confirms a matter.</p>"}</main>
<script nonce="${nonce}">${script(version)}</script>
</body>
</html>`;
}

// Adds /inbox. It holds callers' details, so it needs a password. Without one
// it is open in insecure dev mode only, and does not exist otherwise.
export function registerInbox(app, { config, store }) {
  if (!config.inboxPassword && !config.insecureDevMode) {
    app.log.warn("INBOX_PASSWORD is not set, so /inbox is off");
    return;
  }

  app.register(async (scope) => {
    scope.addHook("onRequest", async (request, reply) => {
      reply.header("cache-control", "no-store");
      if (config.inboxPassword && !hasInboxPassword(request.headers.authorization, config.inboxPassword)) {
        return reply.code(401).header("www-authenticate", 'Basic realm="Team inboxes", charset="UTF-8"').send("Sign in to see the inboxes.");
      }
    });

    scope.get("/inbox/version", { logLevel: "warn" }, async () => ({ version: store.version() }));

    scope.get("/inbox", async (request, reply) => {
      const nonce = randomBytes(16).toString("base64");
      return reply
        .type("text/html; charset=utf-8")
        .header(
          "content-security-policy",
          `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
        )
        .send(
          renderInbox({
            instructions: store.listInstructions(),
            version: store.version(),
            team: request.query.team,
            firmName: config.firmName,
            nonce,
          }),
        );
    });
  });
}
