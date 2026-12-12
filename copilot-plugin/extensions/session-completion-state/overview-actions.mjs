import { execFile } from "node:child_process";
import { lstatSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { CompletionError, requireThat } from "./core.mjs";
import { classify, NUDGE_PROMPT, ownRecords } from "./overview.mjs";
import { isSessionUuid } from "./session-id.mjs";

const run = promisify(execFile);

async function openInApp(url) {
  const command = {
    darwin: ["open", url],
    linux: ["xdg-open", url],
    win32: ["rundll32.exe", "url.dll,FileProtocolHandler", url],
  }[process.platform];
  if (!command) throw new Error("No URL opener for this platform.");
  const [file, ...args] = command;
  await run(file, args, { timeout: 10_000 });
}

export function copilotSessionExists(session, env = process.env, home = homedir()) {
  if (!isSessionUuid(session)) return true;
  const state = join(env.COPILOT_HOME || join(home, ".copilot"), "session-state");
  try {
    // Even a partial session directory counts as present; workspace.yaml need not exist yet.
    lstatSync(join(state, session));
    return true;
  } catch (error) {
    if (error.code !== "ENOENT") return true;
  }
  // A missing or unavailable state root cannot tell us that a particular session was deleted.
  try {
    return !statSync(state).isDirectory();
  } catch {
    return true;
  }
}

function sessionInput(input) {
  requireThat(isSessionUuid(input?.session) && Object.keys(input).length === 1,
    "Expected only a UUID session ID.");
  return input.session;
}

const NUDGE_UNAVAILABLE = "Copilot can message other sessions only when experimental session management is turned on for them.";

function nudgeInput(input) {
  requireThat(input && typeof input === "object" && Object.keys(input).length === 1 && Array.isArray(input.sessions) &&
    input.sessions.length > 0 && input.sessions.length <= 500 && input.sessions.every(isSessionUuid),
  "Expected only a list of UUID session IDs.");
  return [...new Set(input.sessions)];
}

/** `management` returns Copilot's experimental session-management RPCs, or null where the host has none. */
export function overviewActions(store, open = openInApp, sessionExists = copilotSessionExists, management = () => null) {
  // Live, opted-in peers; the overview's own session is not among them.
  async function peers() {
    const rpc = management();
    if (!rpc?.list || !rpc?.message) return null;
    try {
      const { sessions } = await rpc.list({});
      return new Map(sessions.map(peer => [peer.sessionId,
        { idle: peer.state === "idle", archived: false, parent: peer.parentSessionId ?? null }]));
    } catch {
      return null;
    }
  }
  return {
    read() {
      const records = ownRecords(store.list(), "copilot").map(({ directory, gitRoot, ...record }) => {
        // Keep the full local paths on the server, including in the model-facing read action.
        const repository = (gitRoot || directory)?.split(/[/\\]+/).filter(Boolean).at(-1);
        return { ...record, repository, sessionMissing: !sessionExists(record.session) };
      });
      return { records };
    },
    async open_session(input) {
      const session = sessionInput(input);
      requireThat(sessionExists(session), "This Copilot session is missing and cannot be opened.");
      try {
        await open(`ghapp://sessions/${session}`);
      } catch {
        throw new CompletionError("open_session", "Could not open the session in Copilot Desktop.");
      }
      return { opened: true };
    },
    async sessions() {
      const live = await peers();
      return live ? { sessions: [...live].map(([session, info]) => ({ session, ...info })) } : { unavailable: NUDGE_UNAVAILABLE };
    },
    async nudge(input) {
      const sessions = nudgeInput(input);
      const live = await peers();
      requireThat(live, NUDGE_UNAVAILABLE);
      const nudged = [];
      const skipped = [];
      for (const session of sessions) {
        const view = store.view(session);
        const peer = live.get(session);
        if (view?.harness !== "copilot" || classify(view) !== "needs-agent" || !peer?.idle || peer.parent) {
          skipped.push(session);
          continue;
        }
        try {
          const { accepted } = await management().message({ targetSessionId: session, message: NUDGE_PROMPT });
          if (!accepted) throw new Error("Not accepted.");
          nudged.push({ session, at: store.recordNudge(session) });
        } catch {
          skipped.push(session);
        }
      }
      return { nudged, skipped };
    },
    remove_record(input) {
      const session = sessionInput(input);
      requireThat(store.view(session)?.harness === "copilot", "No Copilot completion record for this session.");
      requireThat(!sessionExists(session), "Only records for missing Copilot sessions can be removed.");
      return { removed: store.deleteRecord(session) };
    },
  };
}
