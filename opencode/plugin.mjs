// OpenCode v2 server plugin: the completion tools for OpenCode sessions, with session state.
// OpenCode supplies the host; the store is shared with every other harness on this machine.
import { CompletionError } from "../.github/extensions/completion/core.mjs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { guidanceText, SKILL, SKILL_LINE, START_LINE, sessionApi, skillWarning, TOOL_SPECS } from "../.github/extensions/completion/api.mjs";
import { databasePath } from "../.github/extensions/completion/paths.mjs";
import { openStore } from "../.github/extensions/completion/store.mjs";
import { stopPolicy } from "../.github/extensions/completion/stop.mjs";

export const GUIDE = `Session Completion State is available. Use completion_read and completion_update to keep this session's completion record: what was asked, the criteria that must be true for the work to be done, who acts next, and how the work ended.
- ${START_LINE}
- Keep the status current and record verdicts with evidence.
- Record an outcome only when the criteria support it; a merged change or closed issue alone is not an outcome.
- ${SKILL_LINE}
- If completion_read returns guidance, load and follow those instructions when you maintain the record.
- When the user enables automatic continuation, the session may receive a bounded follow-up after a successful turn. State what remains when you stop.`;
const SESSION = /^ses[\w-]{1,160}$/;
const LIFECYCLE = { "session.archived": "archived", "session.unarchived": "active" };
const DELETED = "session.deleted";
const SUCCEEDED = "session.execution.succeeded";

let shared;

// The packaged plugin sits beside the skills folder; the build defines the release version.
const VERSION = typeof __COMPLETION_VERSION__ === "string" ? __COMPLETION_VERSION__ : null;
const SKILL_DIRECTORY = fileURLToPath(new URL(`../skills/${SKILL}`, import.meta.url));

function open() {
  if (!shared) {
    const store = openStore(databasePath());
    shared = { store, api: sessionApi(store, { setupWarning: skillWarning(SKILL_DIRECTORY, VERSION) }), hosts: new Set() };
  }
  return shared;
}

export function run(state, name, session, args) {
  if (typeof session !== "string" || !SESSION.test(session)) return { error: "Unknown OpenCode session.", code: "session" };
  try {
    const result = name === "completion_read" ? state.api.read(session) : state.api.update(session, args ?? {}, "agent");
    if (state.store.read(session)) state.store.reportSession(session, "opencode", "active");
    return result;
  } catch (error) {
    if (error instanceof CompletionError) return { error: error.message, code: error.code };
    throw error;
  }
}

async function lifecycle(state, host, signal) {
  try {
    for await (const event of host.event.subscribe({ types: [...Object.keys(LIFECYCLE), DELETED, SUCCEEDED], signal })) {
      const session = event.data?.sessionID;
      if (typeof session !== "string" || !SESSION.test(session)) continue;
      if (event.type === DELETED) {
        state.store.deleteRecord(session);
        continue;
      }
      const record = state.store.read(session);
      if (!record) continue;
      if (event.type === SUCCEEDED) {
        state.store.reportSession(session, "opencode", "idle");
        if (record.automatic && !record.outcome) void continueSession(state, host, session, signal).catch(error => {
          if (!signal.aborted) process.emitWarning("Completion could not send an OpenCode continuation: " + error.name);
        });
      } else {
        state.store.reportSession(session, "opencode", LIFECYCLE[event.type]);
      }
    }
  } catch { /* Tool use still reports active sessions without the event stream. */ }
}

export async function continueSession(state, host, sessionID, signal) {
  const options = { signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]) };
  const messages = await host.session.context({ sessionID }, options);
  const idle = messages.at(-1);
  if (idle?.type !== "idle" || idle.outcome !== "succeeded") return;
  const input = messages.findLast(message => message.type === "user" || message.type === "synthetic");
  if (!input) return;
  const seen = input.type === "synthetic" ? input.metadata?.completionContinuation : undefined;
  const run = { count: seen?.length ?? 0, seen: seen ?? [] };
  const session = await host.session.get({ sessionID }, options);
  if (session.id !== sessionID || session.time.archived !== undefined || session.outcome !== "succeeded") return;
  const result = stopPolicy(state.store.read(sessionID), run);
  if (result.kind !== "block") return;
  // The host deduplicates inbox IDs. Multiple plugin instances observing the same idle message
  // can only admit one follow-up, and it won't steer another input already in progress.
  const id = `msg_${createHash("sha256").update(`completion:${sessionID}:${idle.id}`).digest("hex")}`;
  await host.session.synthetic({ sessionID, id, text: result.reason, description: "Completion continuation",
    metadata: { completionContinuation: [...run.seen, result.fingerprint] }, delivery: "queue", resume: true }, options);
}

export default {
  id: "session-completion-state",
  async setup(host) {
    const state = open();
    state.hosts.add(host);
    const events = new AbortController();
    const dispose = () => {
      events.abort();
      state.hosts.delete(host);
      if (!state.hosts.size && shared === state) {
        state.store.close();
        shared = undefined;
      }
    };
    try {
      await host.session.hook("context", event => {
        const guidance = typeof event.sessionID === "string" ? guidanceText(state.store.read(event.sessionID)) : null;
        event.system.push({ type: "text", text: guidance ? `${GUIDE}\n${guidance}` : GUIDE });
      });
      await host.tool.transform(editor => {
        for (const spec of TOOL_SPECS) {
          editor.add({ name: spec.name, description: spec.description, input: spec.parameters,
            execute: async (args, context) => ({ content: JSON.stringify(run(state, spec.name, context.sessionID, args)) }) });
        }
      });
      void lifecycle(state, host, events.signal);
      return dispose;
    } catch (error) {
      dispose();
      throw error;
    }
  },
};
