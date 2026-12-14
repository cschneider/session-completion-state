import { requireThat } from "./core.mjs";
import { BASELINE_LINES, guidanceText, sessionApi, SKILL_LINE, START_LINE, TOOL_SPECS } from "./api.mjs";
import { stopPolicy } from "./stop.mjs";

export function adapter(store, sessionId, notify, { setupWarning = null, send = null } = {}) {
  const api = sessionApi(store, { setupWarning });
  let idle = false;
  let directoryContext;
  let reportedState = "active";
  function verify(id) {
    requireThat(id && id === sessionId(), "The request does not belong to this session.", "session");
    return id;
  }
  const snapshot = id => api.read(verify(id));
  function update(id, input, actor) {
    const result = api.update(verify(id), input, actor);
    if (actor !== "user") idle = false;
    report(id, "active");
    if (actor === "user" && input.op === "automatic" && input.enabled === true) start(id);
    return result;
  }
  // Enabling continuation on an idle session sends the first follow-up instead of waiting for a turn.
  function start(id) {
    if (!idle || !send) return;
    const result = stopPolicy(store.read(id), { count: 0, seen: [] });
    if (result.kind !== "block") return;
    idle = false;
    Promise.resolve().then(() => send(result.reason)).catch(() => {
      notify("Completion could not start automatic continuation.");
    });
  }
  // Only sessions that keep a record are reported, so consumers' change feeds stay about records.
  function report(id, state) {
    if (state === "idle") idle = true;
    reportedState = state;
    persistReport(id);
  }
  function persistReport(id) {
    try {
      if (store.read(verify(id))) store.reportSession(id, "copilot", reportedState, undefined, directoryContext);
    } catch (error) {
      process.emitWarning(error instanceof Error ? error : String(error));
    }
  }
  function reportDirectory(id, cwd, gitRoot) {
    if (id !== sessionId() || typeof cwd !== "string" || !cwd) return;
    directoryContext = { directory: cwd, gitRoot: gitRoot || null };
    persistReport(id);
  }
  function context(id, always) {
    if (!id || id !== sessionId()) return undefined;
    idle = false;
    report(id, "active");
    const record = store.read(id);
    if (!record) return { additionalContext: [START_LINE, SKILL_LINE, ...BASELINE_LINES].join("\n") };
    return { additionalContext: [SKILL_LINE, ...BASELINE_LINES, guidanceText(record)].filter(Boolean).join("\n") };
  }
  let run = { count: 0, seen: [] };
  const [readSpec, updateSpec] = TOOL_SPECS;
  const tool = (spec, handler) => ({ ...spec, handler: (args, invocation) => handler(invocation.sessionId, args) });
  return {
    snapshot, update, report, reportDirectory,
    capabilities: { continuation: true, live: true },
    history: id => api.history(verify(id)),
    subscribe: (id, listener) => store.subscribe((session, revision) => {
      if (session === verify(id)) listener(revision);
    }),
    tools: [
      tool(readSpec, id => {
        idle = false;
        return snapshot(id);
      }),
      tool(updateSpec, (id, input) => update(id, input, "agent")),
    ],
    hooks: {
      onSessionStart: input => context(input.sessionId, true),
      onUserPromptSubmitted: input => context(input.sessionId, false),
      onAgentStop(input) {
        if (!input.stopHookActive) run = { count: 0, seen: [] };
        try {
          const result = stopPolicy(snapshot(input.sessionId).record, run);
          if (result.kind === "block") {
            run.count++;
            run.seen.push(result.fingerprint);
            return { decision: "block", reason: result.reason };
          }
          if (result.kind === "limit" || result.kind === "stalled") {
            notify(result.kind === "limit" ? "Completion continuation reached its limit." : "Completion continuation stopped without progress.");
          }
        } catch {
          notify("Completion could not read the record. Automatic continuation stopped.");
        }
        return undefined;
      },
    },
  };
}
