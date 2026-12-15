// OpenCode v2 server plugin: the completion tools for OpenCode sessions, with session state.
// OpenCode supplies the host; the store is shared with every other harness on this machine.
import { CompletionError, tracked } from "../.github/extensions/completion/core.mjs";
import { fileURLToPath } from "node:url";
import { GOAL_LINE, guidanceText, SKILL, TITLE_LINE, SKILL_LINE, START_LINE, sessionApi, skillWarning, TOOL_SPECS } from "../.github/extensions/completion/api.mjs";
import { databasePath } from "../.github/extensions/completion/paths.mjs";
import { openStore } from "../.github/extensions/completion/store.mjs";
import { extraSkill, loadReminderSettings, reminderContext, setupLine, skillFolders } from "../.github/extensions/completion/reminders.mjs";
import { continueSession, remindSession } from "./continuation.mjs";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export { continueSession, remindSession };

export const GUIDE = `Session Completion State is available. Use completion_read and completion_update to keep this session's completion record: what was asked, the criteria that must be true for the work to be done, who acts next, and how the work ended.
- ${START_LINE}
- Keep the status current and record verdicts with evidence.
- ${GOAL_LINE}
- ${TITLE_LINE}
- Record an outcome only when the criteria support it; a merged change or closed issue alone is not an outcome.
- ${SKILL_LINE}
- If completion_read returns guidance, load and follow those instructions when you maintain the record.
- When the user enables automatic continuation, the session may receive a bounded follow-up after a successful turn or as soon as they enable it. State what remains when you stop.`;
const SESSION = /^ses[\w-]{1,160}$/;
const LIFECYCLE = { "session.archived": "archived", "session.unarchived": "active" };
const DELETED = "session.deleted";
const SUCCEEDED = "session.execution.succeeded";
const STARTED = "session.execution.started";

let shared;

// The packaged plugin sits beside the skills folder; the build defines the release version.
const VERSION = typeof __COMPLETION_VERSION__ === "string" ? __COMPLETION_VERSION__ : null;
const SKILL_DIRECTORY = fileURLToPath(new URL(`../skills/${SKILL}`, import.meta.url));

// Skills from installed OpenChamber extensions count as installed for the reminder skill check.
function extensionSkillFolders(home = homedir()) {
  const root = join(home, ".config", "openchamber", "extensions");
  try {
    return readdirSync(root).flatMap(name => [join(root, name, "skills"), join(root, name, "harness", "openchamber", "skills")])
      .filter(folder => existsSync(folder));
  } catch {
    return [];
  }
}

export function reminderSetup(settings, folders) {
  const { skill, warning } = extraSkill(settings, folders);
  return { settings, skill, line: setupLine(settings, skill, warning ?? settings.warning) };
}

function open() {
  if (!shared) {
    const store = openStore(databasePath());
    const reminders = reminderSetup(loadReminderSettings(),
      skillFolders({ directory: process.cwd(), extra: extensionSkillFolders() }));
    shared = { store, reminders: reminders.settings, reminderSkill: reminders.skill, touched: new Set(), hosts: new Set(),
      api: sessionApi(store, { setupWarning: skillWarning(SKILL_DIRECTORY, VERSION), reminders: () => reminders.line }) };
  }
  return shared;
}

export function run(state, name, session, args) {
  if (typeof session !== "string" || !SESSION.test(session)) return { error: "Unknown OpenCode session.", code: "session" };
  try {
    state.touched?.add(session);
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
    for await (const event of host.event.subscribe({ types: [...Object.keys(LIFECYCLE), DELETED, SUCCEEDED, STARTED], signal })) {
      const session = event.data?.sessionID;
      if (typeof session !== "string" || !SESSION.test(session)) continue;
      if (event.type === DELETED) {
        state.touched.delete(session);
        state.store.deleteRecord(session);
        continue;
      }
      if (event.type === STARTED) {
        state.touched.delete(session);
        continue;
      }
      const record = state.store.read(session);
      if (event.type === SUCCEEDED && state.reminders.enabled && !(record?.automatic && !record.outcome)) {
        const touched = state.touched.has(session);
        state.touched.delete(session);
        void remindSession(state, host, session, touched, signal).catch(error => {
          if (!signal.aborted) process.emitWarning("Completion could not send an OpenCode reminder: " + error.name);
        });
      }
      if (!record) continue;
      if (event.type === SUCCEEDED) {
        state.store.reportSession(session, "opencode", "idle");
        if (record.automatic && !record.outcome) void continueSession(state, host, session, signal).catch(error => {
          if (!signal.aborted) process.emitWarning("Completion could not send an OpenCode continuation: " + error.name);
        });
      } else {
        state.store.reportSession(session, "opencode", LIFECYCLE[event.type], undefined,
          event.type === "session.unarchived" ? { unarchive: true } : undefined);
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
      await host.session.hook("context", event => {
        const { sessionID } = event;
        const record = typeof sessionID === "string" && SESSION.test(sessionID) ? state.store.read(sessionID) : null;
        if (record) state.store.reportSession(sessionID, "opencode", "active");
        const guidance = guidanceText(record);
        const reminder = state.reminders.enabled && typeof sessionID === "string" && SESSION.test(sessionID)
          ? reminderContext(tracked(record) ? record : null, state.store.noRecord(sessionID), state.reminderSkill) : null;
        event.system.push({ type: "text", text: [GUIDE, guidance, reminder].filter(Boolean).join("\n") });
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
