import { DatabaseSync } from "node:sqlite";
import { initial, requireThat, summarize, transition } from "./core.mjs";

export function openStore(path) {
  const db = new DatabaseSync(path);
  const listeners = new Set();
  function transaction(fn) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  try {
    db.exec("PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON");
    transaction(() => {
      const { user_version: version } = db.prepare("PRAGMA user_version").get();
      requireThat(version <= 1, "The completion database requires a newer extension.", "schema");
      if (version === 0) db.exec(`
        CREATE TABLE records (session TEXT PRIMARY KEY, body TEXT NOT NULL);
        CREATE TABLE history (
          session TEXT NOT NULL REFERENCES records(session), revision INTEGER NOT NULL,
          actor TEXT NOT NULL, operation TEXT NOT NULL, reason TEXT NOT NULL, at TEXT NOT NULL,
          body TEXT NOT NULL, PRIMARY KEY (session, revision)
        );
        PRAGMA user_version=1;
      `);
    });
  } catch (error) {
    db.close();
    throw error;
  }
  const read = session => JSON.parse(db.prepare("SELECT body FROM records WHERE session=?").get(session)?.body ?? "null");
  return {
    read,
    list: () => db.prepare("SELECT session, body FROM records ORDER BY session").all().map(row => {
      const record = JSON.parse(row.body);
      return { session: row.session, revision: record.revision, status: record.status, labels: record.labels ?? [], ...summarize(record) };
    }),
    history: session => db.prepare("SELECT revision,actor,operation,reason,at,body FROM history WHERE session=? ORDER BY revision")
      .all(session).map(({ body, ...event }) => ({ ...event, record: JSON.parse(body) })),
    changes: (after = 0) => {
      requireThat(Number.isSafeInteger(after) && after >= 0, "Invalid change cursor.");
      return db.prepare("SELECT rowid AS cursor, session, revision FROM history WHERE rowid > ? ORDER BY rowid LIMIT 100").all(after);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    apply(session, expected, input, actor, now = new Date().toISOString()) {
      requireThat(typeof session === "string" && session.length, "Missing session identifier.");
      const { record, changed } = transaction(() => {
        const previous = read(session) ?? initial();
        requireThat(expected === previous.revision, "Record changed. Reload it and retry.", "stale");
        const record = transition(previous, input, actor, now);
        if (record.revision === previous.revision) return { record, changed: false };
        const body = JSON.stringify(record);
        db.prepare("INSERT INTO records VALUES (?, ?) ON CONFLICT(session) DO UPDATE SET body=excluded.body").run(session, body);
        db.prepare("INSERT INTO history VALUES (?, ?, ?, ?, ?, ?, ?)").run(session, record.revision, actor, input.op, input.reason.trim(), now, body);
        return { record, changed: true };
      });
      if (changed) for (const listener of listeners) {
        try {
          listener(session, record.revision);
        } catch (error) {
          process.emitWarning(error instanceof Error ? error : String(error));
        }
      }
      return record;
    },
    close: () => db.close(),
  };
}
