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
  CREATE TABLE IF NOT EXISTS recent_calls (
    caller TEXT NOT NULL,
    call_sid TEXT NOT NULL,
    state TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (caller, call_sid)
  );
`;

// How long somebody can ring back and carry on. After that, the call is deleted.
const RING_BACK_MS = 24 * 60 * 60 * 1000;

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
  const rememberCall = db.prepare("INSERT OR REPLACE INTO recent_calls (caller, call_sid, state, updated_at) VALUES (?, ?, ?, ?)");
  const findCall = db.prepare("SELECT * FROM recent_calls WHERE caller = :caller AND (:callSid IS NULL OR call_sid = :callSid) ORDER BY updated_at DESC, rowid DESC LIMIT 1");
  const findByReference = db.prepare("SELECT * FROM recent_calls WHERE json_extract(state, '$.reference') = ? ORDER BY updated_at DESC, rowid DESC LIMIT 1");
  const forgetCall = db.prepare("DELETE FROM recent_calls WHERE caller = ? AND call_sid = ?");
  const purge = db.prepare("DELETE FROM recent_calls WHERE updated_at < ?");
  const purgeCalls = (now) => purge.run(new Date(now - RING_BACK_MS).toISOString());
  purgeCalls(Date.now());
  const version = db.prepare("SELECT COUNT(*) AS count, MAX(updated_at) AS latest FROM instructions");

  return {
    // One record for each matter on a call. A second save for the same matter replaces the first.
    saveInstruction({ callSid, callerNumber = "", workType, data, now = new Date() }) {
      return toInstruction(
        upsert.get({ callSid, callerNumber, workType, data: JSON.stringify(data), now: now.toISOString() }),
      );
    },
    listInstructions: () => list.all().map(toInstruction),
    // What somebody needs to carry on with a call after they ring back.
    rememberCall({ caller, callSid, state, now = new Date() }) {
      rememberCall.run(caller, callSid, JSON.stringify(state), now.toISOString());
    },
    // The latest call from this caller, or one call of theirs.
    findCall(caller, callSid = null, now = new Date()) {
      purgeCalls(now.getTime());
      const row = findCall.get({ caller, callSid });
      return row ? { callSid: row.call_sid, state: JSON.parse(row.state) } : null;
    },
    // The latest call with this three-word reference, from any number.
    findCallByReference(reference, now = new Date()) {
      purgeCalls(now.getTime());
      const row = reference ? findByReference.get(reference) : null;
      return row ? { caller: row.caller, callSid: row.call_sid, state: JSON.parse(row.state) } : null;
    },
    forgetCall: (caller, callSid) => void forgetCall.run(caller, callSid),
    // Changes whenever an instruction is added or replaced.
    version() {
      const { count, latest } = version.get();
      return `${count}:${latest ?? ""}`;
    },
    close: () => db.close(),
  };
}
