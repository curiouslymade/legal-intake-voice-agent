import { readFileSync } from "node:fs";
import { escapeHtml } from "./inbox.js";
import { EVERY_CALL, SECTIONS, WORK_TYPES } from "./questionnaires.js";

// The only files the server gives out. Nothing else in the folder is reachable.
const FILES = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/app.css": ["app.css", "text/css; charset=utf-8"],
  ...Object.fromEntries(
    ["app.js", "shared.js", "call-page.js", "handoff.js", "questions.js", "sample-call.js"].map((file) => [`/${file}`, [file, "text/javascript; charset=utf-8"]]),
  ),
  "/fonts/jost-latin.woff2": ["fonts/jost-latin.woff2", "font/woff2"],
  "/fonts/poiret-one-latin.woff2": ["fonts/poiret-one-latin.woff2", "font/woff2"],
};

const PUBLIC_DIR = new URL("../public/", import.meta.url);
const CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

// The team reads "Their role". The caller sees "Your role".
const toCaller = (label) => label.replace(/\bTheir\b/, "Your").replace(/\bthey (want|have)\b/, "you $1");

const formFor = ({ label, page, team, questions }) => ({
  label,
  page,
  team,
  questions: questions.map(({ id, section, label: name, need, when }) => ({ id, section, label: name, page: toCaller(name), need, when })),
});

export function registerPages(app, { config }) {
  for (const [url, [file, type]] of Object.entries(FILES)) {
    const path = new URL(file, PUBLIC_DIR);
    let content = readFileSync(path);
    if (url === "/") content = content.toString().replaceAll("{{NAME}}", escapeHtml(config.firmName));
    app.get(url, async (_request, reply) =>
      reply
        .type(type)
        .header("content-security-policy", CSP)
        .header("cache-control", type === "font/woff2" ? "public, max-age=31536000" : "no-cache")
        .send(content),
    );
  }

  app.get("/api/questionnaires", async () => ({
    name: config.firmName,
    sections: SECTIONS,
    everyCall: formFor(EVERY_CALL),
    areas: Object.fromEntries(Object.entries(WORK_TYPES).map(([key, type]) => [key, formFor(type)])),
    typedCalls: config.insecureDevMode,
  }));
}
