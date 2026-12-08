const $ = id => document.getElementById(id);
// Copilot serves this page from a loopback server; OpenChamber installs a bridge to its host service.
const key = location.hash.slice(1);
const host = globalThis.completionHost ?? {
  live: true,
  async request(path, command) {
    const options = { headers: { "X-Completion-Key": key } };
    if (command) {
      options.method = "POST";
      options.headers["Content-Type"] = "application/json";
      options.body = JSON.stringify(command);
    }
    const response = await fetch(path, options);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    return data;
  },
};
let snapshot;
let edit;
let requestVersion = 0;
let sessionVersion = 0;
let historyVersion = 0;
let nextRowId = 0;
const labels = {
  completed: "Completed", abandoned: "Abandoned", "not-ours": "Not ours", "needs-user": "Needs user",
  "needs-agent": "Needs agent", "waiting-on-others": "Waiting on others",
};

function node(tag, value = "", className) {
  const el = document.createElement(tag);
  el.textContent = value;
  if (className) el.className = className;
  return el;
}

function evidenceLink(value, title) {
  const el = node("a", title);
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return node("span", title);
  el.href = url.href;
  el.target = "_blank";
  el.rel = "noopener noreferrer";
  if (host.openUrl) el.addEventListener("click", event => {
    event.preventDefault();
    host.openUrl(url.href).catch(error => message($("error"), error.message));
  });
  return el;
}

function message(el, value) {
  el.textContent = value;
  el.hidden = !value;
}

const request = (path, command) => host.request(path, command);
let actionError = "";

async function runAction(control, command) {
  const session = sessionVersion;
  control.disabled = true;
  actionError = "";
  try {
    await request("/state", command);
  } catch (error) {
    if (session === sessionVersion) actionError = error.message;
  } finally {
    if (session === sessionVersion) {
      await refresh();
      control.disabled = false;
    }
  }
}

function begin(title, prepare, statement, scope) {
  edit = { revision: snapshot.record.revision, prepare, focus: rowFocus() };
  $("edit-title").textContent = title;
  $("edit-reason").value = "";
  const editing = statement !== undefined;
  $("edit-statement-label").hidden = !editing;
  $("edit-statement").required = editing;
  $("edit-statement").value = statement ?? "";
  $("edit-scope").hidden = !scope;
  $("scope-include").value = scope?.include.join("\n") ?? "";
  $("scope-exclude").value = scope?.exclude.join("\n") ?? "";
  message($("edit-error"), "");
  $("edit").showModal();
}

function button(title, run) {
  const el = node("button", title);
  el.addEventListener("click", run);
  return el;
}

const iconPaths = {
  chevron: "m5 6 3 3 3-3",
  open: "M14 8a6 6 0 1 1-12 0 6 6 0 1 1 12 0Z",
  met: "M14 8a6 6 0 1 1-12 0 6 6 0 1 1 12 0ZM5 8l2 2 4-4",
  waived: "M14 8a6 6 0 1 1-12 0 6 6 0 1 1 12 0ZM4 12l8-8",
  user: "M10.5 4.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0ZM3 14v-1a5 5 0 0 1 10 0v1",
  waiting: "M14 8a6 6 0 1 1-12 0 6 6 0 1 1 12 0ZM8 4.5V8l2 1.5",
  recheck: "M13 8a5 5 0 1 1-1.5-3.6L13 6m0-4v4H9",
  overdue: "M8 2 1.5 14h13L8 2Zm0 4v3m0 2.5v.1",
  blocked: "M5 2h6l3 3v6l-3 3H5l-3-3V5Zm1 6h4",
  correct: "M3 11 11 3l2 2-8 8H3v-2Zm6.5-6.5 2 2",
  mark: "m3 8 3 3 7-7",
};

function icon(name) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", iconPaths[name]);
  svg.append(path);
  return svg;
}

function iconControl(name, title, part, run) {
  const tip = node("span", "", "icon-control");
  const control = button("", run);
  control.className = `icon-button ${name}`;
  control.dataset.part = part;
  control.setAttribute("aria-label", title);
  control.append(icon(name));
  const tooltip = node("span", title, "icon-tooltip");
  tooltip.setAttribute("aria-hidden", "true");
  control.addEventListener("blur", () => tip.classList.remove("show-tip", "hide-tip"));
  tip.addEventListener("pointerleave", () => tip.classList.remove("hide-tip"));
  tip.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      tip.classList.remove("show-tip");
      tip.classList.add("hide-tip");
    }
  });
  tip.append(control, tooltip);
  return tip;
}

function presentation(c, late) {
  const pending = c.recheck || c.state === "open" || c.state === "blocked";
  if (!pending) return { order: 3, name: c.state, status: c.state === "met" ? "Met" : "Waived" };
  const kind = late ? "agent" : c.next.kind;
  const actor = kind === "external" ? c.next.name : kind === "user" ? "You" : "Agent";
  const order = kind === "user" ? 0 : kind === "agent" ? 1 : 2;
  if (late) return { order, actor, name: "overdue", status: c.recheck ? "Overdue · Needs recheck" : "Overdue" };
  if (c.recheck) return { order, actor, name: "recheck", status: "Needs recheck" };
  if (kind === "user") return { order, actor, name: "user", status: "Needs you" };
  if (kind === "external") return { order, actor, name: "waiting", status: "Waiting" };
  if (c.state === "blocked") return { order, actor, name: "blocked", status: "Blocked" };
  return { order, actor, name: "open", status: "Open" };
}

function criterionRow(c, sources, view, late, expanded) {
  const article = node("article", "", "criterion");
  article.dataset.criterion = c.id;
  const row = node("div", "", "criterion-header");
  const detail = node("div", "", "criterion-detail");
  detail.id = `criterion-detail-${++nextRowId}`;
  const toggle = button("", () => expand(detail.hidden));
  toggle.className = "criterion-toggle";
  toggle.dataset.part = "toggle";
  toggle.setAttribute("aria-controls", detail.id);
  const title = node("span", c.statement, "criterion-title");
  toggle.append(icon("chevron"), title);
  const waitingActor = view.order === 2 ? view.actor?.trim() : "";
  let preview;
  if (waitingActor) {
    title.id = `${detail.id}-title`;
    preview = node("span", "", "criterion-preview");
    preview.id = `${detail.id}-preview`;
    preview.append(node("strong", waitingActor));
    const unblock = c.next.unblock?.trim();
    if (unblock) preview.append(` · ${unblock}`);
    toggle.classList.add("has-preview");
    toggle.setAttribute("aria-labelledby", title.id);
    toggle.append(preview);
  }
  function expand(open) {
    detail.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    article.classList.toggle("expanded", open);
    if (preview) {
      preview.hidden = open;
      if (open) toggle.removeAttribute("aria-describedby");
      else toggle.setAttribute("aria-describedby", preview.id);
    }
  }
  expand(expanded);
  const status = view.actor ? `${view.status} · Next: ${view.actor}` : view.status;
  const indicator = iconControl(view.name, status, "status", () => {
    indicator.classList.remove("hide-tip");
    indicator.classList.toggle("show-tip");
  });
  indicator.classList.add("criterion-status");
  row.append(indicator, toggle);
  article.append(row, detail);
  if (view.actor) {
    detail.append(node("p", `Next: ${view.actor}`));
    if (c.next.unblock) detail.append(node("p", `Unblock: ${c.next.unblock}`));
    detail.append(node("small", `${late && c.next.kind !== "agent" ? "Previous assignment" : "Assigned"} ${new Date(c.next.since).toLocaleString()}`));
    if (c.next.handoff) detail.append(evidenceLink(c.next.handoff, "Open handoff"));
  }
  if (c.dueAt) {
    detail.append(node("small", `${late ? "Overdue since" : "Due"} ${new Date(c.dueAt).toLocaleString()}`, late ? "wait" : ""));
  }
  if (c.draft) {
    const { state, target, text, url, error } = c.draft;
    const status = { pending: c.state === "waived" ? "Waived" : "Awaiting your approval", approved: "Approved · waiting to send", sending: "Sending…",
      posted: "Posted", failed: "Send failed" }[state];
    const draft = node("div", "", "draft-preview");
    draft.append(node("strong", status), evidenceLink(target, target), node("pre", text));
    if (error) draft.append(node("p", error, "wait"));
    if (url) draft.append(evidenceLink(url, "Open posted message"));
    if (state === "pending" && !snapshot.capabilities?.draftApproval) {
      draft.append(node("small", "Reply in the session to approve this draft."));
    }
    detail.append(draft);
  }
  if (c.verdict) {
    detail.append(node("small", `${c.recheck ? "Previous evidence · " : ""}${c.verdict.actor}: ${c.verdict.evidence}`));
    if (c.verdict.userDecision) detail.append(node("small", `Decided in session: “${c.verdict.userDecision}”`));
    if (c.verdict.url) detail.append(evidenceLink(c.verdict.url, "Open evidence"));
  }
  if (c.documentedBy) detail.append(evidenceLink(c.documentedBy, "Documented goal"));
  if (c.proposedMove) detail.append(evidenceLink(c.proposedMove.url, "Proposed goal move"));
  for (const ref of c.refs) {
    const source = sources.find(item => item.id === ref.source);
    if (source) {
      const line = node("small");
      line.append(evidenceLink(source.url, ref.anchor), ref.revision ? ` · ${ref.revision}` : "");
      detail.append(line);
    }
  }
  if (c.state !== "retired") {
    const controls = node("div", "", "criterion-actions");
    const draftState = c.draft?.state;
    if (snapshot.capabilities?.draftApproval && ["pending", "approved"].includes(draftState) && c.state !== "waived") {
      const approve = iconControl("mark", draftState === "pending" ? "Approve and send" : "Resume send", "approve-draft", event =>
        runAction(event.currentTarget, { op: "approve-draft", id: c.id, criterionRevision: c.revision }));
      approve.classList.add("draft-action");
      controls.append(approve);
    }
    if (!c.draft || draftState === "pending") controls.append(iconControl("correct", "Correct", "correct", () => begin("Correct criterion", (reason, statement) => ({
      op: "criterion", id: c.id, statement, check: c.check, group: c.group, reason,
    }), c.statement)));
    if (!c.draft && (c.state !== "met" || c.recheck)) controls.append(iconControl("mark", "Mark met", "mark", () => begin("Record evidence", reason => ({
      op: "verdict", id: c.id, result: "met", criterionRevision: c.revision, evidence: reason, reason,
    }))));
    if (c.state !== "waived" && (!c.draft || ["pending", "failed"].includes(draftState))) controls.append(iconControl("waived", "Waive", "waive", () => begin("Waive criterion", reason => ({
      op: "verdict", id: c.id, result: "waived", criterionRevision: c.revision, evidence: reason, reason,
    }))));
    row.append(controls);
  }
  for (const link of detail.querySelectorAll("a")) link.dataset.part = JSON.stringify([link.textContent, link.href]);
  return article;
}

function labelLine(labels) {
  return node("small", labels.map(l => `${l.namespace}/${l.id}: ${l.value}`).join(" · "), "labels");
}

function appendRecordMetadata(container, labels, sources) {
  const metadata = node("dl", "", "record-metadata");
  if (labels.length) {
    const chips = node("dd", "", "record-labels");
    for (const { namespace, id, value } of labels) {
      const chip = node("span", "", "record-label");
      const name = id.replaceAll("-", " ").replace(/^./, first => first.toUpperCase());
      chip.title = `${namespace}/${id}`;
      chip.append(node("small", name), node("span", value));
      chips.append(chip);
    }
    metadata.append(node("dt", "Labels"), chips);
  }
  if (sources.length) {
    const links = node("dd", "", "record-sources");
    const kinds = { conversation: "Conversation", "work-item": "Work item", document: "Document" };
    for (const source of sources) {
      const line = node("div");
      line.append(evidenceLink(source.url, source.ask), node("small", kinds[source.kind] ?? "Goal source"));
      links.append(line);
    }
    metadata.append(node("dt", "Sources"), links);
  }
  if (metadata.childElementCount) container.append(metadata);
}

function rowFocus() {
  const active = document.activeElement;
  const criterion = active?.closest(".criterion");
  return criterion && { id: criterion.dataset.criterion, part: active.dataset.part };
}

function restoreRowFocus(focus) {
  if (!focus) return;
  const row = [...$("groups").querySelectorAll(".criterion")].find(el => el.dataset.criterion === focus.id);
  const target = row && [...row.querySelectorAll("[data-part]")].find(el => el.dataset.part === focus.part);
  (target?.getClientRects().length ? target : row?.querySelector(".criterion-toggle"))?.focus({ preventScroll: true });
}

function appendGroup(section, group) {
  const body = node("div", "", "criterion-group");
  body.append(node("h3", group.title));
  if (group.summary) body.append(node("p", group.summary));
  if (group.labels?.length) body.append(labelLine(group.labels));
  section.append(body);
  return body;
}

function renderCriteria(record, summary, open) {
  const late = new Set(summary.overdue);
  const groups = new Map(summary.groups.map(group => [group.id, group]));
  const unused = new Set(groups.keys());
  const buckets = Array.from({ length: 4 }, () => new Map());
  for (const c of record.criteria) {
    if (c.state === "retired") continue;
    const view = presentation(c, late.has(c.id));
    const bucket = buckets[view.order];
    if (!bucket.has(c.group)) bucket.set(c.group, []);
    bucket.get(c.group).push({ c, view });
  }
  const sections = [
    ["Needs action", [0, 1]], ["Waiting on others", [2]], ["Resolved", [3]],
  ];
  for (const [title, orders] of sections) {
    const section = node("section", "", "criterion-section");
    section.append(node("h2", title));
    let groupId;
    let body;
    // Keep user work ahead of agent work, even if a logical group has both.
    for (const order of orders) {
      for (const id of [...groups.keys(), null]) {
        for (const { c, view } of buckets[order].get(id) ?? []) {
          if (id !== groupId) {
            groupId = id;
            body = id === null ? section : appendGroup(section, groups.get(id));
            unused.delete(id);
          }
          body.append(criterionRow(c, record.sources, view, late.has(c.id), open.has(c.id)));
        }
      }
    }
    if (section.childElementCount > 1) $("groups").append(section);
  }
  if (unused.size) {
    const section = node("section", "", "criterion-section");
    section.append(node("h2", "Groups without active criteria"));
    for (const id of unused) appendGroup(section, groups.get(id));
    $("groups").append(section);
  }
}

function sessionGoal(record) {
  if (record.goal) return record.goal;
  const sources = record.sources.filter(source => !source.removed);
  const initiatingAsk = sources.find(source => source.role === "initiating")?.ask?.trim();
  const sourceAsk = initiatingAsk || (sources.length === 1 ? sources[0].ask?.trim() : "");
  if (sourceAsk) return sourceAsk;
  const criteria = record.criteria.filter(criterion => criterion.state !== "retired");
  return criteria.length === 1 ? criteria[0].statement : "";
}

function appendQuickActions(container) {
  const shortcuts = snapshot.capabilities?.shortcuts ?? [];
  if (!shortcuts.length) return;
  const group = node("section", "", "quick-actions");
  const title = node("h2", "Quick Actions");
  title.id = "quick-actions-title";
  group.setAttribute("role", "group");
  group.setAttribute("aria-labelledby", title.id);
  const buttons = node("div", "", "row");
  buttons.append(...shortcuts.map(({ id, label }) => button(label, event =>
    runAction(event.currentTarget, { op: "shortcut", id }))));
  group.append(title, buttons);
  container.append(group);
}

function render() {
  const { record, summary } = snapshot;
  $("automatic-control").hidden = snapshot.capabilities?.continuation === false;
  $("automatic").disabled = false;
  $("automatic").checked = record?.automatic ?? false;
  $("overview").replaceChildren();
  const focus = rowFocus();
  const open = new Set([...$("groups").querySelectorAll(".criterion.expanded")].map(el => el.dataset.criterion));
  $("groups").replaceChildren();
  const sourceBody = $("sources").querySelector("div");
  sourceBody.replaceChildren();
  if (!record) {
    $("overview").append(node("p", "No completion record yet. Ask the session to track the outcomes for this work."));
    appendQuickActions($("overview"));
    return;
  }
  const goal = sessionGoal(record);
  const goalBlock = node("div", "", "session-goal");
  goalBlock.append(node("h2", "Session goal"), node("p", goal || "No session goal recorded.", goal ? "" : "muted"));
  $("overview").append(goalBlock);
  appendQuickActions($("overview"));
  $("overview").append(node("h2", labels[summary.headline], summary.headline === "completed" ? "done" : ""),
    node("p", record.outcome?.reason ?? record.status));
  if (summary.ready && !record.outcome) $("overview").append(node("p", "Criteria are settled. No outcome has been recorded."));
  if (summary.overdue?.length) $("overview").append(node("p", `${summary.overdue.length} overdue criterion(s).`, "wait"));
  if (record.guidance) $("overview").append(node("small", `Guidance from ${record.guidance.consumer}: ${record.guidance.ref}`));
  const sources = record.sources.filter(source => !source.removed);
  appendRecordMetadata($("overview"), record.labels ?? [], sources);
  renderCriteria(record, summary, open);
  restoreRowFocus(focus);
  for (const source of sources) {
    const el = node("div", "", "row");
    el.append(evidenceLink(source.url, source.ask), source.scopeNote ? ` · ${source.scopeNote}` : "",
      source.identity ? node("small", source.identity) : "");
    const anchors = id => $(id).value.split("\n").map(line => line.trim()).filter(Boolean);
    el.append(button("Set scope", () => begin("Set goal source scope", reason => ({
      op: "scope", id: source.id, include: anchors("scope-include"), exclude: anchors("scope-exclude"), note: reason, reason,
    }), undefined, source)), button("Remove", () => begin("Remove goal source", reason => ({
      op: "remove-source", id: source.id, reason,
    }))));
    sourceBody.append(el);
  }
}

async function refresh() {
  const version = ++requestVersion;
  try {
    const current = await request("/state");
    if (version !== requestVersion) return;
    // OpenChamber polls even when the record is unchanged. Deadlines can change without a write.
    const changed = !snapshot || current.record?.revision !== snapshot.record?.revision ||
      current.summary?.overdue.join() !== snapshot.summary?.overdue.join();
    snapshot = current;
    if (changed) render();
    message($("error"), actionError);
    if ($("history").open) await refreshHistory();
  } catch (error) {
    if (version === requestVersion) message($("error"), error.message);
  }
}

async function refreshHistory() {
  const target = $("history").querySelector("div");
  const version = ++historyVersion;
  try {
    const events = await request("/history");
    if (version !== historyVersion) return;
    target.replaceChildren(...events.reverse().map(event => node("p",
      `${new Date(event.at).toLocaleString()} · ${event.actor} · ${event.operation}: ${event.reason}`)));
  } catch (error) {
    if (version === historyVersion) target.textContent = error.message;
  }
}

$("history").addEventListener("toggle", () => { if ($("history").open) void refreshHistory(); });
$("automatic").addEventListener("change", async () => {
  const enabled = $("automatic").checked;
  $("automatic").disabled = true;
  try {
    await request("/state", { op: "automatic", expectedRevision: snapshot.record?.revision ?? 0,
      enabled, reason: enabled ? "Enabled automatic continuation" : "Disabled automatic continuation" });
    await refresh();
  } catch (error) {
    await refresh();
    $("automatic").checked = snapshot?.record?.automatic ?? false;
    message($("error"), error.message);
  } finally {
    $("automatic").disabled = false;
  }
});
const editDialog = $("edit");
const saveButton = $("save");
$("cancel").addEventListener("click", () => editDialog.close());
editDialog.addEventListener("close", () => {
  if (!editDialog.open && document.activeElement === document.body) restoreRowFocus(edit?.focus);
});
async function saveEdit() {
  if (!editDialog.open || saveButton.disabled) return;
  // The panel can run in an iframe that cannot submit forms.
  for (const field of editDialog.querySelectorAll("input, textarea")) {
    if (!field.reportValidity()) return;
  }
  const pending = edit;
  const session = sessionVersion;
  saveButton.disabled = true;
  try {
    const command = pending.prepare($("edit-reason").value, $("edit-statement").value);
    await request("/state", { ...command, expectedRevision: pending.revision });
    if (session !== sessionVersion) return;
    if (edit === pending) editDialog.close();
    await refresh();
  } catch (error) {
    if (session !== sessionVersion) return;
    if (edit === pending) message($("edit-error"), error.message);
    await refresh();
  } finally {
    if (session === sessionVersion) saveButton.disabled = false;
  }
}
saveButton.addEventListener("click", saveEdit);
editDialog.addEventListener("keydown", event => {
  if (event.key !== "Enter" || event.isComposing) return;
  const { target } = event;
  if (!target.matches("input") && !(target.matches("textarea") && (event.ctrlKey || event.metaKey))) return;
  event.preventDefault();
  void saveEdit();
});
if (host.live) {
  const stream = new EventSource(`/events?key=${encodeURIComponent(key)}`);
  stream.onopen = stream.onmessage = refresh;
  stream.onerror = () => message($("error"), "Live updates disconnected. Reconnecting…");
} else {
  host.onSession?.(() => {
    sessionVersion++;
    historyVersion++;
    snapshot = undefined;
    actionError = "";
    edit = undefined;
    editDialog.close();
    saveButton.disabled = false;
    $("automatic").disabled = true;
    for (const id of ["sources", "history"]) {
      $(id).open = false;
      $(id).querySelector("div").replaceChildren();
    }
    for (const id of ["overview", "groups"]) $(id).replaceChildren();
    message($("error"), "");
    void refresh();
  });
  setInterval(() => { if (document.visibilityState === "visible" && !$("edit").open) void refresh(); }, 3000);
}
void refresh();
