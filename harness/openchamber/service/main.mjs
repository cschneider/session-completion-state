// node_modules/@openchamber/sdk/dist/scrollbar-style.js
var GUEST_SCROLLING_ATTRIBUTE = "data-oc-scrolling";
var GUEST_SCROLLBAR_CSS = `
:root {
  /* Quiet at rest like the app's own thumbs; hover gives a clear grab target. */
  --oc-scrollbar-thumb: color-mix(in srgb, var(--oc-muted, currentColor) 18%, transparent);
  --oc-scrollbar-thumb-hover: color-mix(in srgb, var(--oc-muted, currentColor) 36%, transparent);
  scrollbar-gutter: stable;
}
* {
  scrollbar-width: thin;
  scrollbar-color: transparent transparent;
}
:hover, [${GUEST_SCROLLING_ATTRIBUTE}] {
  scrollbar-color: var(--oc-scrollbar-thumb) transparent;
}
/* Chromium's standard scrollbar properties otherwise override its pseudo-elements. */
@supports selector(::-webkit-scrollbar) {
  *, :hover, [${GUEST_SCROLLING_ATTRIBUTE}] { scrollbar-width: auto; scrollbar-color: auto; }
  ::-webkit-scrollbar { width: 6px; height: 6px; background: transparent; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb {
    background: transparent;
    border-radius: 999px;
    min-width: 24px;
    min-height: 24px;
  }
  :hover::-webkit-scrollbar-thumb, [${GUEST_SCROLLING_ATTRIBUTE}]::-webkit-scrollbar-thumb { background: var(--oc-scrollbar-thumb); }
  ::-webkit-scrollbar-thumb:hover { background: var(--oc-scrollbar-thumb-hover); }
  ::-webkit-scrollbar-corner { background: transparent; }
  ::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
}
@media (forced-colors: active) {
  *, :hover, [${GUEST_SCROLLING_ATTRIBUTE}] { scrollbar-color: auto; }
  ::-webkit-scrollbar-thumb, ::-webkit-scrollbar-thumb:hover { background: CanvasText; }
}
`;
function installGuestScrollbarActivity(doc) {
  const root = doc.documentElement;
  if (root.hasAttribute("data-oc-scrollbar-activity"))
    return;
  root.setAttribute("data-oc-scrollbar-activity", "");
  const timers = /* @__PURE__ */ new WeakMap();
  doc.addEventListener("scroll", (event) => {
    const target = event.target === doc ? root : event.target;
    if (!(target instanceof Element))
      return;
    if (!target.hasAttribute("data-oc-scrolling"))
      target.setAttribute("data-oc-scrolling", "");
    const pending = timers.get(target);
    if (pending !== void 0)
      clearTimeout(pending);
    timers.set(target, setTimeout(() => {
      timers.delete(target);
      target.removeAttribute("data-oc-scrolling");
    }, 1e3));
  }, { capture: true, passive: true });
}
var GUEST_SCROLLBAR_SCRIPT = `(${installGuestScrollbarActivity.toString()})(document);`;

// node_modules/@openchamber/sdk/dist/manifest.js
var GUEST_PROVIDER_LOGO_BYTES_MAX = 1024 * 1024;
var TRACKER_URL_TOKENS = ["{id}", "{segment}", "{segments+}"];
var TRACKER_URL_TOKEN_SET = new Set(TRACKER_URL_TOKENS);

// node_modules/@openchamber/sdk/dist/session-events.js
var GUEST_SESSION_EVENT_TYPES = [
  "turn-finished",
  "turn-failed",
  "permission-asked",
  "question-asked",
  "turn-started",
  "session-created",
  "session-archived",
  "session-deleted"
];
var SESSION_EVENTS_PATH = "/session-events";
var SESSION_EVENTS_WIRE_VERSION = 1;
var SESSION_EVENTS_IDLE_MS = 10 * 6e4;
var EVENT_TYPES = new Set(GUEST_SESSION_EVENT_TYPES);
var isGuestSessionEventType = (value) => EVENT_TYPES.has(value);
var readSessionEventRequest = (body) => {
  let wire;
  try {
    const parsed = JSON.parse(body);
    if (Object(parsed) !== parsed || parsed === null)
      return null;
    wire = parsed;
  } catch {
    return null;
  }
  const { v, requestId, event, content } = wire;
  if (v !== SESSION_EVENTS_WIRE_VERSION)
    return null;
  if (String(requestId) !== requestId || requestId.length === 0)
    return null;
  if (Object(event) !== event || event === void 0)
    return null;
  const { id: id2, type, at, session, project, linked, permission, question } = event;
  if (String(id2) !== id2 || id2.length === 0)
    return null;
  if (String(type) !== type || !isGuestSessionEventType(type))
    return null;
  if (!Number.isFinite(at))
    return null;
  if (Object(session) !== session || session === void 0)
    return null;
  const sessionId2 = session.id;
  if (String(sessionId2) !== sessionId2 || sessionId2.length === 0)
    return null;
  const parentId = session.parentId;
  if (parentId !== null && (String(parentId) !== parentId || parentId.length === 0))
    return null;
  if (Object(project) !== project || project === void 0)
    return null;
  const directory = project.directory;
  if (directory !== null && (String(directory) !== directory || directory.length === 0))
    return null;
  if (!Array.isArray(linked))
    return null;
  const request = {
    v: SESSION_EVENTS_WIRE_VERSION,
    requestId,
    event: { id: id2, type, at: Number(at), session: { id: sessionId2, parentId }, project: { directory }, linked }
  };
  if (permission !== void 0) {
    if (Object(permission) !== permission)
      return null;
    const permissionRequestId = permission.requestId;
    if (String(permissionRequestId) !== permissionRequestId || permissionRequestId.length === 0)
      return null;
    request.event.permission = { requestId: permissionRequestId };
  }
  if (question !== void 0) {
    if (Object(question) !== question)
      return null;
    const { kind, id: questionId } = question;
    if (kind !== "form" && kind !== "page")
      return null;
    if (String(questionId) !== questionId || questionId.length === 0)
      return null;
    request.event.question = { kind, id: questionId };
  }
  if (content !== void 0) {
    if (Object(content) !== content || content.type !== type)
      return null;
    request.content = content;
  }
  return request;
};

// node_modules/@openchamber/sdk/dist/service-host.js
var SERVICE_HOST_PATH = "/service/call";
var OPENCHAMBER_HOST_CALLBACK_URL_ENV = "OPENCHAMBER_HOST_CALLBACK_URL";
var SERVICE_HOST_TIMEOUT_MS = 3e4;
var SERVICE_SCHEDULE_IDLE_MS = 10 * 6e4;
var MENTIONS_IDLE_MS = 10 * 6e4;
var ServiceHostError = class extends Error {
  code;
  status;
  constructor(message, code, status) {
    super(message);
    this.name = "ServiceHostError";
    this.code = code;
    this.status = status;
  }
};
var createServiceHost = ({ env }) => {
  const call = async (method, input) => {
    const base = env[OPENCHAMBER_HOST_CALLBACK_URL_ENV];
    const token = env.OPENCHAMBER_SERVICE_TOKEN;
    if (!base || !token)
      throw new ServiceHostError("This service was not started by OpenChamber.", "HOST_UNAVAILABLE", 0);
    let response;
    try {
      response = await fetch(`${base.replace(/\/+$/, "")}${SERVICE_HOST_PATH}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ method, input }),
        signal: AbortSignal.timeout(SERVICE_HOST_TIMEOUT_MS)
      });
    } catch {
      throw new ServiceHostError("OpenChamber did not answer.", "HOST_UNAVAILABLE", 0);
    }
    const body = await response.json().catch(() => null);
    if (response.ok && body?.result !== void 0)
      return body.result;
    throw new ServiceHostError(body?.error?.message ?? `OpenChamber answered HTTP ${response.status}.`, body?.error?.code ?? "HOST_UNAVAILABLE", response.status);
  };
  return {
    sessions: {
      start: (input) => call("sessions.start", input),
      send: (sessionId2, prompt) => call("sessions.send", { sessionId: sessionId2, prompt }),
      retry: (sessionId2) => call("sessions.retry", { sessionId: sessionId2 }),
      status: (sessionId2) => call("sessions.status", { sessionId: sessionId2 }),
      lastReply: (sessionId2) => call("sessions.lastReply", { sessionId: sessionId2 }),
      stop: (sessionId2) => call("sessions.stop", { sessionId: sessionId2 }),
      answerPermission: (sessionId2, requestId, answer) => call("sessions.answerPermission", { sessionId: sessionId2, requestId, ...answer }),
      answerForm: (sessionId2, formId, values, message) => call("sessions.answerForm", { sessionId: sessionId2, formId, values, ...message === void 0 ? {} : { message } })
    },
    setInstructions: (directory, text2) => call("instructions.set", { directory, text: text2 }),
    emit: (topic, data) => call("panels.emit", { topic, data }),
    readSettings: () => call("settings.read", {}).then(({ settings }) => settings),
    needsConfiguration: (message) => call("status.set", { needsConfiguration: message }),
    setMark: (target, mark) => call("marks.set", { target, mark })
  };
};

// node_modules/@openchamber/sdk/dist/contract.js
var GUEST_FILE_STAT_KINDS = ["file", "directory", "other", "missing"];
var GUEST_GENERATE_LATE_KEEP_MS = 60 * 6e4;
var HOST_REQUEST_ERROR_CODES = [
  "HOST_UNAVAILABLE",
  "HOST_TIMEOUT",
  "HOST_REJECTED",
  "DISCONNECTED",
  "DISABLED",
  "BAD_PATH",
  "NO_INTEGRATION",
  "NO_SERVICE",
  "SERVICE_FAILED",
  "REQUEST_FAILED",
  "RESPONSE_TOO_LARGE",
  "NO_SESSION",
  "SESSION_BUSY",
  "NOT_GRANTED",
  "NO_DIRECTORY",
  "NOT_FOUND",
  "FILE_TOO_LARGE",
  "DENIED",
  "NO_MODEL",
  "MODEL_FAILED",
  "UNSUPPORTED"
];
var SERVICE_STATUS_VALUES = ["stopped", "starting", "ready", "failed"];
var hostRequestErrorCodeSet = new Set(HOST_REQUEST_ERROR_CODES);
var serviceStatusSet = new Set(SERVICE_STATUS_VALUES);
var fileStatKindSet = new Set(GUEST_FILE_STAT_KINDS);

// node_modules/@openchamber/sdk/dist/service-providers.js
var BROWSER_CONTROL_ACTIONS = [
  "browser.open",
  "browser.snapshot",
  "browser.click",
  "browser.type",
  "browser.select",
  "browser.scroll",
  "browser.back",
  "browser.forward",
  "browser.inspect",
  "browser.capture",
  "browser.resize",
  "browser.close"
];
var BROWSER_PROVIDER_IDLE_MS = 10 * 6e4;
var CONTROL_ACTIONS = new Set(BROWSER_CONTROL_ACTIONS);
var SOURCE_CONTROL_PROVIDER_IDLE_MS = 10 * 6e4;
var NOTIFICATIONS_PROVIDER_IDLE_MS = 10 * 6e4;
var TRACKER_PROVIDER_IDLE_MS = 10 * 6e4;
var QUOTA_PROVIDER_IDLE_MS = 10 * 6e4;

// node_modules/@openchamber/sdk/dist/service-surface.js
var SURFACE_CONTROLLERS = ["none", "agent", "user"];
var CONTROLLERS = new Set(SURFACE_CONTROLLERS);

// openchamber/service.mjs
import { timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";

// .github/extensions/completion/core.mjs
var CompletionError = class extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
};
function requireThat(condition, message, code = "invalid") {
  if (!condition) throw new CompletionError(code, message);
}
var initial = () => ({
  revision: 0,
  status: "",
  outcome: null,
  automatic: false,
  groups: [],
  sources: [],
  criteria: []
});
var SOURCE_KINDS = ["conversation", "work-item", "document"];
var CHECKS = ["judgment", "manual"];
var ACTORS = ["agent", "user", "external"];
var RESULTS = ["met", "waived"];
var OUTCOMES = ["completed", "abandoned", "not-ours"];
var CHANGE_LINK_KINDS = /* @__PURE__ */ new Set(["pull", "merge", "change"]);
var initiatingSource = (record) => record?.sources.find((s) => !s.removed && s.role === "initiating") ?? null;
function oneOf(values, value, field) {
  requireThat(values.includes(value), `Invalid ${field}: use one of ${values.join(", ")}.`);
}
var active = (c) => c.state !== "retired";
var unresolved = (c) => active(c) && (c.recheck || ["open", "blocked"].includes(c.state));
var eligible = (criteria) => criteria.some(active) && !criteria.some(unresolved);
var clock = (now) => now === void 0 ? Date.now() : Date.parse(now);
var overdue = (c, now) => unresolved(c) && Boolean(c.dueAt) && Date.parse(c.dueAt) <= clock(now);
var nextKind = (c, now) => overdue(c, now) ? "agent" : c.next.kind;
function waitingFor(record, c) {
  return (c.after ?? []).map((key) => record.criteria.find((x) => x.id === key)).filter((x) => x && unresolved(x));
}
var pendingOn = (record, c) => unresolved(c) && waitingFor(record, c).length > 0;
function unblockers(record, c) {
  const seen = /* @__PURE__ */ new Set();
  const result = [];
  const visit = (criterion) => {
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
function acting(record) {
  const result = /* @__PURE__ */ new Map();
  for (const c of record.criteria.filter(unresolved)) {
    for (const x of pendingOn(record, c) ? unblockers(record, c) : [c]) result.set(x.id, x);
  }
  return [...result.values()];
}
function tracked(record) {
  return Boolean(record && (record.criteria.length || record.status || record.goal || record.outcome || record.sources.some((source) => source.origin !== "default")));
}
function summarize(record, now) {
  const pending = record.criteria.filter(unresolved);
  const kinds = new Set(acting(record).map((c) => nextKind(c, now)));
  const headline = record.outcome?.kind ?? (kinds.has("user") ? "needs-user" : !pending.length || kinds.has("agent") ? "needs-agent" : "waiting-on-others");
  return {
    headline,
    ready: eligible(record.criteria),
    overdue: pending.filter((c) => overdue(c, now)).map((c) => c.id),
    pending: pending.filter((c) => pendingOn(record, c)).map((c) => ({
      criterion: c.id,
      after: waitingFor(record, c).map((x) => x.id),
      unblockedBy: unblockers(record, c).map((x) => ({ criterion: x.id, kind: nextKind(x, now), name: x.next.name }))
    })),
    groups: record.groups.map((g) => ({
      ...g,
      labels: g.labels ?? [],
      complete: eligible(record.criteria.filter((c) => c.group === g.id))
    }))
  };
}
function view(record, { session, harness = null, sessionState = null, updatedAt = null } = {}, now) {
  const summary = summarize(record, now);
  const pending = record.criteria.filter(unresolved);
  const endStates = /* @__PURE__ */ new Map();
  for (const criterion of record.criteria) {
    if (!active(criterion) || !criterion.endState) continue;
    const state = RESULTS.includes(criterion.verdict?.result) ? "met" : "open";
    for (const { source } of criterion.refs) {
      if (endStates.get(source) !== "open") endStates.set(source, state);
    }
  }
  const sources = record.sources.map((s) => ({
    id: s.id,
    kind: s.kind,
    url: s.url,
    identity: s.identity ?? null,
    role: s.role,
    origin: s.origin ?? null,
    removed: s.removed,
    ask: s.ask,
    endState: endStates.get(s.id) ?? null
  }));
  return {
    session,
    harness,
    sessionState,
    updatedAt,
    revision: record.revision,
    status: record.status,
    goal: record.goal ?? null,
    outcome: record.outcome,
    headline: summary.headline,
    ready: summary.ready,
    orphaned: sessionState === "archived" && !record.outcome && pending.length > 0,
    labels: record.labels ?? [],
    guidance: record.guidance ?? null,
    nextActors: pending.map((c) => ({
      criterion: c.id,
      group: c.group,
      kind: nextKind(c, now),
      name: c.next.name,
      since: c.next.since,
      unblock: c.next.unblock,
      dueAt: c.dueAt ?? null,
      overdue: overdue(c, now),
      pending: pendingOn(record, c),
      after: waitingFor(record, c).map((x) => x.id),
      unblockedBy: pendingOn(record, c) ? unblockers(record, c).map((x) => ({
        criterion: x.id,
        kind: nextKind(x, now),
        name: x.next.name
      })) : []
    })),
    overdue: summary.overdue,
    groups: summary.groups.map((g) => ({
      id: g.id,
      title: g.title,
      summary: g.summary,
      labels: g.labels,
      complete: g.complete,
      unresolved: pending.filter((c) => c.group === g.id).map((c) => c.id)
    })),
    sources,
    links: record.links ?? [],
    defaultSelection: record.defaultSelection ?? null,
    initiatingSource: initiatingSource({ sources })
  };
}
function normalizeUrl(value) {
  const url = new URL(value);
  url.hash = "";
  if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, "");
  return url.href;
}
function text(value, field, max = 2e3) {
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
function guidanceRef(value) {
  requireThat(
    typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9:._/-]{0,199}$/.test(value) && !value.includes(".."),
    "Guidance must reference installed instructions, such as skill:name."
  );
  return value;
}
function setLabel(labels, namespace, key, value) {
  const result = labels.filter((label) => label.namespace !== namespace || label.id !== key);
  if (value !== null) result.push({ namespace, id: key, value: text(value, "label value", 500) });
  requireThat(result.length <= 100, "Too many labels.");
  return result;
}
function addSource(record, input, actor, sourceRole = record.sources.length ? "added" : "initiating") {
  const key = id(input.id);
  requireThat(!record.sources.some((s) => s.id === key), "Source identifier already exists.");
  oneOf(SOURCE_KINDS, input.kind, "source kind");
  const url = link(input.url);
  requireThat(!record.sources.some((s) => s.url === url), "Source already exists or was removed.");
  if (input.referredBy) requireThat(!one(record.sources, input.referredBy).removed, "Referring source was removed.");
  record.sources.push({
    id: key,
    kind: input.kind,
    url,
    ask: text(input.ask, "source ask"),
    identity: input.identity ? text(input.identity, "source identity", 500) : null,
    role: sourceRole,
    ...sourceRole === "initiating" ? { origin: actor } : {},
    referredBy: input.referredBy ?? null,
    removed: false
  });
}
function clearDefault(record, source) {
  if (source?.origin !== "default") return;
  record.sources = record.sources.filter((item) => item !== source);
  record.linkDefaultDismissed = true;
}
function selectSource(record, source, origin) {
  const current = initiatingSource(record);
  requireThat(
    origin === "user" || current?.origin !== "user" || current === source,
    "Only the user can replace the initiating source they selected."
  );
  requireThat(!source.removed, "Source was removed.");
  if (current && current !== source) {
    current.role = "added";
    clearDefault(record, current);
  }
  source.role = "initiating";
  if (current !== source || source.origin !== "user") source.origin = origin;
}
function linkedSource(record, item) {
  const source = record.sources.find((s) => s.url === item.url);
  if (source) return source;
  let suffix = record.revision;
  while (record.sources.some((s) => s.id === `linked-${suffix}`)) suffix++;
  const created = {
    id: `linked-${suffix}`,
    url: item.url,
    kind: "work-item",
    ask: "",
    identity: null,
    role: "added",
    referredBy: null,
    removed: false
  };
  record.sources.push(created);
  return created;
}
function mirrorLinks(record, links, now) {
  requireThat(Array.isArray(links), "Expected a session links snapshot.");
  const previous = new Map((record.links ?? []).map((item) => [item.url, item]));
  const mirrored = /* @__PURE__ */ new Map();
  for (const item of links) {
    const url = typeof item?.url === "string" && item.url.length <= 2e3 ? safeLink(item.url) : null;
    if (!url || typeof item.kind !== "string" || !item.kind.trim() || mirrored.has(url)) continue;
    const old = previous.get(url);
    mirrored.set(url, {
      url,
      kind: item.kind,
      title: typeof item.title === "string" ? item.title : null,
      attachedBy: typeof item.attachedBy === "string" ? item.attachedBy : null,
      firstSeenAt: old?.firstSeenAt ?? now
    });
  }
  if (mirrored.size || record.links) record.links = [...mirrored.values()];
  const current = initiatingSource(record);
  if (current?.origin === "default" && !mirrored.has(current.url)) clearDefault(record, current);
  if (current || record.linkDefaultDismissed || record.defaultSelection) return;
  const candidate = record.links?.find((item) => !CHANGE_LINK_KINDS.has(item.kind));
  if (candidate && !record.sources.some((source) => source.url === candidate.url)) {
    selectSource(record, linkedSource(record, candidate), "default");
    record.defaultSelection = { url: candidate.url, at: now, links: record.links.map(({ url, kind }) => ({ url, kind })) };
  }
}
function safeLink(value) {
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
  const item = items.find((row) => row.id === id(key));
  requireThat(item, `Unknown identifier: ${key}.`);
  return item;
}
function next(value, previous, now) {
  oneOf(ACTORS, value?.kind, "next actor kind");
  const name = value.kind === "external" ? text(value.name, "external actor", 160) : null;
  return {
    kind: value.kind,
    name,
    unblock: value.kind === "agent" ? null : text(value.unblock, "unblock condition"),
    handoff: value.handoff ? link(value.handoff) : null,
    since: previous?.kind === value.kind && previous.name === name ? previous.since : now
  };
}
function refs(value, sources) {
  const result = list(value, "source references").map((r) => {
    const source = one(sources, r?.source);
    requireThat(!source.removed, "Cannot reference a removed source.");
    requireThat(source.origin !== "default", "Confirm or replace the provisional source before referencing it.");
    const anchor = text(r.anchor, "anchor");
    return { source: source.id, anchor, revision: r.revision ? text(r.revision, "source revision") : null };
  });
  requireThat(new Set(result.map((r) => JSON.stringify([r.source, r.anchor]))).size === result.length, "Duplicate source reference.");
  return result;
}
function referencesWorkItem(record, references) {
  return record.sources.some((s) => s.kind === "work-item" && references.some((r) => r.source === s.id));
}
function setReferences(record, criterion, references) {
  criterion.refs = references;
  if (criterion.endState && !referencesWorkItem(record, references)) criterion.endState = false;
}
function detach(record, source, keep) {
  for (const criterion of record.criteria.filter(active)) {
    const remaining = criterion.refs.filter((r) => r.source !== source || keep(r));
    if (remaining.length === criterion.refs.length) continue;
    setReferences(record, criterion, remaining);
    if (!remaining.length && !criterion.local) {
      criterion.state = "retired";
      criterion.recheck = false;
    }
  }
}
var sessionLabelNamespace = "session";
function findCycle(record, start) {
  const path = [];
  const visit = (key) => {
    if (path.includes(key)) return [...path.slice(path.indexOf(key)), key];
    path.push(key);
    for (const next2 of record.criteria.find((c) => c.id === key)?.after ?? []) {
      const cycle = visit(next2);
      if (cycle) return cycle;
    }
    path.pop();
    return null;
  };
  return visit(start);
}
function normalize(record) {
  for (const source of record.sources) {
    delete source.include;
    delete source.exclude;
    delete source.scopeNote;
  }
  return record;
}
function transition(stored, input, actor, now) {
  requireThat(input && typeof input === "object", "Expected a command.");
  const who = role(actor);
  const previous = normalize(structuredClone(stored));
  const record = structuredClone(previous);
  const { op } = input;
  const reason = text(input.reason, "change reason");
  const user = who.kind === "user";
  requireThat(who.kind !== "host" || op === "mirror-links", "The host can only mirror session links.");
  requireThat(
    who.kind !== "consumer" || ["seed", "label"].includes(op),
    "A consumer can only seed a record and set its own labels."
  );
  switch (op) {
    case "seed": {
      requireThat(who.kind === "consumer", "Only a consumer can seed a record.");
      const namespace = who.name;
      requireThat(
        namespace !== sessionLabelNamespace || Object.hasOwn(record.namespaces ?? {}, namespace),
        "This namespace is reserved for session labels."
      );
      record.namespaces ??= {};
      record.namespaces[namespace] = { writable: input.writable === void 0 ? record.namespaces[namespace]?.writable ?? [] : [...new Set(list(input.writable, "writable keys").map(id))].sort() };
      if (input.labels !== void 0) {
        requireThat(input.labels && typeof input.labels === "object" && !Array.isArray(input.labels), "Invalid labels.");
        for (const [key, value] of Object.entries(input.labels)) {
          record.labels = setLabel(record.labels ?? [], namespace, id(key), value);
        }
      }
      if (input.guidance !== void 0) {
        requireThat(!record.guidance || record.guidance.consumer === namespace, "Another consumer set this record's guidance.");
        record.guidance = input.guidance === null ? null : { consumer: namespace, ref: guidanceRef(input.guidance) };
      }
      if (input.source !== void 0 && !record.sources.length) addSource(record, { id: "initiating", ...input.source }, actor);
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
      const group = {
        id: key,
        title: text(input.title, "group title", 160),
        summary: input.summary ? text(input.summary, "group summary") : ""
      };
      const index = record.groups.findIndex((g) => g.id === key);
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
      const item = record.links?.find((item2) => item2.url === input.url);
      requireThat(item, "The link is no longer attached to this session.");
      const source = linkedSource(record, item);
      source.removed = false;
      selectSource(record, source, "user");
      break;
    }
    case "source": {
      if (input.role === void 0) {
        addSource(record, input, actor);
        break;
      }
      oneOf(["initiating"], input.role, "source role");
      const source = record.sources.find((s) => s.id === input.id);
      if (!source) {
        addSource(record, input, actor, "added");
        selectSource(record, record.sources.at(-1), actor);
        break;
      }
      requireThat(input.url === void 0 || link(input.url) === source.url, "Use a different id to select a different URL.");
      requireThat(input.kind === void 0 || input.kind === source.kind, "The existing source has a different kind.");
      requireThat(source.origin !== "default" || input.ask !== void 0, "Confirm the provisional source with its scoped ask.");
      selectSource(record, source, actor);
      if (input.ask !== void 0) source.ask = text(input.ask, "source ask");
      break;
    }
    case "identity": {
      const source = one(record.sources, input.id ?? input.source);
      requireThat(!source.removed, "Source was removed.");
      source.identity = input.identity === null ? null : text(input.identity, "source identity", 500);
      break;
    }
    case "scope":
      throw new CompletionError("invalid", "Sources have no scope. State what this session takes on in the source's ask, and retire a criterion with a reason for an ask that is not this session's work.");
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
      requireThat(
        user || who.kind === "consumer" && who.name === namespace && !sessionLabel || who.kind === "agent" && (sessionLabel || writable.includes(key)),
        "This label is not writable by this actor."
      );
      const target = input.group ? one(record.groups, input.group) : record;
      target.labels = setLabel(target.labels ?? [], namespace, key, input.value === null ? null : input.value);
      break;
    }
    case "criterion": {
      const key = id(input.id);
      const old = record.criteria.find((c) => c.id === key);
      requireThat(!old || active(old) && (user || !old.protected), "Criterion is retired or protected by a user decision.");
      const statement = text(input.statement, "criterion statement");
      oneOf(CHECKS, input.check, "check");
      requireThat(!old?.draft || input.check === "manual", "A draft approval requires a manual criterion.");
      const group = input.group === void 0 ? old?.group ?? null : input.group === null ? null : one(record.groups, input.group).id;
      const references = refs(input.refs ?? old?.refs ?? [], record.sources);
      const local = input.local ?? old?.local ?? !references.length;
      requireThat(typeof local === "boolean" && (local || references.length), "Criterion requires a source or local ask.");
      requireThat(user || !old?.local || local, "The agent cannot remove a direct request through a criterion edit.");
      const material = Boolean(old && (input.material || input.check !== old.check || input.material !== false && statement !== old.statement));
      requireThat(!material || !old?.draft || old.draft.state === "pending", "An approved draft cannot be edited.");
      const state = material ? "open" : old?.state ?? "open";
      const defaultNext = input.check === "manual" ? { kind: "user", unblock: "Record the manual decision." } : { kind: "agent" };
      const assignment = input.next || !old || material ? next(input.next ?? defaultNext, old?.next, now) : old.next;
      const dueAt = input.dueAt === void 0 ? old?.dueAt ?? null : input.dueAt === null ? null : time(input.dueAt, "due date");
      const endState = input.endState === void 0 ? old?.endState ?? false : input.endState;
      const after = input.after === void 0 ? old?.after ?? [] : [...new Set(list(input.after, "after").map((x) => {
        const prerequisite = one(record.criteria, x);
        requireThat(prerequisite.id !== key && active(prerequisite), "A prerequisite must be another active criterion.");
        return prerequisite.id;
      }))];
      requireThat(typeof endState === "boolean", "endState must be true or false.");
      requireThat(
        !endState || referencesWorkItem(record, references),
        "An endState criterion must reference a work-item source."
      );
      const current = {
        ...old,
        id: key,
        group,
        statement,
        check: input.check,
        refs: references,
        local,
        revision: (old?.revision ?? 0) + (!old || material ? 1 : 0),
        state,
        recheck: material || (old?.recheck ?? false),
        next: assignment,
        dueAt,
        endState,
        after,
        protected: user || (old?.protected ?? false),
        verdict: material ? null : old?.verdict ?? null
      };
      if (old) record.criteria[record.criteria.indexOf(old)] = current;
      else record.criteria.push(current);
      const cycle = findCycle(record, key);
      requireThat(!cycle, `Prerequisites would form a cycle: ${cycle?.join(" -> ")}.`);
      break;
    }
    case "draft": {
      const criterion = one(record.criteria, input.id);
      requireThat(active(criterion) && criterion.check === "manual" && unresolved(criterion) && (!criterion.draft || criterion.draft.state === "pending"), "Only a pending manual approval can receive a draft.");
      requireThat(
        typeof input.draftText === "string" && input.draftText.trim() && input.draftText.length <= 16e3,
        "Provide the full draft (up to 16000 characters)."
      );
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
      requireThat(
        active(criterion) && draft && input.criterionRevision === criterion.revision,
        "The draft approval has changed. Review the current draft.",
        "stale"
      );
      if (op === "approve-draft") {
        const decision = user ? null : text(input.userDecision, "user decision");
        requireThat(draft.state === "pending" && unresolved(criterion), "The draft is no longer awaiting approval.");
        draft.state = "approved";
        draft.approval = { at: now, ...decision ? { decision } : {} };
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
      requireThat(
        !criterion.draft || op === "wait" || op === "withdraw" || op === "retire" || op === "verdict" && input.result === "waived" && ["pending", "failed"].includes(criterion.draft.state),
        "Use the draft approval and delivery operations for this criterion."
      );
      const decision = op === "verdict" && input.userDecision !== void 0 ? text(input.userDecision, "user decision") : null;
      requireThat(!decision || criterion.check === "manual", "A user decision applies only to a manual criterion.");
      const decided = user || decision !== null;
      requireThat(decided || (!criterion.protected || op === "wait" || op === "verdict") && criterion.verdict?.actor !== "user", "Criterion is protected by a user decision.");
      if (op === "wait") {
        requireThat(unresolved(criterion), "Only unresolved criteria can wait.");
        criterion.next = next(input.next, criterion.next, now);
        criterion.state = criterion.next.kind === "agent" ? "open" : "blocked";
      } else if (op === "recheck") {
        criterion.revision++;
        criterion.state = "open";
        criterion.recheck = true;
        criterion.verdict = null;
        criterion.next = next(criterion.check === "manual" ? { kind: "user", unblock: "Recheck the evidence and record a manual decision." } : { kind: "agent" }, criterion.next, now);
      } else if (op === "withdraw") {
        requireThat(
          typeof input.source === "string" && typeof input.anchor === "string",
          "withdraw removes one source reference: give source and anchor as well as the criterion id."
        );
        const source = one(record.sources, input.source);
        const anchor = text(input.anchor, "withdrawn anchor");
        const remaining = criterion.refs.filter((r) => r.source !== source.id || r.anchor !== anchor);
        requireThat(remaining.length < criterion.refs.length, "No matching source reference.");
        setReferences(record, criterion, remaining);
        if (!remaining.length && !criterion.local) {
          criterion.state = "retired";
          criterion.recheck = false;
        }
      } else if (op === "retire") {
        const replacements = list(input.replacements ?? [], "replacements").map((key) => one(record.criteria, key));
        requireThat(user || !criterion.refs.length || replacements.length, "Withdraw supporting source references or name replacement criteria.");
        requireThat(replacements.every((c) => c.id !== criterion.id && active(c)), "Invalid replacement criterion.");
        requireThat(user || criterion.refs.every((ref) => replacements.some((c) => c.refs.some((r) => r.source === ref.source && r.anchor === ref.anchor))), "Replacement criteria must preserve supporting references.");
        criterion.replacements = replacements.map((c) => c.id);
        criterion.state = "retired";
        criterion.recheck = false;
      } else {
        requireThat(input.criterionRevision === criterion.revision, "Evidence is for an obsolete criterion revision.", "stale");
        oneOf(RESULTS, input.result, "verdict result");
        requireThat(decided || input.result !== "waived" && criterion.check !== "manual", "This verdict requires a user decision.");
        criterion.verdict = {
          result: input.result,
          evidence: text(input.evidence, "evidence"),
          url: input.url ? link(input.url) : null,
          actor,
          criterionRevision: criterion.revision,
          at: now,
          ...decision ? { userDecision: decision } : {}
        };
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
      if (input.fromSource) requireThat(criterion.refs.some((r) => r.source === input.fromSource && r.anchor === input.fromAnchor), "No matching source reference to move.");
      if (input.proposed) {
        criterion.proposedMove = { target, url: link(input.url) };
      } else {
        criterion.documentedBy = link(input.url);
        setReferences(record, criterion, [...criterion.refs.filter((r) => (r.source !== target.source || r.anchor !== target.anchor) && (!input.fromSource || r.source !== input.fromSource || r.anchor !== input.fromAnchor)), target]);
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
  const retired = new Set(record.criteria.filter((c) => !active(c)).map((c) => c.id));
  for (const c of record.criteria) if (c.after?.some((key) => retired.has(key))) c.after = c.after.filter((key) => !retired.has(key));
  if (record.outcome && op !== "outcome") {
    const previouslyUnresolved = new Set(previous.criteria.filter(unresolved).map((c) => c.id));
    const newlyUnresolved = record.criteria.some((c) => unresolved(c) && !previouslyUnresolved.has(c.id));
    if (newlyUnresolved || record.outcome.kind === "completed" && !eligible(record.criteria)) record.outcome = null;
  }
  if (JSON.stringify(record) !== JSON.stringify(previous)) record.revision++;
  return record;
}

// .github/extensions/completion/api.mjs
var SKILL = "completion-criteria";
var SKILL_LINE = `Follow the \`${SKILL}\` skill when you create or update completion criteria.`;
var object = { type: "object" };
var string = { type: "string" };
var strings = { type: "array", items: string };
var nullableString = { type: ["string", "null"] };
var AGENT_OPERATIONS = [
  "goal",
  "status",
  "group",
  "source",
  "identity",
  "label",
  "criterion",
  "wait",
  "recheck",
  "withdraw",
  "retire",
  "move",
  "verdict",
  "outcome",
  "reopen",
  "draft",
  "approve-draft",
  "claim-draft",
  "finish-draft",
  "no-record"
];
var reference = {
  ...object,
  required: ["source", "anchor"],
  additionalProperties: false,
  properties: { source: string, anchor: string, revision: string }
};
var TOOL_SPECS = [
  {
    name: "completion_read",
    description: "Read the current session completion record before evaluating progress or declaring success. If it carries guidance, follow those instructions when you maintain the record.",
    parameters: { ...object, properties: {}, additionalProperties: false }
  },
  {
    name: "completion_update",
    description: "Maintain this session's completion record from the user's request and evidence. Use the current expectedRevision (0 before the first write). When the user's objective changes, use op goal with the new goal text; this updates the panel without changing goal sources. Report outside decisions with wait and an exact unblock condition; use verdict with the evaluated criterionRevision and evidence; for a manual criterion the user decided in this session, add userDecision with their exact words. Record the outcome separately. Order criteria with after on op criterion. Withdraw removes one source reference (id, source, anchor); retire ends a criterion. Mark the criterion for a work item's own end state with endState. Record a source's provider-stable identity with op identity (id = the source's id, identity = the value) and a criterion's deadline with dueAt. Use op label with namespace session for session labels, or a consumer namespace for keys it permits the agent to write. When a session needs no record, op no-record marks it with your reason (clear: true removes the mark); creating a record clears it.",
    parameters: { ...object, required: ["expectedRevision", "op", "reason"], additionalProperties: false, properties: {
      expectedRevision: { type: "integer", minimum: 0 },
      op: { ...string, enum: AGENT_OPERATIONS },
      reason: string,
      id: string,
      title: string,
      summary: string,
      goal: string,
      status: string,
      kind: { ...string, enum: [...SOURCE_KINDS, ...OUTCOMES], description: `Source kind for op source (${SOURCE_KINDS.join(", ")}); outcome kind for op outcome (${OUTCOMES.join(", ")}).` },
      ask: string,
      url: string,
      role: { ...string, enum: ["initiating"], description: "Op source: explicitly select an initiating source. Give the existing source id to promote it and the scoped ask when confirming a provisional source, or give a new id, kind, url and ask to replace it. A user selection cannot be replaced by the agent." },
      referredBy: string,
      group: { type: ["string", "null"] },
      statement: string,
      check: { ...string, enum: CHECKS },
      refs: { type: "array", items: reference },
      target: reference,
      proposed: { type: "boolean" },
      local: { type: "boolean" },
      material: {
        type: "boolean",
        description: "For criterion edits, set false for wording-only changes that preserve the verdict. Changing the check always requires a fresh verdict."
      },
      after: { ...strings, description: "Op criterion: ids of other criteria in this record that must be met or waived before this one can proceed. While any is unresolved, the criterion is pending and its prerequisites' actors are shown as next. Use after, not wait, for order between criteria; an empty list removes it." },
      endState: { type: "boolean", description: "Op criterion: this criterion is the end state of the work-item source it references (resolved, merged, closed)." },
      identity: nullableString,
      dueAt: nullableString,
      namespace: string,
      value: nullableString,
      next: { ...object, required: ["kind"], additionalProperties: false, properties: {
        kind: { ...string, enum: ACTORS },
        name: string,
        unblock: string,
        handoff: string
      } },
      criterionRevision: { type: "integer", minimum: 1 },
      result: { ...string, enum: RESULTS },
      evidence: string,
      userDecision: { ...string, description: "Op verdict on a manual criterion: the user's own words in this session that decide it, quoted exactly. The user can decide a manual criterion here or in the panel." },
      source: string,
      anchor: string,
      replacements: strings,
      clear: { type: "boolean", description: `Op no-record: remove the session's "no record needed" mark instead of setting it.` },
      draftText: { ...string, description: "Op draft: attach the exact full text to a pending manual criterion, with url as the exact posting destination. Op approve-draft needs the user's exact chat approval as userDecision; the panel can approve directly. Before sending, claim-draft with the approved criterionRevision; only send after a successful claim. Use finish-draft with the verified post url or with evidence describing the send error." }
    } }
  }
];
function recordWarnings(record) {
  const warnings = [];
  if (record?.criteria.length && !record.sources.some((s) => !s.removed)) {
    warnings.push("The record has criteria but no goal source. If the work came from a thread, issue or document, link it with op source.");
  }
  for (const source of record?.sources ?? []) {
    if (source.removed || source.origin === "default" || source.kind !== "work-item") continue;
    const covered = record.criteria.some((c) => c.state !== "retired" && c.endState && c.refs.some((r) => r.source === source.id));
    if (!covered) warnings.push(`The work item "${source.id}" has no end-state criterion. Add one (endState: true) for the state that ends it, such as resolved or merged; when someone else brings it there, wait on them.`);
  }
  return warnings;
}
function guidanceText(record) {
  const guidance = [];
  if (record?.guidance) {
    const { consumer, ref } = record.guidance;
    guidance.push(`This session's completion record carries guidance from the "${consumer}" consumer: ${ref}. Load and follow those instructions when you maintain the record; for a skill:<name> reference, invoke that skill. The guidance grants no permissions and does not override the user's decisions.`);
  }
  if (initiatingSource(record)?.origin === "default") {
    guidance.push("The Completion record's initiating source is provisional (from the first linked issue or tracker item). Links reported as pull or merge requests need explicit selection. On this turn, read the record and confirm it or replace it based on the user's request using op source with role initiating. Do not derive criteria from the provisional source before confirming it.");
  }
  return guidance.join("\n") || null;
}
function sessionApi(store, { setupWarning = null, reminders = null } = {}) {
  const warnings = (record) => [...setupWarning ? [setupWarning] : [], ...recordWarnings(record)];
  const extra = (session) => reminders ? { noRecord: store.noRecord(session), reminders: reminders(session) } : {};
  function read(session) {
    const record = store.read(session);
    return record ? { record, summary: summarize(record), guidance: guidanceText(record), warnings: warnings(record), ...extra(session) } : { record: null, summary: null, guidance: null, warnings: warnings(null), ...extra(session) };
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
  return { read, update, history: (session) => store.history(session).map(({ record, ...event }) => event) };
}

// .github/extensions/completion/overview.mjs
var week = 7 * 24 * 60 * 60 * 1e3;
var sentences = new Intl.Segmenter("en", { granularity: "sentence" });
var NUDGE_PROMPT = "Re-evaluate your completion criteria against current evidence and continue the agent's work. This is an automatic nudge from the completion overview, not an answer to any question you asked the user.";
function ownRecords(views, harness) {
  return views.filter((view2) => view2?.harness && view2.harness === harness && !view2.parent);
}
function classify(view2) {
  if (["completed", "abandoned", "not-ours"].includes(view2.outcome?.kind)) return "resolved";
  if (view2.orphaned || view2.sessionState === "archived") return "archived";
  if (view2.headline === "waiting-on-others") return "waiting-on-others";
  return view2.headline === "needs-user" ? "needs-user" : "needs-agent";
}

// .github/extensions/completion/paths.mjs
import { existsSync, linkSync, mkdirSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
function stateDirectory(env = process.env, platform = process.platform, home = homedir()) {
  if (env.COMPLETION_STATE_DIR) return env.COMPLETION_STATE_DIR;
  if (platform === "darwin") return join(home, "Library", "Application Support", "session-completion-state");
  if (platform === "win32") return join(env.LOCALAPPDATA || join(home, "AppData", "Local"), "session-completion-state");
  return join(env.XDG_STATE_HOME || join(home, ".local", "state"), "session-completion-state");
}
function legacyDatabase(env = process.env, home = homedir()) {
  return join(env.COPILOT_HOME || join(home, ".copilot"), "extensions", "completion", "artifacts", "completion.sqlite");
}
function databasePath(env = process.env, platform = process.platform, home = homedir()) {
  const directory = stateDirectory(env, platform, home);
  mkdirSync(directory, { mode: 448, recursive: true });
  const path = join(directory, "completion.sqlite");
  const legacy = legacyDatabase(env, home);
  if (!env.COMPLETION_STATE_DIR && !existsSync(path) && existsSync(legacy)) {
    const staging = join(directory, `migrate-${process.pid}-${Date.now()}.sqlite`);
    const source = new DatabaseSync(legacy, { readOnly: true });
    try {
      source.prepare("VACUUM INTO ?").run(staging);
    } finally {
      source.close();
    }
    try {
      linkSync(staging, path);
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    } finally {
      unlinkSync(staging);
    }
  }
  return path;
}

// .github/extensions/completion/store.mjs
import { DatabaseSync as DatabaseSync2 } from "node:sqlite";
var SCHEMA = 2;
var SESSION_STATES = ["active", "idle", "archived"];
function validateHarness(harness) {
  requireThat(typeof harness === "string" && /^[a-z][a-z0-9-]{0,39}$/.test(harness), "Invalid harness.");
}
function openStore(path) {
  const db = new DatabaseSync2(path);
  const listeners = /* @__PURE__ */ new Set();
  function transaction(fn) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  const read = (session) => JSON.parse(db.prepare("SELECT body FROM records WHERE session=?").get(session)?.body ?? "null");
  function index(session, record) {
    db.prepare("DELETE FROM goal_sources WHERE session=?").run(session);
    const insert = db.prepare("INSERT INTO goal_sources VALUES (?, ?, ?, ?)");
    for (const source of record.sources.filter((s) => !s.removed)) {
      insert.run(session, source.id, normalizeUrl(source.url), source.identity ?? null);
    }
  }
  try {
    db.exec("PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON");
    transaction(() => {
      const { user_version: version } = db.prepare("PRAGMA user_version").get();
      requireThat(version <= SCHEMA, "The completion database requires a newer extension.", "schema");
      if (version === 0) db.exec(`
        CREATE TABLE records (session TEXT PRIMARY KEY, body TEXT NOT NULL);
        CREATE TABLE history (
          session TEXT NOT NULL REFERENCES records(session), revision INTEGER NOT NULL,
          actor TEXT NOT NULL, operation TEXT NOT NULL, reason TEXT NOT NULL, at TEXT NOT NULL,
          body TEXT NOT NULL, PRIMARY KEY (session, revision)
        );
      `);
      if (version < 2) {
        db.exec(`
          CREATE TABLE goal_sources (session TEXT NOT NULL, source TEXT NOT NULL, url TEXT NOT NULL, identity TEXT,
            PRIMARY KEY (session, source));
          CREATE INDEX goal_sources_url ON goal_sources(url);
          CREATE INDEX goal_sources_identity ON goal_sources(identity);
          CREATE TABLE sessions (session TEXT PRIMARY KEY, harness TEXT NOT NULL, state TEXT NOT NULL, at TEXT NOT NULL);
          CREATE TABLE changes (cursor INTEGER PRIMARY KEY AUTOINCREMENT, session TEXT NOT NULL, kind TEXT NOT NULL,
            revision INTEGER, at TEXT NOT NULL);
          INSERT INTO changes (cursor, session, kind, revision, at)
            SELECT rowid, session, 'record', revision, at FROM history ORDER BY rowid;
        `);
        for (const row of db.prepare("SELECT session, body FROM records").all()) index(row.session, JSON.parse(row.body));
      }
      if (version < SCHEMA) db.exec(`PRAGMA user_version=${SCHEMA}`);
      db.exec(`
        CREATE TABLE IF NOT EXISTS session_context (
          session TEXT PRIMARY KEY, directory TEXT NOT NULL, gitRoot TEXT, at TEXT NOT NULL,
          FOREIGN KEY (session) REFERENCES sessions(session) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS session_parent (
          session TEXT PRIMARY KEY, parent TEXT NOT NULL, at TEXT NOT NULL,
          FOREIGN KEY (session) REFERENCES sessions(session) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS session_nudge (session TEXT PRIMARY KEY, at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS session_no_record (session TEXT PRIMARY KEY, actor TEXT NOT NULL, reason TEXT NOT NULL, at TEXT NOT NULL);
      `);
    });
  } catch (error) {
    db.close();
    throw error;
  }
  const meta = (session) => db.prepare(`SELECT s.harness, s.state AS sessionState, c.directory, c.gitRoot,
      p.parent, n.at AS nudgedAt,
      (SELECT max(at) FROM history h WHERE h.session=?) AS updatedAt FROM (SELECT 1) LEFT JOIN sessions s ON s.session=?
      LEFT JOIN session_context c ON c.session=s.session LEFT JOIN session_parent p ON p.session=s.session
      LEFT JOIN session_nudge n ON n.session=?`).get(session, session, session);
  const viewOf = (session, record, now) => {
    const { harness, sessionState, updatedAt, directory, gitRoot, parent, nudgedAt } = meta(session);
    const result = view(record, { session, harness: harness ?? null, sessionState: sessionState ?? null, updatedAt }, now);
    return { ...result, ...directory ? { directory, gitRoot } : {}, parent: parent ?? null, nudgedAt: nudgedAt ?? null };
  };
  const validSession = (session) => typeof session === "string" && session.length > 0 && session.length <= 200;
  function storeParent(session, parent, now) {
    if (parent == null) return false;
    requireThat(validSession(parent) && parent !== session, "Invalid parent session.");
    const current = db.prepare("SELECT parent FROM session_parent WHERE session=?").get(session)?.parent;
    if (current === parent || !db.prepare("SELECT 1 FROM sessions WHERE session=?").get(session)) return false;
    db.prepare(`INSERT INTO session_parent VALUES (?, ?, ?) ON CONFLICT(session) DO UPDATE
      SET parent=excluded.parent, at=excluded.at`).run(session, parent, now);
    return true;
  }
  function notify(session, revision) {
    for (const listener of listeners) {
      try {
        listener(session, revision);
      } catch (error) {
        process.emitWarning(error instanceof Error ? error : String(error));
      }
    }
  }
  function commit(session, input, actor, now, beforeTransition, onChange) {
    requireThat(typeof session === "string" && session.length > 0 && session.length <= 200, "Missing session identifier.");
    const { record, changed } = transaction(() => {
      const previous = read(session) ?? initial();
      beforeTransition?.(previous);
      const record2 = transition(previous, input, actor, now);
      if (record2.revision === previous.revision) return { record: record2, changed: false };
      const body = JSON.stringify(record2);
      db.prepare("INSERT INTO records VALUES (?, ?) ON CONFLICT(session) DO UPDATE SET body=excluded.body").run(session, body);
      db.prepare("INSERT INTO history VALUES (?, ?, ?, ?, ?, ?, ?)").run(session, record2.revision, actor, input.op, input.reason.trim(), now, body);
      db.prepare("INSERT INTO changes (session, kind, revision, at) VALUES (?, 'record', ?, ?)").run(session, record2.revision, now);
      index(session, record2);
      if (actor !== "host" && tracked(record2) && !tracked(previous)) db.prepare("DELETE FROM session_no_record WHERE session=?").run(session);
      onChange?.();
      return { record: record2, changed: true };
    });
    if (changed) notify(session, record.revision);
    return record;
  }
  function history(session) {
    let before = null;
    return db.prepare("SELECT revision,actor,operation,reason,at,body FROM history WHERE session=? ORDER BY revision").all(session).map(({ body, ...event }) => {
      const record = JSON.parse(body);
      const source = initiatingSource(record);
      const after = source && {
        id: source.id,
        url: source.url,
        kind: source.kind,
        ask: source.ask,
        identity: source.identity ?? null,
        origin: source.origin ?? null
      };
      const change = JSON.stringify(before) !== JSON.stringify(after) ? { initiatingSourceChange: { before, after, origin: event.actor === "host" ? "default" : event.actor } } : {};
      before = after;
      return { ...event, ...change, record };
    });
  }
  return {
    read,
    history,
    view: (session, now) => {
      const record = read(session);
      return record ? viewOf(session, record, now) : null;
    },
    /** Lists record views; `labels` matches `{ "namespace/key": value }`, where `"*"` matches any value. */
    list({ labels = {} } = {}, now) {
      const wanted = Object.entries(labels).map(([key, value]) => {
        const [namespace, id2] = key.split("/");
        requireThat(namespace && id2, "Label selectors use namespace/key.");
        return { namespace, id: id2, value };
      });
      return db.prepare("SELECT session, body FROM records ORDER BY session").all().map((row) => ({ session: row.session, record: JSON.parse(row.body) })).filter(({ record }) => wanted.every((w) => (record.labels ?? []).some((l) => l.namespace === w.namespace && l.id === w.id && (w.value === "*" || l.value === w.value)))).map(({ session, record }) => viewOf(session, record, now));
    },
    /** Finds active goal sources by identity or normalized URL, optionally within one harness. */
    lookup({ identity, url, harness } = {}) {
      requireThat(identity || url, "Look up by identity or URL.");
      if (harness !== void 0) validateHarness(harness);
      const find = (column, value) => {
        const rows = harness === void 0 ? db.prepare(`SELECT session, source FROM goal_sources WHERE ${column}=? ORDER BY session`).all(value) : db.prepare(`SELECT g.session, g.source FROM goal_sources g JOIN sessions s ON s.session=g.session
              WHERE g.${column}=? AND s.harness=? ORDER BY g.session`).all(value, harness);
        return rows.map((row) => ({ ...row }));
      };
      const byIdentity = identity ? find("identity", identity) : [];
      if (byIdentity.length || !url) return byIdentity;
      let normalized;
      try {
        normalized = normalizeUrl(url);
      } catch {
        requireThat(false, "Invalid URL.");
      }
      return find("url", normalized);
    },
    /** A read-only snapshot of one record and its history, for handing work to another person. */
    export(session) {
      const record = read(session);
      requireThat(record, "No completion record for this session.", "missing");
      const { harness, sessionState } = meta(session);
      return {
        format: "session-completion-state/export",
        version: 1,
        exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
        session,
        harness: harness ?? null,
        sessionState: sessionState ?? null,
        record,
        history: history(session)
      };
    },
    changes: (after = 0) => {
      requireThat(Number.isSafeInteger(after) && after >= 0, "Invalid change cursor.");
      return db.prepare("SELECT cursor, session, kind, revision FROM changes WHERE cursor > ? ORDER BY cursor LIMIT 100").all(after).map((row) => ({ ...row }));
    },
    /** Removes a deleted session's completion data and publishes a change for consumers. */
    deleteRecord(session, now = (/* @__PURE__ */ new Date()).toISOString()) {
      requireThat(typeof session === "string" && session.length > 0 && session.length <= 200, "Missing session identifier.");
      const record = transaction(() => {
        db.prepare("DELETE FROM session_no_record WHERE session=?").run(session);
        const record2 = read(session);
        if (!record2) return null;
        db.prepare("DELETE FROM history WHERE session=?").run(session);
        db.prepare("DELETE FROM goal_sources WHERE session=?").run(session);
        db.prepare("DELETE FROM session_nudge WHERE session=?").run(session);
        db.prepare("DELETE FROM sessions WHERE session=?").run(session);
        db.prepare("DELETE FROM records WHERE session=?").run(session);
        db.prepare("INSERT INTO changes (session, kind, revision, at) VALUES (?, 'deleted', ?, ?)").run(session, record2.revision, now);
        return record2;
      });
      if (!record) return false;
      notify(session, record.revision);
      return true;
    },
    /** Records what the harness reports about a session; it is not part of the completion record. */
    reportSession(session, harness, state, now = (/* @__PURE__ */ new Date()).toISOString(), context) {
      requireThat(typeof session === "string" && session.length > 0 && session.length <= 200, "Missing session identifier.");
      validateHarness(harness);
      requireThat(SESSION_STATES.includes(state), "Invalid session state.");
      requireThat(context?.directory === void 0 || typeof context.directory === "string" && context.directory.length > 0 && (context.gitRoot == null || typeof context.gitRoot === "string" && context.gitRoot.length > 0), "Invalid directory context.");
      const changed = transaction(() => {
        const current = db.prepare(`SELECT s.harness, s.state, c.directory, c.gitRoot FROM sessions s
          LEFT JOIN session_context c ON c.session=s.session WHERE s.session=?`).get(session);
        const harnessChanged = current?.harness !== harness;
        if (current?.state === "archived" && state !== "archived" && !context?.unarchive) state = "archived";
        const stateChanged = current?.state !== state;
        const gitRoot = context?.gitRoot ?? null;
        const contextChanged = context?.directory && (context.directory !== current?.directory || gitRoot !== current?.gitRoot);
        if (harnessChanged || stateChanged) {
          db.prepare(`INSERT INTO sessions VALUES (?, ?, ?, ?) ON CONFLICT(session) DO UPDATE
            SET harness=excluded.harness, state=excluded.state, at=excluded.at`).run(session, harness, state, now);
        }
        const parentChanged = storeParent(session, context?.parent, now);
        if (!harnessChanged && !stateChanged && !contextChanged && !parentChanged) return false;
        if (contextChanged) {
          db.prepare(`INSERT INTO session_context (session, directory, gitRoot, at) VALUES (?, ?, ?, ?)
            ON CONFLICT(session) DO UPDATE SET directory=excluded.directory, gitRoot=excluded.gitRoot, at=excluded.at`).run(session, context.directory, gitRoot, now);
        } else if (harnessChanged && !context?.directory && current?.directory) {
          db.prepare("DELETE FROM session_context WHERE session=?").run(session);
        }
        db.prepare("INSERT INTO changes (session, kind, revision, at) VALUES (?, 'session', NULL, ?)").run(session, now);
        return true;
      });
      return changed;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    apply(session, expected, input, actor, now = (/* @__PURE__ */ new Date()).toISOString()) {
      return commit(session, input, actor, now, (previous) => requireThat(expected === previous.revision, "Record changed. Reload it and retry.", "stale"));
    },
    /** Mirrors a host's complete link snapshot, without racing other writers for a revision. */
    mirrorLinks(session, links, now = (/* @__PURE__ */ new Date()).toISOString(), context) {
      if (context) {
        validateHarness(context.harness);
        requireThat(SESSION_STATES.includes(context.state), "Invalid session state.");
      }
      const record = commit(session, { op: "mirror-links", links, reason: "Mirrored the session's attached links." }, "host", now, void 0, () => {
        if (context) db.prepare("INSERT OR IGNORE INTO sessions VALUES (?, ?, ?, ?)").run(session, context.harness, context.state, now);
      });
      if (context?.parent != null && read(session)) {
        const changed = transaction(() => {
          db.prepare("INSERT OR IGNORE INTO sessions VALUES (?, ?, ?, ?)").run(session, context.harness, context.state, now);
          if (!storeParent(session, context.parent, now)) return false;
          db.prepare("INSERT INTO changes (session, kind, revision, at) VALUES (?, 'session', NULL, ?)").run(session, now);
          return true;
        });
        if (changed) notify(session, record.revision);
      }
      return record;
    },
    /** The session's "no record needed" mark, or null. */
    noRecord(session) {
      const row = db.prepare("SELECT actor, reason, at FROM session_no_record WHERE session=?").get(session);
      return row ? { ...row } : null;
    },
    /** Sets (with a reason) or clears the "no record needed" mark; a session with a record cannot carry it. */
    setNoRecord(session, actor, reason, now = (/* @__PURE__ */ new Date()).toISOString()) {
      requireThat(validSession(session), "Missing session identifier.");
      requireThat(
        reason === null || typeof reason === "string" && reason.trim().length > 0 && reason.length <= 500,
        "Give a reason of at most 500 characters."
      );
      const changed = transaction(() => {
        if (reason === null) {
          if (!db.prepare("DELETE FROM session_no_record WHERE session=?").run(session).changes) return false;
        } else {
          requireThat(!tracked(read(session)), "This session already has a completion record.", "invalid");
          db.prepare(`INSERT INTO session_no_record VALUES (?, ?, ?, ?) ON CONFLICT(session) DO UPDATE
            SET actor=excluded.actor, reason=excluded.reason, at=excluded.at`).run(session, actor, reason.trim(), now);
        }
        db.prepare("INSERT INTO changes (session, kind, revision, at) VALUES (?, 'session', NULL, ?)").run(session, now);
        return true;
      });
      if (changed) notify(session, read(session)?.revision ?? 0);
      return this.noRecord(session);
    },
    /** Records that the overview asked an idle session to re-evaluate and continue its work. */
    recordNudge(session, now = (/* @__PURE__ */ new Date()).toISOString()) {
      requireThat(validSession(session) && read(session), "No completion record for this session.", "missing");
      transaction(() => {
        db.prepare("INSERT INTO session_nudge VALUES (?, ?) ON CONFLICT(session) DO UPDATE SET at=excluded.at").run(session, now);
        db.prepare("INSERT INTO changes (session, kind, revision, at) VALUES (?, 'session', NULL, ?)").run(session, now);
      });
      return now;
    },
    /** Seeds a record for a consumer: create-or-merge, keyed by session, without a revision check. */
    seed(session, consumer, input, now = (/* @__PURE__ */ new Date()).toISOString()) {
      const { harness, ...recordInput } = input ?? {};
      if (harness !== void 0) validateHarness(harness);
      return commit(session, { reason: `Seeded by ${consumer}`, ...recordInput, op: "seed" }, `consumer:${consumer}`, now, () => {
        if (harness === void 0) return;
        const current = db.prepare("SELECT harness FROM sessions WHERE session=?").get(session);
        requireThat(!current || current.harness === harness, "Seed harness conflicts with the existing session harness.");
        if (current) return;
        db.prepare("INSERT INTO sessions VALUES (?, ?, 'idle', ?)").run(session, harness, now);
        db.prepare("INSERT INTO changes (session, kind, revision, at) VALUES (?, 'session', NULL, ?)").run(session, now);
      });
    },
    summary: (session, now) => {
      const record = read(session);
      return record ? summarize(record, now) : null;
    },
    close: () => db.close()
  };
}

// .github/extensions/completion/stop.mjs
function stopPolicy(record, run, limit = 4, now) {
  if (!record?.automatic || record.outcome) return { kind: "allow" };
  const current = record.criteria.filter(active);
  const ready = eligible(current);
  if (current.length && !ready && !current.some((c) => unresolved(c) && !pendingOn(record, c) && nextKind(c, now) === "agent")) {
    return { kind: "allow" };
  }
  if (run.count >= limit) return { kind: "limit" };
  const fingerprint = JSON.stringify(current.map((c) => [c.id, c.state, c.recheck]).sort());
  if (run.seen.includes(fingerprint)) return { kind: "stalled" };
  return { kind: "block", fingerprint, reason: ready ? "Criteria are settled. Read the completion record and record the outcome before stopping." : "Read the completion record. Advance any criterion that can proceed within existing permissions, then record evidence or the exact external blocker. Do not retry a blocked action without new input." };
}

// .github/extensions/completion/reminders.mjs
import { existsSync as existsSync2, readFileSync } from "node:fs";
import { join as join2 } from "node:path";
var MODES = ["safety-net", "always"];
var SKILL_NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/;
var OFF = { enabled: false, mode: "safety-net", skill: SKILL, source: null, warning: null };
function loadReminderSettings(directory = stateDirectory()) {
  const path = join2(directory, "settings.json");
  let text2;
  try {
    text2 = readFileSync(path, "utf8");
  } catch {
    return { ...OFF };
  }
  let reminders;
  try {
    reminders = JSON.parse(text2)?.reminders;
  } catch {
    return { ...OFF, warning: `Completion settings at ${path} are not valid JSON; reminders are off.` };
  }
  if (reminders === void 0) return { ...OFF };
  const valid = reminders && typeof reminders === "object" && !Array.isArray(reminders) && (reminders.enabled === void 0 || typeof reminders.enabled === "boolean") && (reminders.mode === void 0 || MODES.includes(reminders.mode)) && (reminders.skill === void 0 || typeof reminders.skill === "string" && SKILL_NAME.test(reminders.skill));
  if (!valid) return { ...OFF, warning: `Completion settings at ${path} have an invalid reminders entry; reminders are off.` };
  return {
    enabled: reminders.enabled === true,
    mode: reminders.mode ?? "safety-net",
    skill: reminders.skill ?? SKILL,
    source: "user settings",
    warning: null
  };
}

// openchamber/service.mjs
var shortcuts = [
  { id: "status", label: "Status", text: "Are we done? Summarize what's verified, what's still open, and who acts next. Flag any completion criteria that no longer match the work." },
  { id: "reassess", label: "Reassess completion", text: "Reassess the completion record. Review it against the scope we agreed and the relevant current evidence. Where the evidence justifies it, correct a stale goal, criteria, verdicts, handoffs or outcome, and check whether the session title can safely be improved. Keep approvals and completed work unless new in-scope evidence warrants reopening. This request does not authorize changes outside the session, such as posting, merging, releasing or deploying. Tell me what you changed and which genuine blockers remain." },
  { id: "continue", label: "Continue", text: "Pick up from where you stopped. Work through the remaining steps you can take and stop only if you hit a blocker or need my decision." },
  { id: "proposed-changes", label: "Show proposed changes", text: "Show me the changes you propose, in the form that fits the work: a mockup for a visual change, a diff for code or documents, the exact text of a draft, or the scoped commands and parameters for an operational change. If there is no proposal yet, say so. Do not apply, approve or publish anything." },
  { id: "follow-through", label: "Follow through until live", text: "If this session has a change to ship, carry it through the remaining review, merge, release, or rollout steps that apply. Get any required approvals and verify it's live on the intended target." }
];
var shortcutAliases = { recheck: "reassess", preview: "proposed-changes" };
var BASE_CAPABILITIES = { continuation: true, live: false, draftApproval: true, linkedGoals: true, shortcuts };
var sessionId = "ses[\\w-]{1,160}";
var sessionPattern = new RegExp(`^${sessionId}$`);
var panelRoute = new RegExp(`^/completion/(${sessionId})(/history)?$`);
var overviewLimit = 500;
var linkSessionStates = { "session-archived": "archived", "session-created": "idle", "turn-finished": "idle", "turn-failed": "idle" };
function createService({ token, upstream, store, sessions, fetch: fetch2 = globalThis.fetch, reminders = loadReminderSettings() }) {
  const credential = Buffer.from(`Bearer ${token}`);
  const api = sessionApi(store, reminders.enabled ? { reminders: () => null } : {});
  const CAPABILITIES = { ...BASE_CAPABILITIES, reminders: reminders.enabled };
  const wakeups = /* @__PURE__ */ new Map();
  async function approveDraft(session, command) {
    const state = api.read(session);
    const criterion = state.record?.criteria.find((item) => item.id === command.id);
    requireThat(
      criterion?.draft && criterion.revision === command.criterionRevision && criterion.state !== "retired",
      "The draft approval has changed. Review the current draft.",
      "stale"
    );
    if (criterion.draft.state === "pending") {
      api.update(session, {
        op: "approve-draft",
        id: criterion.id,
        criterionRevision: criterion.revision,
        expectedRevision: state.record.revision,
        reason: "Approved the displayed draft and destination in the panel."
      }, "user");
    } else if (criterion.draft.state !== "approved") {
      return state;
    }
    const key = JSON.stringify([session, criterion.id, criterion.revision]);
    let wake = wakeups.get(key);
    if (!wake) {
      wake = sessions.send(session, `The user approved draft ${JSON.stringify(criterion.id)} at criterion revision ${criterion.revision} in the Completion panel. Read the record and follow the draft delivery procedure in the completion-criteria skill. No further chat approval is needed.`).finally(() => wakeups.delete(key));
      wakeups.set(key, wake);
    }
    try {
      await wake;
    } catch {
      throw new CompletionError("wake", "Approval was saved, but the session could not be notified. Use Resume send to notify it again.");
    }
    return api.read(session);
  }
  async function verifiedSession(session) {
    const target = await fetch2(new URL(`/api/session/${session}`, upstream), {
      headers: { authorization: `Bearer ${token}` },
      redirect: "error",
      signal: AbortSignal.timeout(5e3)
    });
    const verified = target.ok ? (await target.json()).data : null;
    return verified?.id === session ? verified : null;
  }
  async function nudgeable(session) {
    const view2 = store.view(session);
    if (!view2 || view2.harness !== "opencode" || view2.parent || classify(view2) !== "needs-agent") return false;
    const verified = await verifiedSession(session);
    if (!verified || verified.time?.archived !== void 0 || verified.parentID) return false;
    return (await sessions.status(session)).status === "idle";
  }
  async function start(session) {
    if ((await sessions.status(session)).status !== "idle") return;
    const result = stopPolicy(store.read(session), { count: 0, seen: [] });
    if (result.kind === "block") await sessions.send(session, result.reason);
  }
  async function bodyText(request, limit) {
    const chunks = [];
    let size = 0;
    for await (const chunk of request.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      requireThat(size <= limit, "Request is too large.");
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString("utf8");
  }
  async function body(request, limit = 65536) {
    const text2 = await bodyText(request, limit);
    try {
      return JSON.parse(text2);
    } catch {
      throw new CompletionError("invalid", "Malformed JSON.");
    }
  }
  return createServer({ requestTimeout: 1e4 }, async (request, response) => {
    const json = (status, data) => response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(data));
    const supplied = Buffer.from(request.headers.authorization ?? "");
    if (supplied.length !== credential.length || !timingSafeEqual(supplied, credential)) return json(401, { error: "Unauthorized" });
    const url = new URL(request.url ?? "/", "http://localhost");
    if (request.method === "GET" && url.pathname === "/health") return json(200, { ok: true });
    try {
      if (request.method === "POST" && url.pathname === SESSION_EVENTS_PATH) {
        const delivery = readSessionEventRequest(await bodyText(request, 65536));
        requireThat(delivery && sessionPattern.test(delivery.event.session.id), "Invalid session event.");
        const { session: { id: id2, parentId }, type, linked } = delivery.event;
        if (type === "session-deleted") store.deleteRecord(id2);
        else store.mirrorLinks(id2, linked, void 0, {
          harness: "opencode",
          state: linkSessionStates[type] ?? "active",
          parent: typeof parentId === "string" && sessionPattern.test(parentId) ? parentId : null
        });
        return json(200, { ok: true });
      }
      if (request.method === "POST" && url.pathname === "/overview") {
        const { sessions: sessions2 } = await body(request, 96 * 1024) ?? {};
        requireThat(
          Array.isArray(sessions2) && sessions2.length <= overviewLimit && sessions2.every((id2) => typeof id2 === "string" && sessionPattern.test(id2)),
          `Expected a sessions array of at most ${overviewLimit} session IDs.`
        );
        const now = (/* @__PURE__ */ new Date()).toISOString();
        const views = [...new Set(sessions2)].map((id2) => store.view(id2, now));
        return json(200, { records: ownRecords(views, "opencode") });
      }
      if (request.method === "POST" && url.pathname === "/nudge") {
        const { sessions: ids } = await body(request, 96 * 1024) ?? {};
        requireThat(
          Array.isArray(ids) && ids.length > 0 && ids.length <= overviewLimit && ids.every((id2) => typeof id2 === "string" && sessionPattern.test(id2)),
          `Expected a sessions array of 1 to ${overviewLimit} session IDs.`
        );
        const nudged = [];
        const skipped = [];
        for (const session2 of new Set(ids)) {
          try {
            if (!await nudgeable(session2)) {
              skipped.push(session2);
              continue;
            }
            await sessions.send(session2, NUDGE_PROMPT);
            nudged.push({ session: session2, at: store.recordNudge(session2) });
          } catch {
            skipped.push(session2);
          }
        }
        return json(200, { nudged, skipped });
      }
      const route = panelRoute.exec(url.pathname);
      if (!route || request.method !== "GET" && !(request.method === "POST" && !route[2])) return json(404, { error: "Unknown Completion request" });
      const [, session, history] = route;
      const command = request.method === "POST" ? await body(request) : void 0;
      const target = await fetch2(new URL(`/api/session/${session}`, upstream), {
        headers: { authorization: `Bearer ${token}` },
        redirect: "error",
        signal: AbortSignal.timeout(5e3)
      });
      if (target.status === 404) return json(404, { error: "This session is not available on the connected OpenCode server." });
      const verified = target.ok ? (await target.json()).data : null;
      if (verified?.id !== session) return json(502, { error: "Could not verify the OpenCode session." });
      if (history) return json(200, api.history(session));
      if (command) {
        if (command.op === "shortcut" || command.op === "approve-draft") {
          requireThat(verified.time?.archived === void 0, "Unarchive this session before sending it a command.");
          if (command.op === "approve-draft") return json(200, { ...await approveDraft(session, command), capabilities: CAPABILITIES });
          const id2 = Object.hasOwn(shortcutAliases, command.id) ? shortcutAliases[command.id] : command.id;
          const shortcut = shortcuts.find((item) => item.id === id2);
          requireThat(shortcut, "Unknown session shortcut.");
          try {
            await sessions.send(session, shortcut.text);
          } catch {
            throw new CompletionError("wake", `OpenChamber could not send ${shortcut.label}.`);
          }
          return json(200, { ...api.read(session), capabilities: CAPABILITIES });
        }
        const result = api.update(session, command, "user");
        if (command.op === "verdict" && result.record.revision !== command.expectedRevision && verified.time?.archived === void 0) {
          try {
            await sessions.send(session, "The user recorded a criterion decision in the Completion panel. Read the completion record and continue based on the saved decision.");
          } catch {
            throw new CompletionError("wake", "Decision was saved, but the session could not be notified. Use Continue to resume it.");
          }
        }
        if (command.op === "automatic" && command.enabled === true && verified.time?.archived === void 0 && verified.outcome === "succeeded") {
          void start(session).catch((error) => process.emitWarning("Completion could not start an OpenChamber continuation: " + error.name));
        }
        return json(200, { ...result, capabilities: CAPABILITIES });
      }
      return json(200, { ...api.read(session), capabilities: CAPABILITIES });
    } catch (error) {
      if (error instanceof CompletionError) return json(error.code === "stale" ? 409 : 400, { error: error.message });
      return json(503, { error: "Completion State is unavailable." });
    }
  });
}
if (process.env.OPENCHAMBER_SERVICE_TOKEN) {
  const token = process.env.OPENCHAMBER_SERVICE_TOKEN;
  const upstream = process.env.OPENCHAMBER_OPENCODE_URL;
  const port = Number(process.env.OPENCHAMBER_SERVICE_PORT);
  if (!upstream || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error("OpenChamber service configuration is unavailable");
  const { sessions } = createServiceHost({ env: process.env });
  createService({ token, upstream, store: openStore(databasePath()), sessions }).listen(port, "127.0.0.1");
}
export {
  BASE_CAPABILITIES,
  createService
};
