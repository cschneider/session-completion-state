import { summarize, requireThat } from "./core.mjs";
import { stopPolicy } from "./stop.mjs";

const object = { type: "object" };
const string = { type: "string" };
const strings = { type: "array", items: string };
const operations = ["status", "group", "source", "criterion", "wait", "recheck", "withdraw", "retire", "move", "verdict", "outcome", "reopen"];
const reference = { ...object, required: ["source", "anchor"], additionalProperties: false,
  properties: { source: string, anchor: string, revision: string } };

export function adapter(store, sessionId, notify) {
  function verify(id) {
    requireThat(id && id === sessionId(), "The request does not belong to this session.", "session");
    return id;
  }
  function snapshot(id) {
    const record = store.read(verify(id));
    return record ? { record, summary: summarize(record) } : { record: null, summary: null };
  }
  function update(id, input, actor) {
    if (actor === "agent") requireThat(operations.includes(input?.op), "This operation is not available to the agent.");
    const record = store.apply(verify(id), input.expectedRevision, input, actor);
    return { record, summary: summarize(record) };
  }
  let run = { count: 0, seen: [] };
  const tool = (name, description, parameters, handler) => ({
    name, description, parameters, handler: (args, invocation) => handler(invocation.sessionId, args),
  });
  return {
    snapshot, update,
    history: id => store.history(verify(id)).map(({ record, ...event }) => event),
    subscribe: (id, listener) => store.subscribe((session, revision) => {
      if (session === verify(id)) listener(revision);
    }),
    tools: [
      tool("completion_read", "Read the current session completion record before evaluating progress or declaring success.",
        { ...object, additionalProperties: false }, snapshot),
      tool("completion_update", "Maintain this session's completion record from the user's request and evidence. Use the current expectedRevision (0 before the first write). Report outside decisions with wait and an exact unblock condition; use verdict with the evaluated criterionRevision and evidence. Record the outcome separately.",
        { ...object, required: ["expectedRevision", "op", "reason"], additionalProperties: false, properties: {
          expectedRevision: { type: "integer", minimum: 0 }, op: { ...string, enum: operations }, reason: string,
          id: string, title: string, summary: string, status: string, kind: string, ask: string, url: string,
          referredBy: string, group: { type: ["string", "null"] }, statement: string, check: string,
          refs: { type: "array", items: reference }, target: reference, proposed: { type: "boolean" },
          local: { type: "boolean" }, material: { type: "boolean" },
          next: { ...object, required: ["kind"], additionalProperties: false, properties: {
            kind: { ...string, enum: ["agent", "user", "external"] }, name: string, unblock: string, handoff: string,
          } },
          criterionRevision: { type: "integer", minimum: 1 }, result: string, evidence: string,
          source: string, anchor: string, replacements: strings,
        } }, (id, input) => update(id, input, "agent")),
    ],
    hooks: {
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
