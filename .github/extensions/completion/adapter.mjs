import { requireThat } from "./core.mjs";
import { guidanceText, sessionApi, TOOL_SPECS } from "./api.mjs";
import { stopPolicy } from "./stop.mjs";

export function adapter(store, sessionId, notify) {
  const api = sessionApi(store);
  function verify(id) {
    requireThat(id && id === sessionId(), "The request does not belong to this session.", "session");
    return id;
  }
  const snapshot = id => api.read(verify(id));
  const update = (id, input, actor) => api.update(verify(id), input, actor);
  function report(id, state) {
    try {
      store.reportSession(verify(id), "copilot", state);
    } catch (error) {
      process.emitWarning(error instanceof Error ? error : String(error));
    }
  }
  function context(id) {
    if (!id || id !== sessionId()) return undefined;
    report(id, "active");
    const text = guidanceText(store.read(id));
    return text ? { additionalContext: text } : undefined;
  }
  let run = { count: 0, seen: [] };
  const [readSpec, updateSpec] = TOOL_SPECS;
  const tool = (spec, handler) => ({ ...spec, handler: (args, invocation) => handler(invocation.sessionId, args) });
  return {
    snapshot, update, report,
    capabilities: { continuation: true, live: true },
    history: id => api.history(verify(id)),
    subscribe: (id, listener) => store.subscribe((session, revision) => {
      if (session === verify(id)) listener(revision);
    }),
    tools: [
      tool(readSpec, id => snapshot(id)),
      tool(updateSpec, (id, input) => update(id, input, "agent")),
    ],
    hooks: {
      onSessionStart: input => context(input.sessionId),
      onUserPromptSubmitted: input => context(input.sessionId),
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
