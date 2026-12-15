export class CompletionError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export function requireThat(condition, message, code = "invalid") {
  if (!condition) throw new CompletionError(code, message);
}

export const initial = () => ({
  revision: 0, status: "", outcome: null, automatic: false, groups: [], sources: [], criteria: [],
});

export const SOURCE_KINDS = ["conversation", "work-item", "document"];
export const CHECKS = ["judgment", "manual"];
export const ACTORS = ["agent", "user", "external"];
export const RESULTS = ["met", "waived"];
export const OUTCOMES = ["completed", "abandoned", "not-ours"];
const CHANGE_LINK_KINDS = new Set(["pull", "merge", "change"]);
export const initiatingSource = record => record?.sources.find(s => !s.removed && s.role === "initiating") ?? null;

function oneOf(values, value, field) {
  requireThat(values.includes(value), `Invalid ${field}: use one of ${values.join(", ")}.`);
}

export const active = c => c.state !== "retired";
export const unresolved = c => active(c) && (c.recheck || ["open", "blocked"].includes(c.state));
export const eligible = criteria => criteria.some(active) && !criteria.some(unresolved);
const clock = now => (now === undefined ? Date.now() : Date.parse(now));
// A passed deadline makes an unresolved criterion actionable by the agent; it never settles it.
export const overdue = (c, now) => unresolved(c) && Boolean(c.dueAt) && Date.parse(c.dueAt) <= clock(now);
export const nextKind = (c, now) => (overdue(c, now) ? "agent" : c.next.kind);

/** The unresolved prerequisites a criterion waits for; empty when it can proceed. */
export function waitingFor(record, c) {
  return (c.after ?? []).map(key => record.criteria.find(x => x.id === key)).filter(x => x && unresolved(x));
}
export const pendingOn = (record, c) => unresolved(c) && waitingFor(record, c).length > 0;

/** The criteria at the end of a pending criterion's prerequisite chains: the ones whose actors can act now. */
export function unblockers(record, c) {
  const seen = new Set();
  const result = [];
  const visit = criterion => {
    for (const prerequisite of waitingFor(record, criterion)) {
      if (seen.has(prerequisite.id)) continue;
      seen.add(prerequisite.id);
      if (pendingOn(record, prerequisite)) visit(prerequisite);
      else result.push(prerequisite);
    }
  };
  visit(c);
  return result;
}

/** The unresolved criteria whose next actors owe action now, with pending ones replaced by their chains' ends. */
function acting(record) {
  const result = new Map();
  for (const c of record.criteria.filter(unresolved)) {
    for (const x of pendingOn(record, c) ? unblockers(record, c) : [c]) result.set(x.id, x);
  }
  return [...result.values()];
}

/** Whether a record holds anything the session or user wrote, beyond links the host mirrored. */
export function tracked(record) {
  return Boolean(record && (record.criteria.length || record.status || record.goal || record.outcome
    || record.sources.some(source => source.origin !== "default")));
}

export function summarize(record, now) {
  const pending = record.criteria.filter(unresolved);
  const kinds = new Set(acting(record).map(c => nextKind(c, now)));
  const headline = record.outcome?.kind ?? (kinds.has("user") ? "needs-user"
    : !pending.length || kinds.has("agent") ? "needs-agent" : "waiting-on-others");
  return {
    headline,
    ready: eligible(record.criteria),
    overdue: pending.filter(c => overdue(c, now)).map(c => c.id),
    pending: pending.filter(c => pendingOn(record, c)).map(c => ({ criterion: c.id, after: waitingFor(record, c).map(x => x.id),
      unblockedBy: unblockers(record, c).map(x => ({ criterion: x.id, kind: nextKind(x, now), name: x.next.name })) })),
    groups: record.groups.map(g => ({ ...g, labels: g.labels ?? [],
      complete: eligible(record.criteria.filter(c => c.group === g.id)) })),
  };
}

/** The consumer-facing view of one record; derived on every read, never stored. */
export function view(record, { session, harness = null, sessionState = null, updatedAt = null } = {}, now) {
  const summary = summarize(record, now);
  const pending = record.criteria.filter(unresolved);
  const endStates = new Map();
  for (const criterion of record.criteria) {
    if (!active(criterion) || !criterion.endState) continue;
    const state = RESULTS.includes(criterion.verdict?.result) ? "met" : "open";
    for (const { source } of criterion.refs) {
      // A settled criterion cannot hide another open end-state requirement for the same source.
      if (endStates.get(source) !== "open") endStates.set(source, state);
    }
  }
  const sources = record.sources.map(s => ({ id: s.id, kind: s.kind, url: s.url, identity: s.identity ?? null,
    role: s.role, origin: s.origin ?? null, removed: s.removed, ask: s.ask, endState: endStates.get(s.id) ?? null }));
  return {
    session, harness, sessionState, updatedAt, revision: record.revision, status: record.status,
    goal: record.goal ?? null,
    outcome: record.outcome, headline: summary.headline, ready: summary.ready,
    orphaned: sessionState === "archived" && !record.outcome && pending.length > 0,
    labels: record.labels ?? [], guidance: record.guidance ?? null,
    nextActors: pending.map(c => ({ criterion: c.id, group: c.group, kind: nextKind(c, now), name: c.next.name,
      since: c.next.since, unblock: c.next.unblock, dueAt: c.dueAt ?? null, overdue: overdue(c, now),
      pending: pendingOn(record, c), after: waitingFor(record, c).map(x => x.id),
      unblockedBy: pendingOn(record, c) ? unblockers(record, c).map(x => ({ criterion: x.id, kind: nextKind(x, now),
        name: x.next.name })) : [] })),
    overdue: summary.overdue,
    groups: summary.groups.map(g => ({ id: g.id, title: g.title, summary: g.summary, labels: g.labels,
      complete: g.complete, unresolved: pending.filter(c => c.group === g.id).map(c => c.id) })),
    sources, links: record.links ?? [], defaultSelection: record.defaultSelection ?? null,
    initiatingSource: initiatingSource({ sources }),
  };
}

/** Normalizes a source URL for lookup: lower-case host, no default port, fragment or trailing slash. */
export function normalizeUrl(value) {
  const url = new URL(value);
  url.hash = "";
  if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, "");
  return url.href;
}

function text(value, field, max = 2000) {
  requireThat(typeof value === "string" && value.trim().length > 0 && value.length <= max, `Invalid ${field}.`);
  return value.trim();
}

function id(value) {
  requireThat(typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(value), "Invalid identifier.");
  return value;
}

function list(value, name) {
  requireThat(Array.isArray(value) && value.length <= 100, `Invalid ${name}.`);
  return value;
}

function role(actor) {
  if (["agent", "user", "host"].includes(actor)) return { kind: actor };
  const consumer = typeof actor === "string" ? /^consumer:([a-zA-Z0-9][a-zA-Z0-9_-]{0,79})$/.exec(actor) : null;
  requireThat(consumer, "Invalid actor.");
  return { kind: "consumer", name: consumer[1] };
}

function time(value, field) {
  requireThat(typeof value === "string" && Number.isFinite(Date.parse(value)), `Invalid ${field}.`);
  return new Date(Date.parse(value)).toISOString();
}

// Guidance names locally installed instructions, such as a skill; it is never free text.
function guidanceRef(value) {
  requireThat(typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9:._/-]{0,199}$/.test(value) && !value.includes(".."),
    "Guidance must reference installed instructions, such as skill:name.");
  return value;
}

function setLabel(labels, namespace, key, value) {
  const result = labels.filter(label => label.namespace !== namespace || label.id !== key);
  if (value !== null) result.push({ namespace, id: key, value: text(value, "label value", 500) });
  requireThat(result.length <= 100, "Too many labels.");
  return result;
}

function addSource(record, input, actor, sourceRole = record.sources.length ? "added" : "initiating") {
  const key = id(input.id);
  requireThat(!record.sources.some(s => s.id === key), "Source identifier already exists.");
  oneOf(SOURCE_KINDS, input.kind, "source kind");
  const url = link(input.url);
  requireThat(!record.sources.some(s => s.url === url), "Source already exists or was removed.");
  if (input.referredBy) requireThat(!one(record.sources, input.referredBy).removed, "Referring source was removed.");
  record.sources.push({ id: key, kind: input.kind, url, ask: text(input.ask, "source ask"),
    identity: input.identity ? text(input.identity, "source identity", 500) : null,
    role: sourceRole, ...(sourceRole === "initiating" ? { origin: actor } : {}), referredBy: input.referredBy ?? null,
    removed: false });
}

function clearDefault(record, source) {
  if (source?.origin !== "default") return;
  // Provisional sources cannot have criterion references. Their history still retains the snapshot.
  record.sources = record.sources.filter(item => item !== source);
  record.linkDefaultDismissed = true;
}

function selectSource(record, source, origin) {
  const current = initiatingSource(record);
  requireThat(origin === "user" || current?.origin !== "user" || current === source,
    "Only the user can replace the initiating source they selected.");
  requireThat(!source.removed, "Source was removed.");
  if (current && current !== source) {
    current.role = "added";
    clearDefault(record, current);
  }
  source.role = "initiating";
  if (current !== source || source.origin !== "user") source.origin = origin;
}

function linkedSource(record, item) {
  const source = record.sources.find(s => s.url === item.url);
  if (source) return source;
  let suffix = record.revision;
  while (record.sources.some(s => s.id === `linked-${suffix}`)) suffix++;
  const created = { id: `linked-${suffix}`, url: item.url, kind: "work-item", ask: "", identity: null,
    role: "added", referredBy: null, removed: false };
  record.sources.push(created);
  return created;
}

function mirrorLinks(record, links, now) {
  requireThat(Array.isArray(links), "Expected a session links snapshot.");
  const previous = new Map((record.links ?? []).map(item => [item.url, item]));
  const mirrored = new Map();
  for (const item of links) {
    const url = typeof item?.url === "string" && item.url.length <= 2000 ? safeLink(item.url) : null;
    if (!url || typeof item.kind !== "string" || !item.kind.trim() || mirrored.has(url)) continue;
    const old = previous.get(url);
    mirrored.set(url, { url, kind: item.kind,
      title: typeof item.title === "string" ? item.title : null,
      attachedBy: typeof item.attachedBy === "string" ? item.attachedBy : null,
      firstSeenAt: old?.firstSeenAt ?? now });
  }
  if (mirrored.size || record.links) record.links = [...mirrored.values()];
  const current = initiatingSource(record);
  if (current?.origin === "default" && !mirrored.has(current.url)) clearDefault(record, current);
  if (current || record.linkDefaultDismissed || record.defaultSelection) return;
  const candidate = record.links?.find(item => !CHANGE_LINK_KINDS.has(item.kind));
  if (candidate && !record.sources.some(source => source.url === candidate.url)) {
    selectSource(record, linkedSource(record, candidate), "default");
    record.defaultSelection = { url: candidate.url, at: now, links: record.links.map(({ url, kind }) => ({ url, kind })) };
  }
}

export function safeLink(value) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function link(value) {
  const url = safeLink(text(value, "link"));
  requireThat(url, "Links must use HTTP or HTTPS without credentials.");
  return url;
}

function one(items, key) {
  const item = items.find(row => row.id === id(key));
  requireThat(item, `Unknown identifier: ${key}.`);
  return item;
}

function next(value, previous, now) {
  oneOf(ACTORS, value?.kind, "next actor kind");
  const name = value.kind === "external" ? text(value.name, "external actor", 160) : null;
  return {
    kind: value.kind, name,
    unblock: value.kind === "agent" ? null : text(value.unblock, "unblock condition"),
    handoff: value.handoff ? link(value.handoff) : null,
    since: previous?.kind === value.kind && previous.name === name ? previous.since : now,
  };
}

function refs(value, sources) {
  const result = list(value, "source references").map(r => {
    const source = one(sources, r?.source);
    requireThat(!source.removed, "Cannot reference a removed source.");
    requireThat(source.origin !== "default", "Confirm or replace the provisional source before referencing it.");
    const anchor = text(r.anchor, "anchor");
    return { source: source.id, anchor, revision: r.revision ? text(r.revision, "source revision") : null };
  });
  requireThat(new Set(result.map(r => JSON.stringify([r.source, r.anchor]))).size === result.length, "Duplicate source reference.");
  return result;
}

function referencesWorkItem(record, references) {
  return record.sources.some(s => s.kind === "work-item" && references.some(r => r.source === s.id));
}

function setReferences(record, criterion, references) {
  criterion.refs = references;
  if (criterion.endState && !referencesWorkItem(record, references)) criterion.endState = false;
}

function detach(record, source, keep) {
  for (const criterion of record.criteria.filter(active)) {
    const remaining = criterion.refs.filter(r => r.source !== source || keep(r));
    if (remaining.length === criterion.refs.length) continue;
    setReferences(record, criterion, remaining);
    if (!remaining.length && !criterion.local) {
      criterion.state = "retired";
      criterion.recheck = false;
    }
  }
}

const sessionLabelNamespace = "session";

function findCycle(record, start) {
  const path = [];
  const visit = key => {
    if (path.includes(key)) return [...path.slice(path.indexOf(key)), key];
    path.push(key);
    for (const next of record.criteria.find(c => c.id === key)?.after ?? []) {
      const cycle = visit(next);
      if (cycle) return cycle;
    }
    path.pop();
    return null;
  };
  return visit(start);
}

// Records written before sources lost their scope keep it on disk until their next write.
function normalize(record) {
  for (const source of record.sources) {
    delete source.include;
    delete source.exclude;
    delete source.scopeNote;
  }
  return record;
}

export function transition(stored, input, actor, now) {
  requireThat(input && typeof input === "object", "Expected a command.");
  const who = role(actor);
  const previous = normalize(structuredClone(stored));
  const record = structuredClone(previous);
  const { op } = input;
  const reason = text(input.reason, "change reason");
  const user = who.kind === "user";
  requireThat(who.kind !== "host" || op === "mirror-links", "The host can only mirror session links.");
  requireThat(who.kind !== "consumer" || ["seed", "label"].includes(op),
    "A consumer can only seed a record and set its own labels.");
  switch (op) {
    case "seed": {
      requireThat(who.kind === "consumer", "Only a consumer can seed a record.");
      const namespace = who.name;
      requireThat(namespace !== sessionLabelNamespace || Object.hasOwn(record.namespaces ?? {}, namespace),
        "This namespace is reserved for session labels.");
      record.namespaces ??= {};
      record.namespaces[namespace] = { writable: input.writable === undefined
        ? record.namespaces[namespace]?.writable ?? [] : [...new Set(list(input.writable, "writable keys").map(id))].sort() };
      if (input.labels !== undefined) {
        requireThat(input.labels && typeof input.labels === "object" && !Array.isArray(input.labels), "Invalid labels.");
        for (const [key, value] of Object.entries(input.labels)) {
          record.labels = setLabel(record.labels ?? [], namespace, id(key), value);
        }
      }
      if (input.guidance !== undefined) {
        requireThat(!record.guidance || record.guidance.consumer === namespace, "Another consumer set this record's guidance.");
        record.guidance = input.guidance === null ? null : { consumer: namespace, ref: guidanceRef(input.guidance) };
      }
      // The initiating source is set only once; a session that already recorded sources keeps them.
      if (input.source !== undefined && !record.sources.length) addSource(record, { id: "initiating", ...input.source }, actor);
      break;
    }
    case "goal":
      record.goal = text(input.goal, "goal");
      break;
    case "status":
      record.status = text(input.status, "status");
      break;
    case "automatic":
      requireThat(user && typeof input.enabled === "boolean", "Only the user can change continuation.");
      record.automatic = input.enabled;
      break;
    case "group": {
      const key = id(input.id);
      const group = { id: key, title: text(input.title, "group title", 160),
        summary: input.summary ? text(input.summary, "group summary") : "" };
      const index = record.groups.findIndex(g => g.id === key);
      if (index < 0) record.groups.push(group);
      else record.groups[index] = group;
      break;
    }
    case "mirror-links":
      requireThat(who.kind === "host", "Only the host can mirror session links.");
      mirrorLinks(record, input.links, now);
      break;
    case "use-linked-goal": {
      requireThat(user, "Only the user can select a mirrored link in the panel.");
      const item = record.links?.find(item => item.url === input.url);
      requireThat(item, "The link is no longer attached to this session.");
      const source = linkedSource(record, item);
      source.removed = false;
      selectSource(record, source, "user");
      break;
    }
    case "source": {
      if (input.role === undefined) {
        addSource(record, input, actor);
        break;
      }
      oneOf(["initiating"], input.role, "source role");
      const source = record.sources.find(s => s.id === input.id);
      if (!source) {
        addSource(record, input, actor, "added");
        selectSource(record, record.sources.at(-1), actor);
        break;
      }
      requireThat(input.url === undefined || link(input.url) === source.url, "Use a different id to select a different URL.");
      requireThat(input.kind === undefined || input.kind === source.kind, "The existing source has a different kind.");
      requireThat(source.origin !== "default" || input.ask !== undefined, "Confirm the provisional source with its scoped ask.");
      selectSource(record, source, actor);
      if (input.ask !== undefined) source.ask = text(input.ask, "source ask");
      break;
    }
    case "identity": {
      const source = one(record.sources, input.id ?? input.source);
      requireThat(!source.removed, "Source was removed.");
      source.identity = input.identity === null ? null : text(input.identity, "source identity", 500);
      break;
    }
    case "scope":
      throw new CompletionError("invalid", "Sources have no scope. State what this session takes on in the source's ask, " +
        "and retire a criterion with a reason for an ask that is not this session's work.");
    case "remove-source": {
      requireThat(user, "Only the user can remove sources.");
      const source = one(record.sources, input.id);
      requireThat(!source.removed, "Source was removed.");
      if (source.role === "initiating") record.linkDefaultDismissed = true;
      if (source.origin === "default") clearDefault(record, source);
      else source.removed = true;
      detach(record, source.id, () => false);
      break;
    }
    case "label": {
      const namespace = id(input.namespace);
      const key = id(input.id);
      const writable = record.namespaces?.[namespace]?.writable ?? [];
      const sessionLabel = namespace === sessionLabelNamespace && !Object.hasOwn(record.namespaces ?? {}, namespace);
      requireThat(user || (who.kind === "consumer" && who.name === namespace && !sessionLabel) ||
        (who.kind === "agent" && (sessionLabel || writable.includes(key))),
        "This label is not writable by this actor.");
      const target = input.group ? one(record.groups, input.group) : record;
      target.labels = setLabel(target.labels ?? [], namespace, key, input.value === null ? null : input.value);
      break;
    }
    case "criterion": {
      const key = id(input.id);
      const old = record.criteria.find(c => c.id === key);
      requireThat(!old || (active(old) && (user || !old.protected)), "Criterion is retired or protected by a user decision.");
      const statement = text(input.statement, "criterion statement");
      oneOf(CHECKS, input.check, "check");
      requireThat(!old?.draft || input.check === "manual", "A draft approval requires a manual criterion.");
      const group = input.group === undefined ? old?.group ?? null : input.group === null ? null : one(record.groups, input.group).id;
      const references = refs(input.refs ?? old?.refs ?? [], record.sources);
      const local = input.local ?? old?.local ?? !references.length;
      requireThat(typeof local === "boolean" && (local || references.length), "Criterion requires a source or local ask.");
      requireThat(user || !old?.local || local, "The agent cannot remove a direct request through a criterion edit.");
      const material = Boolean(old && (input.material || input.check !== old.check ||
        (input.material !== false && statement !== old.statement)));
      requireThat(!material || !old?.draft || old.draft.state === "pending", "An approved draft cannot be edited.");
      const state = material ? "open" : old?.state ?? "open";
      const defaultNext = input.check === "manual" ? { kind: "user", unblock: "Record the manual decision." } : { kind: "agent" };
      const assignment = input.next || !old || material ? next(input.next ?? defaultNext, old?.next, now) : old.next;
      const dueAt = input.dueAt === undefined ? old?.dueAt ?? null : input.dueAt === null ? null : time(input.dueAt, "due date");
      const endState = input.endState === undefined ? old?.endState ?? false : input.endState;
      const after = input.after === undefined ? old?.after ?? [] : [...new Set(list(input.after, "after").map(x => {
        const prerequisite = one(record.criteria, x);
        requireThat(prerequisite.id !== key && active(prerequisite), "A prerequisite must be another active criterion.");
        return prerequisite.id;
      }))];
      requireThat(typeof endState === "boolean", "endState must be true or false.");
      requireThat(!endState || referencesWorkItem(record, references),
        "An endState criterion must reference a work-item source.");
      const current = { ...old, id: key, group, statement, check: input.check, refs: references, local,
        revision: (old?.revision ?? 0) + (!old || material ? 1 : 0), state,
        recheck: material || (old?.recheck ?? false), next: assignment, dueAt, endState, after,
        protected: user || (old?.protected ?? false), verdict: material ? null : old?.verdict ?? null };
      if (old) record.criteria[record.criteria.indexOf(old)] = current;
      else record.criteria.push(current);
      const cycle = findCycle(record, key);
      requireThat(!cycle, `Prerequisites would form a cycle: ${cycle?.join(" -> ")}.`);
      break;
    }
    case "draft": {
      const criterion = one(record.criteria, input.id);
      requireThat(active(criterion) && criterion.check === "manual" && unresolved(criterion) &&
        (!criterion.draft || criterion.draft.state === "pending"), "Only a pending manual approval can receive a draft.");
      requireThat(typeof input.draftText === "string" && input.draftText.trim() && input.draftText.length <= 16000,
        "Provide the full draft (up to 16000 characters).");
      const target = link(input.url);
      if (criterion.draft?.target === target && criterion.draft.text === input.draftText) break;
      criterion.draft = { target, text: input.draftText, state: "pending" };
      criterion.revision++;
      criterion.state = "blocked";
      criterion.recheck = false;
      criterion.next = next({ kind: "user", unblock: "Approve the exact draft and destination." }, criterion.next, now);
      break;
    }
    case "approve-draft":
    case "claim-draft":
    case "finish-draft": {
      const criterion = one(record.criteria, input.id);
      const draft = criterion.draft;
      requireThat(active(criterion) && draft && input.criterionRevision === criterion.revision,
        "The draft approval has changed. Review the current draft.", "stale");
      if (op === "approve-draft") {
        const decision = user ? null : text(input.userDecision, "user decision");
        requireThat(draft.state === "pending" && unresolved(criterion), "The draft is no longer awaiting approval.");
        draft.state = "approved";
        draft.approval = { at: now, ...(decision ? { decision } : {}) };
        criterion.next = next({ kind: "agent" }, criterion.next, now);
        criterion.state = "open";
        criterion.protected = true;
      } else if (op === "claim-draft") {
        requireThat(who.kind === "agent" && draft.state === "approved", "The draft is not available to send.");
        draft.state = "sending";
      } else {
        requireThat(who.kind === "agent" && draft.state === "sending", "The draft is not being sent.");
        if (input.url) {
          draft.url = link(input.url);
          draft.state = "posted";
          criterion.verdict = { result: "met", evidence: reason, url: draft.url, actor, criterionRevision: criterion.revision, at: now };
          criterion.state = "met";
        } else {
          draft.error = text(input.evidence, "send error");
          draft.state = "failed";
          criterion.next = next({ kind: "user", unblock: "Decide how to proceed after the send failure." }, criterion.next, now);
          criterion.state = "blocked";
        }
      }
      break;
    }
    case "wait":
    case "recheck":
    case "withdraw":
    case "retire":
    case "verdict": {
      const criterion = one(record.criteria, input.id);
      requireThat(active(criterion), "Criterion is retired.");
      requireThat(!criterion.draft || op === "wait" || op === "withdraw" || op === "retire" ||
        (op === "verdict" && input.result === "waived" && ["pending", "failed"].includes(criterion.draft.state)),
      "Use the draft approval and delivery operations for this criterion.");
      const decision = op === "verdict" && input.userDecision !== undefined
        ? text(input.userDecision, "user decision") : null;
      requireThat(!decision || criterion.check === "manual", "A user decision applies only to a manual criterion.");
      const decided = user || decision !== null;
      requireThat(decided || (!criterion.protected || op === "wait" || op === "verdict") &&
        criterion.verdict?.actor !== "user", "Criterion is protected by a user decision.");
      if (op === "wait") {
        requireThat(unresolved(criterion), "Only unresolved criteria can wait.");
        criterion.next = next(input.next, criterion.next, now);
        criterion.state = criterion.next.kind === "agent" ? "open" : "blocked";
      } else if (op === "recheck") {
        criterion.revision++;
        criterion.state = "open";
        criterion.recheck = true;
        criterion.verdict = null;
        criterion.next = next(criterion.check === "manual" ? { kind: "user", unblock: "Recheck the evidence and record a manual decision." }
          : { kind: "agent" }, criterion.next, now);
      } else if (op === "withdraw") {
        requireThat(typeof input.source === "string" && typeof input.anchor === "string",
          "withdraw removes one source reference: give source and anchor as well as the criterion id.");
        const source = one(record.sources, input.source);
        const anchor = text(input.anchor, "withdrawn anchor");
        const remaining = criterion.refs.filter(r => r.source !== source.id || r.anchor !== anchor);
        requireThat(remaining.length < criterion.refs.length, "No matching source reference.");
        setReferences(record, criterion, remaining);
        if (!remaining.length && !criterion.local) {
          criterion.state = "retired";
          criterion.recheck = false;
        }
      } else if (op === "retire") {
        const replacements = list(input.replacements ?? [], "replacements").map(key => one(record.criteria, key));
        requireThat(user || !criterion.refs.length || replacements.length, "Withdraw supporting source references or name replacement criteria.");
        requireThat(replacements.every(c => c.id !== criterion.id && active(c)), "Invalid replacement criterion.");
        requireThat(user || criterion.refs.every(ref => replacements.some(c => c.refs.some(r =>
          r.source === ref.source && r.anchor === ref.anchor))), "Replacement criteria must preserve supporting references.");
        criterion.replacements = replacements.map(c => c.id);
        criterion.state = "retired";
        criterion.recheck = false;
      } else {
        requireThat(input.criterionRevision === criterion.revision, "Evidence is for an obsolete criterion revision.", "stale");
        oneOf(RESULTS, input.result, "verdict result");
        requireThat(decided || (input.result !== "waived" && criterion.check !== "manual"), "This verdict requires a user decision.");
        criterion.verdict = { result: input.result, evidence: text(input.evidence, "evidence"),
          url: input.url ? link(input.url) : null, actor, criterionRevision: criterion.revision, at: now,
          ...(decision ? { userDecision: decision } : {}) };
        criterion.state = input.result;
        criterion.recheck = false;
        if (decided) criterion.protected = true;
      }
      break;
    }
    case "move": {
      const criterion = one(record.criteria, input.id);
      requireThat(active(criterion) && (user || !criterion.protected), "Criterion is retired or protected.");
      const target = refs([input.target], record.sources)[0];
      requireThat(user || !input.fromSource, "Only the user can replace an existing source reference.");
      if (input.fromSource) requireThat(criterion.refs.some(r => r.source === input.fromSource &&
        r.anchor === input.fromAnchor), "No matching source reference to move.");
      if (input.proposed) {
        criterion.proposedMove = { target, url: link(input.url) };
      } else {
        criterion.documentedBy = link(input.url);
        setReferences(record, criterion, [...criterion.refs.filter(r =>
          (r.source !== target.source || r.anchor !== target.anchor) &&
          (!input.fromSource || r.source !== input.fromSource || r.anchor !== input.fromAnchor)), target]);
        if (!input.fromSource) criterion.local = false;
        delete criterion.proposedMove;
      }
      break;
    }
    case "outcome":
      requireThat(record.outcome === null, "Reopen the record before replacing its outcome.");
      oneOf(OUTCOMES, input.kind, "outcome kind");
      requireThat(input.kind !== "completed" || eligible(record.criteria), "Unresolved criteria prevent completion.");
      record.outcome = { kind: input.kind, reason, actor, at: now };
      break;
    case "reopen":
      requireThat(record.outcome && (user || record.outcome.actor !== "user"), "No outcome the agent can reopen.");
      record.outcome = null;
      break;
    default:
      throw new CompletionError("invalid", "Unknown operation.");
  }
  // A retired criterion no longer orders other work.
  const retired = new Set(record.criteria.filter(c => !active(c)).map(c => c.id));
  for (const c of record.criteria) if (c.after?.some(key => retired.has(key))) c.after = c.after.filter(key => !retired.has(key));
  if (record.outcome && op !== "outcome") {
    const previouslyUnresolved = new Set(previous.criteria.filter(unresolved).map(c => c.id));
    const newlyUnresolved = record.criteria.some(c => unresolved(c) && !previouslyUnresolved.has(c.id));
    if (newlyUnresolved || (record.outcome.kind === "completed" && !eligible(record.criteria))) record.outcome = null;
  }
  if (JSON.stringify(record) !== JSON.stringify(previous)) record.revision++;
  return record;
}
