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

function begin(title, prepare, statement, scope) {
  edit = { revision: snapshot.record.revision, prepare };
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

function criterionRow(c, sources) {
  const article = node("article");
  const row = node("div", "", "row");
  row.append(node("strong", c.statement), node("span", c.recheck ? "Needs recheck" : c.state, "badge"));
  article.append(row);
  if (c.state === "open" || c.state === "blocked" || c.recheck) {
    const actor = c.next.kind === "external" ? c.next.name : c.next.kind === "user" ? "You" : "Agent";
    article.append(node("p", `${actor}${c.next.unblock ? `: ${c.next.unblock}` : ""}`),
      node("small", `Assigned ${new Date(c.next.since).toLocaleString()}`));
    if (c.next.handoff) article.append(evidenceLink(c.next.handoff, "Open handoff"));
  }
  if (c.dueAt) {
    const late = snapshot.summary.overdue?.includes(c.id);
    article.append(node("small", `${late ? "Overdue since" : "Due"} ${new Date(c.dueAt).toLocaleString()}`, late ? "wait" : ""));
  }
  if (c.verdict) {
    article.append(node("small", `${c.verdict.actor}: ${c.verdict.evidence}`));
    if (c.verdict.url) article.append(evidenceLink(c.verdict.url, "Open evidence"));
  }
  if (c.documentedBy) article.append(evidenceLink(c.documentedBy, "Documented goal"));
  if (c.proposedMove) article.append(evidenceLink(c.proposedMove.url, "Proposed goal move"));
  for (const ref of c.refs) {
    const source = sources.find(item => item.id === ref.source);
    if (source) {
      const line = node("small");
      line.append(evidenceLink(source.url, ref.anchor), ref.revision ? ` · ${ref.revision}` : "");
      article.append(line);
    }
  }
  if (c.state !== "retired") {
    const controls = node("div", "", "row");
    controls.append(button("Correct", () => begin("Correct criterion", (reason, statement) => ({
      op: "criterion", id: c.id, statement, check: c.check, group: c.group, reason,
    }), c.statement)));
    if (c.state !== "met" || c.recheck) controls.append(button("Mark met", () => begin("Record evidence", reason => ({
      op: "verdict", id: c.id, result: "met", criterionRevision: c.revision, evidence: reason, reason,
    }))));
    if (c.state !== "waived") controls.append(button("Waive", () => begin("Waive criterion", reason => ({
      op: "verdict", id: c.id, result: "waived", criterionRevision: c.revision, evidence: reason, reason,
    }))));
    article.append(controls);
  }
  return article;
}

function labelLine(labels) {
  return node("small", labels.map(l => `${l.namespace}/${l.id}: ${l.value}`).join(" · "), "labels");
}

function render() {
  const { record, summary } = snapshot;
  $("automatic-control").hidden = snapshot.capabilities?.continuation === false;
  $("automatic").disabled = false;
  $("automatic").checked = record?.automatic ?? false;
  $("overview").replaceChildren();
  const open = new Set([...$("groups").querySelectorAll("details[open]")].map(el => el.dataset.group));
  $("groups").replaceChildren();
  const sourceBody = $("sources").querySelector("div");
  sourceBody.replaceChildren();
  if (!record) {
    $("overview").append(node("p", "No completion record yet. Ask the session to track the outcomes for this work."));
    return;
  }
  $("overview").append(node("h2", labels[summary.headline], summary.headline === "completed" ? "done" : ""),
    node("p", record.outcome?.reason ?? record.status));
  if (summary.ready && !record.outcome) $("overview").append(node("p", "Criteria are settled. No outcome has been recorded."));
  if (summary.overdue?.length) $("overview").append(node("p", `${summary.overdue.length} overdue criterion(s).`, "wait"));
  if (record.guidance) $("overview").append(node("small", `Guidance from ${record.guidance.consumer}: ${record.guidance.ref}`));
  if (record.labels?.length) $("overview").append(labelLine(record.labels));
  if (record.outcome) $("overview").append(button("Reopen", () => begin("Reopen completion", reason => ({ op: "reopen", reason }))));
  for (const g of [...summary.groups, { id: null, title: "Ungrouped" }]) {
    const criteria = record.criteria.filter(c => c.group === g.id && c.state !== "retired");
    if (!g.id && !criteria.length) continue;
    const block = node("details");
    block.dataset.group = g.id ?? "";
    block.open = open.has(block.dataset.group) || (!open.size && !g.complete);
    const title = node("summary", g.title);
    title.append(node("span", g.complete ? "Complete" : criteria.length ? "Open" : "No active criteria",
      `badge ${g.complete ? "done" : "wait"}`));
    block.append(title);
    if (g.summary) block.append(node("div", g.summary));
    if (g.labels?.length) block.append(labelLine(g.labels));
    block.append(...criteria.map(c => criterionRow(c, record.sources)));
    $("groups").append(block);
  }
  for (const source of record.sources.filter(s => !s.removed)) {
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
    snapshot = current;
    render();
    message($("error"), "");
    if ($("history").open) await refreshHistory();
  } catch (error) {
    if (version === requestVersion) message($("error"), error.message);
  }
}

async function refreshHistory() {
  const target = $("history").querySelector("div");
  try {
    const events = await request("/history");
    target.replaceChildren(...events.reverse().map(event => node("p",
      `${new Date(event.at).toLocaleString()} · ${event.actor} · ${event.operation}: ${event.reason}`)));
  } catch (error) {
    target.textContent = error.message;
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
    message($("error"), error.message);
  }
});
$("cancel").addEventListener("click", () => $("edit").close());
$("edit").querySelector("form").addEventListener("submit", async event => {
  event.preventDefault();
  const submit = event.submitter;
  submit.disabled = true;
  try {
    const command = edit.prepare($("edit-reason").value, $("edit-statement").value);
    await request("/state", { ...command, expectedRevision: edit.revision });
    $("edit").close();
    await refresh();
  } catch (error) {
    message($("edit-error"), error.message);
    await refresh();
  } finally {
    submit.disabled = false;
  }
});
if (host.live) {
  const stream = new EventSource(`/events?key=${encodeURIComponent(key)}`);
  stream.onopen = stream.onmessage = refresh;
  stream.onerror = () => message($("error"), "Live updates disconnected. Reconnecting…");
} else {
  host.onSession?.(() => void refresh());
  setInterval(() => { if (document.visibilityState === "visible" && !$("edit").open) void refresh(); }, 3000);
}
void refresh();
