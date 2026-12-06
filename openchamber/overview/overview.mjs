import { connectHost } from "@openchamber/sdk";
import { card, classify, columns, facets, facetValue, filter, recent } from "../../.github/extensions/completion/overview.mjs";

const host = connectHost();
const $ = id => document.getElementById(id);
const project = $("project");
const status = $("status");
const filterStorageKey = "overview-filters";
let projectId = "";
let requestVersion = 0;
let refreshing = false;
let visibleRecords = [];
let facetControls = [];
let hasSnapshot = false;
let displayed = "";
let projectsSubscribed = false;
let filterStorageOptions;
let selectionChanged = false;

function node(tag, text, className) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (className) el.className = className;
  return el;
}

function showError(message) {
  $("error").textContent = message;
  $("error").hidden = !message;
}

function selected() {
  const values = Object.create(null);
  for (const [key, encoded] of new URLSearchParams(location.hash.slice(1))) {
    if (encoded === "missing" || encoded.startsWith("value:")) {
      (values[key] ??= []).push(encoded === "missing" ? null : encoded.slice(6));
    }
  }
  return values;
}

function saveSelection(selection) {
  selectionChanged = true;
  const params = new URLSearchParams();
  for (const [key, values] of Object.entries(selection)) {
    for (const value of values) params.append(key, value === null ? "missing" : `value:${value}`);
  }
  location.hash = params.toString();
}

function renderFacets(records) {
  facetControls = [];
  const fields = facets(records).map(({ key, label, values }) => {
    const field = node("fieldset");
    field.append(node("legend", label));
    for (const { value, count } of values) {
      const option = node("label");
      const input = node("input");
      input.type = "checkbox";
      facetControls.push({ key, value, input });
      input.addEventListener("change", () => {
        const selection = selected();
        const choices = new Set(selection[key]);
        if (input.checked) choices.add(value);
        else choices.delete(value);
        selection[key] = [...choices];
        saveSelection(selection);
      });
      option.append(input, node("span", `${facetValue(key, value)} (${count})`));
      field.append(option);
    }
    return field;
  });
  $("facets").replaceChildren(...fields);
}

function renderCard(view) {
  const { session, title, meta, badges, url } = card(view);
  const entry = node("article");
  const open = node("button", title, "card-title");
  open.type = "button";
  open.title = title;
  open.addEventListener("click", () => host.openSession(session).catch(error => showError(error.message)));
  const heading = node("h3");
  heading.append(open);
  entry.append(heading);
  if (meta) {
    const line = node("p", meta, "meta");
    line.title = meta;
    entry.append(line);
  }
  const footer = node("footer");
  for (const badge of badges) footer.append(node("span", badge, "badge"));
  const source = URL.parse(url);
  if (source && ["http:", "https:"].includes(source.protocol) && !source.username && !source.password) {
    const link = node("a", "source");
    link.href = source.href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.addEventListener("click", event => {
      event.preventDefault();
      host.openUrl(source.href).catch(error => showError(error.message));
    });
    footer.append(link);
  }
  if (footer.childNodes.length) entry.append(footer);
  return entry;
}

function renderResults() {
  const selection = selected();
  const filtering = Object.keys(selection).length > 0;
  for (const { key, value, input } of facetControls) input.checked = selection[key]?.includes(value) ?? false;
  $("clear").hidden = !filtering;
  $("filters").hidden = !facetControls.length && !filtering;
  const grouped = Object.fromEntries(Object.keys(columns).map(key => [key, []]));
  for (const view of filter(visibleRecords, selection)) grouped[classify(view)].push(view);
  for (const [key, views] of Object.entries(grouped)) {
    $(key).replaceChildren(...(views.length ? views.map(renderCard) : [node("p", "No records", "meta")]));
  }
  $("resolved-heading").textContent = `Resolved (${grouped.resolved.length}) · last 7 days`;
  $("columns").hidden = !hasSnapshot;
}

function setRecords(records) {
  visibleRecords = recent(records);
  // A terminal record can age off the board even if every record is unchanged.
  const snapshot = JSON.stringify([records, visibleRecords.map(view => view.session)]);
  if (displayed === snapshot) return;
  displayed = snapshot;
  renderFacets(records);
  renderResults();
}

async function readBatch(sessions) {
  try {
    const response = await host.serviceRequest({ method: "POST", path: "/overview", body: JSON.stringify({ sessions }) });
    const data = JSON.parse(response.body);
    if (response.status !== 200) throw new Error(data.error ?? "Completion is unavailable.");
    return data.records;
  } catch (error) {
    if (error.code !== "RESPONSE_TOO_LARGE" || sessions.length < 2) throw error;
    const middle = Math.floor(sessions.length / 2);
    return [...await readBatch(sessions.slice(0, middle)), ...await readBatch(sessions.slice(middle))];
  }
}

async function refresh() {
  if (!projectId || refreshing) return;
  const version = ++requestVersion;
  refreshing = true;
  showError("");
  if (!hasSnapshot) status.textContent = "Loading sessions…";
  try {
    const { state, sessions } = await host.listSessions(projectId);
    if (version !== requestVersion) return;
    const views = [];
    // Stay below the host request size limit even with maximum-length session identifiers.
    const batchSize = 300;
    for (let start = 0; start < sessions.length; start += batchSize) {
      views.push(...await readBatch(sessions.slice(start, start + batchSize).map(session => session.id)));
      if (version !== requestVersion) return;
    }
    hasSnapshot = state === "ready" || sessions.length > 0;
    $("columns").hidden = !hasSnapshot;
    setRecords(views);
    status.textContent = {
      error: "Some sessions could not be loaded.",
      loading: "Loading sessions…",
      ready: visibleRecords.length ? "" : "No current completion records for this project.",
    }[state];
  } catch (error) {
    if (version !== requestVersion) return;
    status.textContent = hasSnapshot ? "Showing records from the last successful refresh." : "";
    showError(error.message);
  } finally {
    if (version === requestVersion) refreshing = false;
  }
}

function selectProject(id) {
  if (id === projectId) return;
  projectId = id;
  requestVersion++;
  refreshing = false;
  hasSnapshot = false;
  $("refresh").disabled = !id;
  $("columns").hidden = true;
  $("resolved-heading").closest("details").open = false;
  setRecords([]);
  if (id) void refresh();
}

project.addEventListener("change", () => selectProject(project.value));
$("refresh").addEventListener("click", refresh);
$("clear").addEventListener("click", event => {
  event.preventDefault();
  saveSelection({});
});
window.addEventListener("hashchange", () => {
  selectionChanged = true;
  renderResults();
  // The host can remount the page with a fresh URL (including relay srcdoc frames).
  void host.storage.set(filterStorageKey, location.hash, filterStorageOptions).catch(() => {});
});

host.onReady(({ theme, directory, features }) => {
  document.documentElement.dataset.colorMode = theme.mode;
  if (projectsSubscribed) return;
  projectsSubscribed = true;
  filterStorageOptions = features?.deviceStorage ? { scope: "device" } : undefined;
  if (!location.hash) {
    void host.storage.get(filterStorageKey, filterStorageOptions).then(hash => {
      if (!selectionChanged && !location.hash && typeof hash === "string" && hash.startsWith("#")) location.hash = hash;
    }).catch(() => {});
  }
  void host.onProjects(({ state, projects }) => {
    project.replaceChildren(...projects.map(({ id, name }) => new Option(name, id)));
    project.disabled = !projects.length;
    const current = projects.find(({ id }) => id === projectId) ?? projects.find(item => item.directory === directory);
    project.value = current?.id ?? projects[0]?.id ?? "";
    selectProject(project.value);
    if (!projects.length) {
      status.textContent = { loading: "Loading projects…", ready: "No projects available.", error: "Projects could not be loaded." }[state];
    }
  }).catch(error => {
    projectsSubscribed = false;
    status.textContent = "";
    showError(error.message);
  });
});

const timer = setInterval(() => {
  if (!document.hidden && !document.activeElement?.matches("input, select, textarea, [contenteditable]")) void refresh();
}, 10_000);
window.addEventListener("pagehide", () => {
  clearInterval(timer);
  host.dispose();
}, { once: true });
