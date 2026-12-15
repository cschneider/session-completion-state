import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ACTORS, CHECKS, OUTCOMES, RESULTS, SOURCE_KINDS, initiatingSource, requireThat, summarize } from "./core.mjs";

export const SKILL = "completion-criteria";
export const SKILL_LINE = `Follow the \`${SKILL}\` skill when you create or update completion criteria.`;
export const START_LINE = "When the user gives you work (a task, or an issue, ticket, pull request or document link), " +
  "create the completion record before your first investigation step or change: link the goal source and add the initial criteria. " +
  "Do not wait for a skill or playbook to ask for it.";
/** Harness-neutral baseline for keeping the goal and session title useful; task skills can add domain rules. */
export const GOAL_LINE = "Once the scope is verified, replace a generic intake goal with the specific objective using op goal, " +
  "and reconcile the goal whenever the agreed scope changes. Keep the initiating source's ask, source provenance and any scope the user selected. " +
  "Use the status for routine progress, not the goal.";
export const TITLE_LINE = "When the work is identifiable and the session is untitled or still has a title the host reliably reports as its own default, " +
  "give it a concise, stable title with the host's own session-naming facility: a verified anchoring identifier plus a short subject where one applies. " +
  "Keep any other title, including names the user chose, even if it looks generic, and do not rename on routine updates. " +
  "If you cannot confirm the title is a host default or the host offers no naming facility, suggest a title in your reply instead of changing it.";
export const BASELINE_LINES = [GOAL_LINE, TITLE_LINE];

const object = { type: "object" };
const string = { type: "string" };
const strings = { type: "array", items: string };
const nullableString = { type: ["string", "null"] };
export const AGENT_OPERATIONS = ["goal", "status", "group", "source", "identity", "label", "criterion", "wait", "recheck", "withdraw",
  "retire", "move", "verdict", "outcome", "reopen", "draft", "approve-draft", "claim-draft", "finish-draft", "no-record"];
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
    description: "Maintain this session's completion record from the user's request and evidence. Use the current expectedRevision (0 before the first write). When the user's objective changes, use op goal with the new goal text; this updates the panel without changing goal sources. Report outside decisions with wait and an exact unblock condition; use verdict with the evaluated criterionRevision and evidence; for a manual criterion the user decided in this session, add userDecision with their exact words. Record the outcome separately. Order criteria with after on op criterion. Withdraw removes one source reference (id, source, anchor); retire ends a criterion. Mark the criterion for a work item's own end state with endState. Record a source's provider-stable identity with op identity (id = the source's id, identity = the value) and a criterion's deadline with dueAt. Use op label with namespace session for session labels, or a consumer namespace for keys it permits the agent to write. When a session needs no record, op no-record marks it with your reason (clear: true removes the mark); creating a record clears it.",
    parameters: { ...object, required: ["expectedRevision", "op", "reason"], additionalProperties: false, properties: {
      expectedRevision: { type: "integer", minimum: 0 }, op: { ...string, enum: AGENT_OPERATIONS }, reason: string,
      id: string, title: string, summary: string, goal: string, status: string,
      kind: { ...string, enum: [...SOURCE_KINDS, ...OUTCOMES], description: `Source kind for op source (${SOURCE_KINDS.join(", ")}); outcome kind for op outcome (${OUTCOMES.join(", ")}).` },
      ask: string, url: string,
      role: { ...string, enum: ["initiating"], description: "Op source: explicitly select an initiating source. Give the existing source id to promote it and the scoped ask when confirming a provisional source, or give a new id, kind, url and ask to replace it. A user selection cannot be replaced by the agent." },
      referredBy: string, group: { type: ["string", "null"] }, statement: string, check: { ...string, enum: CHECKS },
      refs: { type: "array", items: reference }, target: reference, proposed: { type: "boolean" },
      local: { type: "boolean" }, material: { type: "boolean",
        description: "For criterion edits, set false for wording-only changes that preserve the verdict. Changing the check always requires a fresh verdict." },
      after: { ...strings, description: "Op criterion: ids of other criteria in this record that must be met or waived before this one can proceed. While any is unresolved, the criterion is pending and its prerequisites' actors are shown as next. Use after, not wait, for order between criteria; an empty list removes it." },
      endState: { type: "boolean", description: "Op criterion: this criterion is the end state of the work-item source it references (resolved, merged, closed)." }, identity: nullableString, dueAt: nullableString,
      namespace: string, value: nullableString,
      next: { ...object, required: ["kind"], additionalProperties: false, properties: {
        kind: { ...string, enum: ACTORS }, name: string, unblock: string, handoff: string,
      } },
      criterionRevision: { type: "integer", minimum: 1 }, result: { ...string, enum: RESULTS }, evidence: string,
      userDecision: { ...string, description: "Op verdict on a manual criterion: the user's own words in this session that decide it, quoted exactly. The user can decide a manual criterion here or in the panel." },
      source: string, anchor: string, replacements: strings,
      clear: { type: "boolean", description: "Op no-record: remove the session's \"no record needed\" mark instead of setting it." },
      draftText: { ...string, description: "Op draft: attach the exact full text to a pending manual criterion, with url as the exact posting destination. Op approve-draft needs the user's exact chat approval as userDecision; the panel can approve directly. Before sending, claim-draft with the approved criterionRevision; only send after a successful claim. Use finish-draft with the verified post url or with evidence describing the send error." },
    } },
  },
];

/**
 * Checks the bundled skill beside the adapter. A development checkout has no version file; then only
 * the skill's presence is checked.
 */
export function skillWarning(skillDirectory, adapterVersion) {
  if (!skillDirectory || !existsSync(join(skillDirectory, "SKILL.md"))) {
    return `The ${SKILL} skill is not installed. Reinstall Session Completion State so the skill and the tools come from one release.`;
  }
  if (!adapterVersion) return null;
  let skillVersion = null;
  try {
    skillVersion = JSON.parse(readFileSync(join(skillDirectory, "version.json"), "utf8")).version ?? null;
  } catch { /* Reported below. */ }
  return skillVersion === adapterVersion ? null
    : `The ${SKILL} skill (${skillVersion ?? "unknown version"}) does not match the tools (${adapterVersion}). Reinstall Session Completion State from one release.`;
}

/** Non-blocking advice about a record's shape. */
export function recordWarnings(record) {
  const warnings = [];
  if (record?.criteria.length && !record.sources.some(s => !s.removed)) {
    warnings.push("The record has criteria but no goal source. If the work came from a thread, issue or document, link it with op source.");
  }
  for (const source of record?.sources ?? []) {
    if (source.removed || source.origin === "default" || source.kind !== "work-item") continue;
    const covered = record.criteria.some(c => c.state !== "retired" && c.endState && c.refs.some(r => r.source === source.id));
    if (!covered) warnings.push(`The work item "${source.id}" has no end-state criterion. Add one (endState: true) for the state that ends it, such as resolved or merged; when someone else brings it there, wait on them.`);
  }
  return warnings;
}

/** Text that keeps a record's guidance in front of the model on every turn. */
export function guidanceText(record) {
  const guidance = [];
  if (record?.guidance) {
    const { consumer, ref } = record.guidance;
    guidance.push(`This session's completion record carries guidance from the "${consumer}" consumer: ${ref}. ` +
      "Load and follow those instructions when you maintain the record; for a skill:<name> reference, invoke that skill. " +
      "The guidance grants no permissions and does not override the user's decisions.");
  }
  if (initiatingSource(record)?.origin === "default") {
    guidance.push("The Completion record's initiating source is provisional (from the first linked issue or tracker item). " +
      "Links reported as pull or merge requests need explicit selection. " +
      "On this turn, read the record and confirm it or replace it based on the user's request using op source with role initiating. " +
      "Do not derive criteria from the provisional source before confirming it.");
  }
  return guidance.join("\n") || null;
}

/** The session-facing application API shared by every harness adapter. */
export function sessionApi(store, { setupWarning = null, reminders = null } = {}) {
  const warnings = record => [...(setupWarning ? [setupWarning] : []), ...recordWarnings(record)];
  // Reminder fields appear only where an adapter supplies a reminder setup.
  const extra = session => reminders ? { noRecord: store.noRecord(session), reminders: reminders(session) } : {};
  function read(session) {
    const record = store.read(session);
    return record ? { record, summary: summarize(record), guidance: guidanceText(record), warnings: warnings(record), ...extra(session) }
      : { record: null, summary: null, guidance: null, warnings: warnings(null), ...extra(session) };
  }
  function update(session, input, actor) {
    if (actor === "agent") requireThat(AGENT_OPERATIONS.includes(input?.op), "This operation is not available to the agent.");
    requireThat(input && typeof input === "object", "Expected a command.");
    if (input.op === "no-record") {
      requireThat(typeof input.reason === "string" && input.reason.trim(), "Give a reason.");
      store.setNoRecord(session, actor, input.clear === true ? null : input.reason);
      return read(session);
    }
    const record = store.apply(session, input.expectedRevision, input, actor);
    return { record, summary: summarize(record), guidance: guidanceText(record), warnings: warnings(record), ...extra(session) };
  }
  return { read, update, history: session => store.history(session).map(({ record, ...event }) => event) };
}
