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

export const active = c => c.state !== "retired";
export const unresolved = c => active(c) && (c.recheck || ["open", "blocked"].includes(c.state));
export const eligible = criteria => criteria.some(active) && !criteria.some(unresolved);

export function summarize(record) {
  const pending = record.criteria.filter(unresolved);
  const headline = record.outcome?.kind ?? (pending.some(c => c.next.kind === "user") ? "needs-user"
    : !pending.length || pending.some(c => c.next.kind === "agent") ? "needs-agent" : "waiting-on-others");
  return {
    headline,
    ready: eligible(record.criteria),
    groups: record.groups.map(g => ({ ...g, complete: eligible(record.criteria.filter(c => c.group === g.id)) })),
  };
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
  requireThat(["agent", "user", "external"].includes(value?.kind), "Invalid next actor.");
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
    const anchor = text(r.anchor, "anchor");
    requireThat(!source.include.length || source.include.includes(anchor), "Anchor is outside the source scope.");
    requireThat(!source.exclude.includes(anchor), "Anchor is excluded from the source scope.");
    return { source: source.id, anchor, revision: r.revision ? text(r.revision, "source revision") : null };
  });
  requireThat(new Set(result.map(r => JSON.stringify([r.source, r.anchor]))).size === result.length, "Duplicate source reference.");
  return result;
}

function detach(record, source, keep) {
  for (const criterion of record.criteria.filter(active)) {
    const remaining = criterion.refs.filter(r => r.source !== source || keep(r));
    if (remaining.length === criterion.refs.length) continue;
    criterion.refs = remaining;
    if (!remaining.length && !criterion.local) {
      criterion.state = "retired";
      criterion.recheck = false;
    }
  }
}

export function transition(previous, input, actor, now) {
  requireThat(input && typeof input === "object", "Expected a command.");
  requireThat(actor === "agent" || actor === "user", "Invalid actor.");
  const record = structuredClone(previous);
  const { op } = input;
  const reason = text(input.reason, "change reason");
  const user = actor === "user";
  switch (op) {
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
    case "source": {
      const key = id(input.id);
      requireThat(!record.sources.some(s => s.id === key), "Source identifier already exists.");
      requireThat(["conversation", "work-item", "document"].includes(input.kind), "Invalid source kind.");
      const url = link(input.url);
      requireThat(!record.sources.some(s => s.url === url), "Source already exists or was removed.");
      if (input.referredBy) requireThat(!one(record.sources, input.referredBy).removed, "Referring source was removed.");
      record.sources.push({ id: key, kind: input.kind, url, ask: text(input.ask, "source ask"),
        role: record.sources.length ? "added" : "initiating", referredBy: input.referredBy ?? null,
        include: [], exclude: [], scopeNote: "", removed: false });
      break;
    }
    case "scope":
    case "remove-source": {
      requireThat(user, "Only the user can set scope or remove sources.");
      const source = one(record.sources, input.id);
      requireThat(!source.removed, "Source was removed.");
      if (op === "scope") {
        source.include = list(input.include, "include").map(x => text(x, "included anchor"));
        source.exclude = list(input.exclude, "exclude").map(x => text(x, "excluded anchor"));
        source.scopeNote = text(input.note, "scope note");
      } else source.removed = true;
      detach(record, source.id, r => !source.removed && (!source.include.length || source.include.includes(r.anchor))
        && !source.exclude.includes(r.anchor));
      break;
    }
    case "label": {
      requireThat(user, "Only the user can set consumer labels.");
      const namespace = id(input.namespace);
      const key = id(input.id);
      const value = input.value === null ? null : text(input.value, "label value");
      record.labels ??= [];
      record.labels = record.labels.filter(label => label.namespace !== namespace || label.id !== key);
      if (value !== null) record.labels.push({ namespace, id: key, value });
      break;
    }
    case "criterion": {
      const key = id(input.id);
      const old = record.criteria.find(c => c.id === key);
      requireThat(!old || (active(old) && (user || !old.protected)), "Criterion is retired or protected by a user decision.");
      const statement = text(input.statement, "criterion statement");
      requireThat(["judgment", "manual"].includes(input.check), "Invalid check.");
      const group = input.group === undefined ? old?.group ?? null : input.group === null ? null : one(record.groups, input.group).id;
      const references = refs(input.refs ?? old?.refs ?? [], record.sources);
      const local = input.local ?? old?.local ?? !references.length;
      requireThat(typeof local === "boolean" && (local || references.length), "Criterion requires a source or local ask.");
      requireThat(user || !old?.local || local, "The agent cannot remove a direct request through a criterion edit.");
      const material = Boolean(old && (input.material || statement !== old.statement || input.check !== old.check));
      const state = material ? "open" : old?.state ?? "open";
      const defaultNext = input.check === "manual" ? { kind: "user", unblock: "Record the manual decision." } : { kind: "agent" };
      const assignment = input.next || !old || material ? next(input.next ?? defaultNext, old?.next, now) : old.next;
      const current = { ...old, id: key, group, statement, check: input.check, refs: references, local,
        revision: (old?.revision ?? 0) + (!old || material ? 1 : 0), state,
        recheck: material || (old?.recheck ?? false), next: assignment,
        protected: user || (old?.protected ?? false), verdict: material ? null : old?.verdict ?? null };
      if (old) record.criteria[record.criteria.indexOf(old)] = current;
      else record.criteria.push(current);
      if ((!old || material) && record.outcome?.actor === "agent") record.outcome = null;
      break;
    }
    case "wait":
    case "recheck":
    case "withdraw":
    case "retire":
    case "verdict": {
      const criterion = one(record.criteria, input.id);
      requireThat(active(criterion), "Criterion is retired.");
      requireThat(user || (!criterion.protected || op === "wait" || op === "verdict") &&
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
        const source = one(record.sources, input.source);
        const anchor = text(input.anchor, "withdrawn anchor");
        const remaining = criterion.refs.filter(r => r.source !== source.id || r.anchor !== anchor);
        requireThat(remaining.length < criterion.refs.length, "No matching source reference.");
        criterion.refs = remaining;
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
        requireThat(["met", "waived"].includes(input.result), "Invalid verdict.");
        requireThat(user || (input.result !== "waived" && criterion.check !== "manual"), "This verdict requires a user decision.");
        criterion.verdict = { result: input.result, evidence: text(input.evidence, "evidence"),
          url: input.url ? link(input.url) : null, actor, criterionRevision: criterion.revision, at: now };
        criterion.state = input.result;
        criterion.recheck = false;
        if (user) criterion.protected = true;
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
        criterion.refs = [...criterion.refs.filter(r =>
          (r.source !== target.source || r.anchor !== target.anchor) &&
          (!input.fromSource || r.source !== input.fromSource || r.anchor !== input.fromAnchor)), target];
        if (!input.fromSource) criterion.local = false;
        delete criterion.proposedMove;
      }
      break;
    }
    case "outcome":
      requireThat(record.outcome === null, "Reopen the record before replacing its outcome.");
      requireThat(["completed", "abandoned", "not-ours"].includes(input.kind), "Invalid outcome.");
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
  if (record.outcome?.kind === "completed" && !eligible(record.criteria)) record.outcome = null;
  if (JSON.stringify(record) !== JSON.stringify(previous)) record.revision++;
  return record;
}
