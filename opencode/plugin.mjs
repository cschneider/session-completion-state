// OpenCode v2 server plugin: the completion tools for OpenCode sessions, with session state.
// OpenCode supplies the host; the store is shared with every other harness on this machine.
import { CompletionError } from "../.github/extensions/completion/core.mjs";
import { fileURLToPath } from "node:url";
import { SKILL, SKILL_LINE, sessionApi, skillWarning, TOOL_SPECS } from "../.github/extensions/completion/api.mjs";
import { databasePath } from "../.github/extensions/completion/paths.mjs";
import { openStore } from "../.github/extensions/completion/store.mjs";

export const GUIDE = `Session Completion State is available. Use completion_read and completion_update to keep this session's completion record: what was asked, the criteria that must be true for the work to be done, who acts next, and how the work ended.
- Derive criteria early from the request and its sources, keep the status current, and record verdicts with evidence.
- Record an outcome only when the criteria support it; a merged change or closed issue alone is not an outcome.
- ${SKILL_LINE}
- If completion_read returns guidance, load and follow those instructions when you maintain the record.
- Automatic continuation is not available in OpenCode; state what remains when you stop.`;
const SESSION = /^ses[\w-]{1,160}$/;
const LIFECYCLE = { "session.archived": "archived", "session.deleted": "archived", "session.unarchived": "active" };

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
    for await (const event of host.event.subscribe({ types: Object.keys(LIFECYCLE), signal })) {
      const session = event.data?.sessionID;
      if (typeof session === "string" && SESSION.test(session) && state.store.read(session)) {
        state.store.reportSession(session, "opencode", LIFECYCLE[event.type]);
      }
    }
  } catch { /* Tool use still reports active sessions without the event stream. */ }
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
      await host.session.hook("context", event => { event.system.push({ type: "text", text: GUIDE }); });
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
