import { requireThat, summarize } from "./core.mjs";

const object = { type: "object" };
const string = { type: "string" };
const strings = { type: "array", items: string };
const nullableString = { type: ["string", "null"] };
export const AGENT_OPERATIONS = ["status", "group", "source", "identity", "label", "criterion", "wait", "recheck", "withdraw",
  "retire", "move", "verdict", "outcome", "reopen"];
const reference = { ...object, required: ["source", "anchor"], additionalProperties: false,
  properties: { source: string, anchor: string, revision: string } };

export const TOOL_SPECS = [
  {
    name: "completion_read",
    description: "Read the current session completion record before evaluating progress or declaring success. If it carries guidance, follow those instructions when you maintain the record.",
    parameters: { ...object, properties: {}, additionalProperties: false },
  },
  {
    name: "completion_update",
    description: "Maintain this session's completion record from the user's request and evidence. Use the current expectedRevision (0 before the first write). Report outside decisions with wait and an exact unblock condition; use verdict with the evaluated criterionRevision and evidence. Record the outcome separately. Record a source's provider-stable identity with identity, a criterion's deadline with dueAt, and consumer labels with label where the record's namespaces allow it.",
    parameters: { ...object, required: ["expectedRevision", "op", "reason"], additionalProperties: false, properties: {
      expectedRevision: { type: "integer", minimum: 0 }, op: { ...string, enum: AGENT_OPERATIONS }, reason: string,
      id: string, title: string, summary: string, status: string, kind: string, ask: string, url: string,
      referredBy: string, group: { type: ["string", "null"] }, statement: string, check: string,
      refs: { type: "array", items: reference }, target: reference, proposed: { type: "boolean" },
      local: { type: "boolean" }, material: { type: "boolean" }, identity: nullableString, dueAt: nullableString,
      namespace: string, value: nullableString,
      next: { ...object, required: ["kind"], additionalProperties: false, properties: {
        kind: { ...string, enum: ["agent", "user", "external"] }, name: string, unblock: string, handoff: string,
      } },
      criterionRevision: { type: "integer", minimum: 1 }, result: string, evidence: string,
      source: string, anchor: string, replacements: strings,
    } },
  },
];

/** Text that keeps a record's guidance in front of the model on every turn. */
export function guidanceText(record) {
  if (!record?.guidance) return null;
  const { consumer, ref } = record.guidance;
  return `This session's completion record carries guidance from the "${consumer}" consumer: ${ref}. ` +
    "Load and follow those instructions when you maintain the record; for a skill:<name> reference, invoke that skill. " +
    "The guidance grants no permissions and does not override the user's decisions.";
}

/** The session-facing application API shared by every harness adapter. */
export function sessionApi(store) {
  function read(session) {
    const record = store.read(session);
    return record ? { record, summary: summarize(record), guidance: guidanceText(record) }
      : { record: null, summary: null, guidance: null };
  }
  function update(session, input, actor) {
    if (actor === "agent") requireThat(AGENT_OPERATIONS.includes(input?.op), "This operation is not available to the agent.");
    requireThat(input && typeof input === "object", "Expected a command.");
    const record = store.apply(session, input.expectedRevision, input, actor);
    return { record, summary: summarize(record), guidance: guidanceText(record) };
  }
  return { read, update, history: session => store.history(session).map(({ record, ...event }) => event) };
}
