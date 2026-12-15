import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS instructions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    call_sid TEXT NOT NULL,
    caller_number TEXT NOT NULL DEFAULT '',
    work_type TEXT NOT NULL,
    data TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (call_sid, work_type)
  );
  CREATE INDEX IF NOT EXISTS instructions_caller ON instructions (caller_number);
`;

const toInstruction = (row) => ({
  ...JSON.parse(row.data),
  reference: `INS-${String(row.id).padStart(4, "0")}`,
  callSid: row.call_sid,
  callerNumber: row.caller_number,
  workType: row.work_type,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

// Instructions on the /data volume. The simulator and the server can open the
// same file at once, so the inbox shows simulated calls too.
export function openStore(dataDir) {
  let file = ":memory:";
  if (dataDir) {
    mkdirSync(dataDir, { recursive: true });
    file = join(dataDir, "intake.db");
  }
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 2000;");
  db.exec(SCHEMA);

  const upsert = db.prepare(`
    INSERT INTO instructions (call_sid, caller_number, work_type, data, created_at, updated_at)
    VALUES (:callSid, :callerNumber, :workType, :data, :now, :now)
    ON CONFLICT (call_sid, work_type) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at
    RETURNING *
  `);
  const list = db.prepare("SELECT * FROM instructions ORDER BY id DESC LIMIT 200");
  const version = db.prepare("SELECT COUNT(*) AS count, MAX(updated_at) AS latest FROM instructions");

  return {
    // One record for each matter on a call. A second save for the same matter replaces the first.
    saveInstruction({ callSid, callerNumber = "", workType, data, now = new Date() }) {
      return toInstruction(
        upsert.get({ callSid, callerNumber, workType, data: JSON.stringify(data), now: now.toISOString() }),
      );
    },
    listInstructions: () => list.all().map(toInstruction),
    // Changes whenever an instruction is added or replaced.
    version() {
      const { count, latest } = version.get();
      return `${count}:${latest ?? ""}`;
    },
    close: () => db.close(),
  };
}
