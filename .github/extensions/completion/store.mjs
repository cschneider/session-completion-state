import { DatabaseSync } from "node:sqlite";
import { initial, initiatingSource, normalizeUrl, requireThat, summarize, tracked, transition, view } from "./core.mjs";

const SCHEMA = 2;
const SESSION_STATES = ["active", "idle", "archived"];

function validateHarness(harness) {
  requireThat(typeof harness === "string" && /^[a-z][a-z0-9-]{0,39}$/.test(harness), "Invalid harness.");
}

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
  const read = session => JSON.parse(db.prepare("SELECT body FROM records WHERE session=?").get(session)?.body ?? "null");
  // Only active goal sources are indexed, so lookup never returns removed sources.
  function index(session, record) {
    db.prepare("DELETE FROM goal_sources WHERE session=?").run(session);
    const insert = db.prepare("INSERT INTO goal_sources VALUES (?, ?, ?, ?)");
    for (const source of record.sources.filter(s => !s.removed)) {
      insert.run(session, source.id, normalizeUrl(source.url), source.identity ?? null);
    }
  }
  try {
    db.exec("PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON");
    transaction(() => {
      const { user_version: version } = db.prepare("PRAGMA user_version").get();
      requireThat(version <= SCHEMA, "The completion database requires a newer extension.", "schema");
      if (version === 0) db.exec(`
        CREATE TABLE records (session TEXT PRIMARY KEY, body TEXT NOT NULL);
        CREATE TABLE history (
          session TEXT NOT NULL REFERENCES records(session), revision INTEGER NOT NULL,
          actor TEXT NOT NULL, operation TEXT NOT NULL, reason TEXT NOT NULL, at TEXT NOT NULL,
          body TEXT NOT NULL, PRIMARY KEY (session, revision)
        );
      `);
      if (version < 2) {
        db.exec(`
          CREATE TABLE goal_sources (session TEXT NOT NULL, source TEXT NOT NULL, url TEXT NOT NULL, identity TEXT,
            PRIMARY KEY (session, source));
          CREATE INDEX goal_sources_url ON goal_sources(url);
          CREATE INDEX goal_sources_identity ON goal_sources(identity);
          CREATE TABLE sessions (session TEXT PRIMARY KEY, harness TEXT NOT NULL, state TEXT NOT NULL, at TEXT NOT NULL);
          CREATE TABLE changes (cursor INTEGER PRIMARY KEY AUTOINCREMENT, session TEXT NOT NULL, kind TEXT NOT NULL,
            revision INTEGER, at TEXT NOT NULL);
          INSERT INTO changes (cursor, session, kind, revision, at)
            SELECT rowid, session, 'record', revision, at FROM history ORDER BY rowid;
        `);
        for (const row of db.prepare("SELECT session, body FROM records").all()) index(row.session, JSON.parse(row.body));
      }
      if (version < SCHEMA) db.exec(`PRAGMA user_version=${SCHEMA}`);
      // Older installs use a four-column positional insert into sessions.
      db.exec(`
        CREATE TABLE IF NOT EXISTS session_context (
          session TEXT PRIMARY KEY, directory TEXT NOT NULL, gitRoot TEXT, at TEXT NOT NULL,
          FOREIGN KEY (session) REFERENCES sessions(session) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS session_parent (
          session TEXT PRIMARY KEY, parent TEXT NOT NULL, at TEXT NOT NULL,
          FOREIGN KEY (session) REFERENCES sessions(session) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS session_nudge (session TEXT PRIMARY KEY, at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS session_no_record (session TEXT PRIMARY KEY, actor TEXT NOT NULL, reason TEXT NOT NULL, at TEXT NOT NULL);
      `);
    });
  } catch (error) {
    db.close();
    throw error;
  }
  const meta = session => db.prepare(`SELECT s.harness, s.state AS sessionState, c.directory, c.gitRoot,
      p.parent, n.at AS nudgedAt,
      (SELECT max(at) FROM history h WHERE h.session=?) AS updatedAt FROM (SELECT 1) LEFT JOIN sessions s ON s.session=?
      LEFT JOIN session_context c ON c.session=s.session LEFT JOIN session_parent p ON p.session=s.session
      LEFT JOIN session_nudge n ON n.session=?`)
    .get(session, session, session);
  const viewOf = (session, record, now) => {
    const { harness, sessionState, updatedAt, directory, gitRoot, parent, nudgedAt } = meta(session);
    const result = view(record, { session, harness: harness ?? null, sessionState: sessionState ?? null, updatedAt }, now);
    return { ...result, ...(directory ? { directory, gitRoot } : {}), parent: parent ?? null, nudgedAt: nudgedAt ?? null };
  };
  const validSession = session => typeof session === "string" && session.length > 0 && session.length <= 200;
  // A parent is reported once it is known; a session never loses its parent.
  function storeParent(session, parent, now) {
    if (parent == null) return false;
    requireThat(validSession(parent) && parent !== session, "Invalid parent session.");
    const current = db.prepare("SELECT parent FROM session_parent WHERE session=?").get(session)?.parent;
    if (current === parent || !db.prepare("SELECT 1 FROM sessions WHERE session=?").get(session)) return false;
    db.prepare(`INSERT INTO session_parent VALUES (?, ?, ?) ON CONFLICT(session) DO UPDATE
      SET parent=excluded.parent, at=excluded.at`).run(session, parent, now);
    return true;
  }
  function notify(session, revision) {
    for (const listener of listeners) {
      try {
        listener(session, revision);
      } catch (error) {
        process.emitWarning(error instanceof Error ? error : String(error));
      }
    }
  }
  function commit(session, input, actor, now, beforeTransition, onChange) {
    requireThat(typeof session === "string" && session.length > 0 && session.length <= 200, "Missing session identifier.");
    const { record, changed } = transaction(() => {
      const previous = read(session) ?? initial();
      beforeTransition?.(previous);
      const record = transition(previous, input, actor, now);
      if (record.revision === previous.revision) return { record, changed: false };
      const body = JSON.stringify(record);
      db.prepare("INSERT INTO records VALUES (?, ?) ON CONFLICT(session) DO UPDATE SET body=excluded.body").run(session, body);
      db.prepare("INSERT INTO history VALUES (?, ?, ?, ?, ?, ?, ?)").run(session, record.revision, actor, input.op, input.reason.trim(), now, body);
      db.prepare("INSERT INTO changes (session, kind, revision, at) VALUES (?, 'record', ?, ?)").run(session, record.revision, now);
      index(session, record);
      if (actor !== "host" && tracked(record) && !tracked(previous)) db.prepare("DELETE FROM session_no_record WHERE session=?").run(session);
      onChange?.();
      return { record, changed: true };
    });
    if (changed) notify(session, record.revision);
    return record;
  }
  function history(session) {
    let before = null;
    return db.prepare("SELECT revision,actor,operation,reason,at,body FROM history WHERE session=? ORDER BY revision")
      .all(session).map(({ body, ...event }) => {
        const record = JSON.parse(body);
        const source = initiatingSource(record);
        const after = source && { id: source.id, url: source.url, kind: source.kind, ask: source.ask,
          identity: source.identity ?? null, origin: source.origin ?? null };
        const change = JSON.stringify(before) !== JSON.stringify(after)
          ? { initiatingSourceChange: { before, after, origin: event.actor === "host" ? "default" : event.actor } }
          : {};
        before = after;
        return { ...event, ...change, record };
      });
  }
  return {
    read,
    history,
    view: (session, now) => {
      const record = read(session);
      return record ? viewOf(session, record, now) : null;
    },
    /** Lists record views; `labels` matches `{ "namespace/key": value }`, where `"*"` matches any value. */
    list({ labels = {} } = {}, now) {
      const wanted = Object.entries(labels).map(([key, value]) => {
        const [namespace, id] = key.split("/");
        requireThat(namespace && id, "Label selectors use namespace/key.");
        return { namespace, id, value };
      });
      return db.prepare("SELECT session, body FROM records ORDER BY session").all()
        .map(row => ({ session: row.session, record: JSON.parse(row.body) }))
        .filter(({ record }) => wanted.every(w => (record.labels ?? []).some(l =>
          l.namespace === w.namespace && l.id === w.id && (w.value === "*" || l.value === w.value))))
        .map(({ session, record }) => viewOf(session, record, now));
    },
    /** Finds active goal sources by identity or normalized URL, optionally within one harness. */
    lookup({ identity, url, harness } = {}) {
      requireThat(identity || url, "Look up by identity or URL.");
      if (harness !== undefined) validateHarness(harness);
      const find = (column, value) => {
        const rows = harness === undefined
          ? db.prepare(`SELECT session, source FROM goal_sources WHERE ${column}=? ORDER BY session`).all(value)
          : db.prepare(`SELECT g.session, g.source FROM goal_sources g JOIN sessions s ON s.session=g.session
              WHERE g.${column}=? AND s.harness=? ORDER BY g.session`).all(value, harness);
        return rows.map(row => ({ ...row }));
      };
      const byIdentity = identity ? find("identity", identity) : [];
      if (byIdentity.length || !url) return byIdentity;
      let normalized;
      try {
        normalized = normalizeUrl(url);
      } catch {
        requireThat(false, "Invalid URL.");
      }
      return find("url", normalized);
    },
    /** A read-only snapshot of one record and its history, for handing work to another person. */
    export(session) {
      const record = read(session);
      requireThat(record, "No completion record for this session.", "missing");
      const { harness, sessionState } = meta(session);
      return { format: "session-completion-state/export", version: 1, exportedAt: new Date().toISOString(), session,
        harness: harness ?? null, sessionState: sessionState ?? null, record,
        history: history(session) };
    },
    changes: (after = 0) => {
      requireThat(Number.isSafeInteger(after) && after >= 0, "Invalid change cursor.");
      return db.prepare("SELECT cursor, session, kind, revision FROM changes WHERE cursor > ? ORDER BY cursor LIMIT 100").all(after)
        .map(row => ({ ...row }));
    },
    /** Removes a deleted session's completion data and publishes a change for consumers. */
    deleteRecord(session, now = new Date().toISOString()) {
      requireThat(typeof session === "string" && session.length > 0 && session.length <= 200, "Missing session identifier.");
      const record = transaction(() => {
        db.prepare("DELETE FROM session_no_record WHERE session=?").run(session);
        const record = read(session);
        if (!record) return null;
        db.prepare("DELETE FROM history WHERE session=?").run(session);
        db.prepare("DELETE FROM goal_sources WHERE session=?").run(session);
        db.prepare("DELETE FROM session_nudge WHERE session=?").run(session);
        db.prepare("DELETE FROM sessions WHERE session=?").run(session);
        db.prepare("DELETE FROM records WHERE session=?").run(session);
        db.prepare("INSERT INTO changes (session, kind, revision, at) VALUES (?, 'deleted', ?, ?)").run(session, record.revision, now);
        return record;
      });
      if (!record) return false;
      notify(session, record.revision);
      return true;
    },
    /** Records what the harness reports about a session; it is not part of the completion record. */
    reportSession(session, harness, state, now = new Date().toISOString(), context) {
      requireThat(typeof session === "string" && session.length > 0 && session.length <= 200, "Missing session identifier.");
      validateHarness(harness);
      requireThat(SESSION_STATES.includes(state), "Invalid session state.");
      requireThat(context?.directory === undefined || (typeof context.directory === "string" && context.directory.length > 0 &&
        (context.gitRoot == null || (typeof context.gitRoot === "string" && context.gitRoot.length > 0))), "Invalid directory context.");
      const changed = transaction(() => {
        const current = db.prepare(`SELECT s.harness, s.state, c.directory, c.gitRoot FROM sessions s
          LEFT JOIN session_context c ON c.session=s.session WHERE s.session=?`).get(session);
        const harnessChanged = current?.harness !== harness;
        // Archived sticks until the harness reports an unarchive; later turns or tool use do not clear it.
        if (current?.state === "archived" && state !== "archived" && !context?.unarchive) state = "archived";
        const stateChanged = current?.state !== state;
        const gitRoot = context?.gitRoot ?? null;
        const contextChanged = context?.directory && (context.directory !== current?.directory || gitRoot !== current?.gitRoot);
        if (harnessChanged || stateChanged) {
          db.prepare(`INSERT INTO sessions VALUES (?, ?, ?, ?) ON CONFLICT(session) DO UPDATE
            SET harness=excluded.harness, state=excluded.state, at=excluded.at`).run(session, harness, state, now);
        }
        const parentChanged = storeParent(session, context?.parent, now);
        if (!harnessChanged && !stateChanged && !contextChanged && !parentChanged) return false;
        if (contextChanged) {
          db.prepare(`INSERT INTO session_context (session, directory, gitRoot, at) VALUES (?, ?, ?, ?)
            ON CONFLICT(session) DO UPDATE SET directory=excluded.directory, gitRoot=excluded.gitRoot, at=excluded.at`)
            .run(session, context.directory, gitRoot, now);
        } else if (harnessChanged && !context?.directory && current?.directory) {
          db.prepare("DELETE FROM session_context WHERE session=?").run(session);
        }
        // Consumers refresh their session views for state and metadata changes alike.
        db.prepare("INSERT INTO changes (session, kind, revision, at) VALUES (?, 'session', NULL, ?)").run(session, now);
        return true;
      });
      return changed;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    apply(session, expected, input, actor, now = new Date().toISOString()) {
      return commit(session, input, actor, now, previous =>
        requireThat(expected === previous.revision, "Record changed. Reload it and retry.", "stale"));
    },
    /** Mirrors a host's complete link snapshot, without racing other writers for a revision. */
    mirrorLinks(session, links, now = new Date().toISOString(), context) {
      if (context) {
        validateHarness(context.harness);
        requireThat(SESSION_STATES.includes(context.state), "Invalid session state.");
      }
      const record = commit(session, { op: "mirror-links", links, reason: "Mirrored the session's attached links." }, "host", now, undefined, () => {
        if (context) db.prepare("INSERT OR IGNORE INTO sessions VALUES (?, ?, ?, ?)").run(session, context.harness, context.state, now);
      });
      if (context?.parent != null && read(session)) {
        const changed = transaction(() => {
          db.prepare("INSERT OR IGNORE INTO sessions VALUES (?, ?, ?, ?)").run(session, context.harness, context.state, now);
          if (!storeParent(session, context.parent, now)) return false;
          db.prepare("INSERT INTO changes (session, kind, revision, at) VALUES (?, 'session', NULL, ?)").run(session, now);
          return true;
        });
        if (changed) notify(session, record.revision);
      }
      return record;
    },
    /** The session's "no record needed" mark, or null. */
    noRecord(session) {
      const row = db.prepare("SELECT actor, reason, at FROM session_no_record WHERE session=?").get(session);
      return row ? { ...row } : null;
    },
    /** Sets (with a reason) or clears the "no record needed" mark; a session with a record cannot carry it. */
    setNoRecord(session, actor, reason, now = new Date().toISOString()) {
      requireThat(validSession(session), "Missing session identifier.");
      requireThat(reason === null || (typeof reason === "string" && reason.trim().length > 0 && reason.length <= 500),
        "Give a reason of at most 500 characters.");
      const changed = transaction(() => {
        if (reason === null) {
          if (!db.prepare("DELETE FROM session_no_record WHERE session=?").run(session).changes) return false;
        } else {
          requireThat(!tracked(read(session)), "This session already has a completion record.", "invalid");
          db.prepare(`INSERT INTO session_no_record VALUES (?, ?, ?, ?) ON CONFLICT(session) DO UPDATE
            SET actor=excluded.actor, reason=excluded.reason, at=excluded.at`).run(session, actor, reason.trim(), now);
        }
        db.prepare("INSERT INTO changes (session, kind, revision, at) VALUES (?, 'session', NULL, ?)").run(session, now);
        return true;
      });
      if (changed) notify(session, read(session)?.revision ?? 0);
      return this.noRecord(session);
    },
    /** Records that the overview asked an idle session to re-evaluate and continue its work. */
    recordNudge(session, now = new Date().toISOString()) {
      requireThat(validSession(session) && read(session), "No completion record for this session.", "missing");
      transaction(() => {
        db.prepare("INSERT INTO session_nudge VALUES (?, ?) ON CONFLICT(session) DO UPDATE SET at=excluded.at").run(session, now);
        db.prepare("INSERT INTO changes (session, kind, revision, at) VALUES (?, 'session', NULL, ?)").run(session, now);
      });
      return now;
    },
    /** Seeds a record for a consumer: create-or-merge, keyed by session, without a revision check. */
    seed(session, consumer, input, now = new Date().toISOString()) {
      const { harness, ...recordInput } = input ?? {};
      if (harness !== undefined) validateHarness(harness);
      return commit(session, { reason: `Seeded by ${consumer}`, ...recordInput, op: "seed" }, `consumer:${consumer}`, now, () => {
        if (harness === undefined) return;
        const current = db.prepare("SELECT harness FROM sessions WHERE session=?").get(session);
        requireThat(!current || current.harness === harness, "Seed harness conflicts with the existing session harness.");
        if (current) return;
        db.prepare("INSERT INTO sessions VALUES (?, ?, 'idle', ?)").run(session, harness, now);
        db.prepare("INSERT INTO changes (session, kind, revision, at) VALUES (?, 'session', NULL, ?)").run(session, now);
      });
    },
    summary: (session, now) => {
      const record = read(session);
      return record ? summarize(record, now) : null;
    },
    close: () => db.close(),
  };
}
