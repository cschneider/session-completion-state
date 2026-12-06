import { connectHost } from "@openchamber/sdk";
import { card, classify, columns, facets, facetValue, filter, recent } from "../../.github/extensions/completion/overview.mjs";

const host = connectHost();
const $ = id => document.getElementById(id);
const project = $("project");
const status = $("status");
const filterStorageKey = "overview-filters";
const collapsibleGroups = new Map(["resolved", "archived"].map(key => [key, $(key).closest("details")]));
const expandedSources = new Set();
let projectId = "";
let requestVersion = 0;
let refreshing = false;
let visibleRecords = [];
let facetMenus = [];
let displayedFacets = "";
let hasSnapshot = false;
let displayed = "";
let projectsSubscribed = false;
let filterStorageOptions;
let preferencesChanged = false;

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

function preferences() {
  const selection = Object.create(null);
  const expanded = new Set();
  for (const [key, encoded] of new URLSearchParams(location.hash.slice(1))) {
    if (encoded.startsWith("value:")) (selection[key] ??= []).push(encoded.slice(6));
    if (key === "expanded" && collapsibleGroups.has(encoded)) expanded.add(encoded);
  }
  return { selection, expanded };
}

function savePreferences({ selection, expanded }) {
  preferencesChanged = true;
  const params = new URLSearchParams();
  for (const [key, values] of Object.entries(selection)) {
    for (const value of values) params.append(key, `value:${value}`);
  }
  for (const key of expanded) params.append("expanded", key);
  location.hash = params.toString();
}

function selectValue(key, value, checked) {
  const state = preferences();
  const { selection } = state;
  const choices = new Set(selection[key]);
  if (checked) choices.add(value);
  else choices.delete(value);
  selection[key] = [...choices];
  savePreferences(state);
}

const menuKey = key => key.includes("/") ? "labels" : key;

function renderFacets(menus) {
  const snapshot = JSON.stringify(menus);
  if (snapshot === displayedFacets) return;
  displayedFacets = snapshot;
  const previous = new Map(facetMenus.map(menu => [menu.key, menu]));
  const focused = document.activeElement;
  let nextFocus;
  facetMenus = menus.map(({ key, label, groups }) => {
    const dropdown = node("details", "", "facet");
    const summary = node("summary", label);
    const menu = node("div", "", "facet-options");
    const options = [];
    for (const group of groups) {
      const field = node("fieldset");
      const legend = node("legend", key === "labels" ? group.key : label);
      if (key !== "labels") legend.className = "visually-hidden";
      field.append(legend);
      for (const { value, count } of group.values) {
        const option = node("label");
        const input = node("input");
        input.type = "checkbox";
        options.push({ key: group.key, value, input });
        input.addEventListener("change", () => selectValue(group.key, value, input.checked));
        option.append(input, node("span", `${facetValue(group.key, value)} (${count})`));
        field.append(option);
      }
      menu.append(field);
    }
    dropdown.append(summary, menu);
    const prior = previous.get(key);
    if (prior) {
      dropdown.open = prior.dropdown.open;
      if (prior.dropdown.contains(focused)) {
        const choice = prior.options.find(option => option.input === focused);
        nextFocus = options.find(option => choice && option.key === choice.key && option.value === choice.value)?.input ?? summary;
      }
    }
    return { key, label, dropdown, summary, options };
  });
  $("facets").replaceChildren(...facetMenus.map(({ dropdown }) => dropdown));
  if (focused && !focused.isConnected) (nextFocus ?? facetMenus[0]?.summary ?? $("refresh")).focus();
}

function renderSelection(selection) {
  const active = Object.entries(selection).flatMap(([key, values]) => values.map(value => ({ key, value })));
  for (const { key, label, summary, options } of facetMenus) {
    const choices = active.filter(choice => menuKey(choice.key) === key);
    const suffix = choices.length === 1 ? facetValue(choices[0].key, choices[0].value) : choices.length;
    summary.textContent = choices.length ? `${label} · ${suffix}` : label;
    summary.title = summary.textContent;
    for (const { key, value, input } of options) input.checked = selection[key]?.includes(value) ?? false;
  }
  const chips = $("chips");
  const focusedIndex = Array.from(chips.children).indexOf(document.activeElement);
  const focusedMenu = document.activeElement?.dataset.menu;
  const labels = { source: "Source", where: "Where", state: "State" };
  chips.replaceChildren(...active.map(({ key, value }) => {
    const text = `${labels[key] ?? key}: ${facetValue(key, value)}`;
    const chip = node("button", `${text} ✕`, "chip");
    chip.type = "button";
    chip.title = text;
    chip.setAttribute("aria-label", `Remove ${text} filter`);
    chip.dataset.menu = menuKey(key);
    chip.addEventListener("click", () => selectValue(key, value, false));
    return chip;
  }));
  $("clear").hidden = !active.length;
  $("filters").hidden = !facetMenus.length && !active.length;
  if (focusedIndex >= 0 || (document.activeElement === $("clear") && !active.length)) {
    const next = chips.children[focusedIndex] ?? chips.lastElementChild ?? facetMenus.find(menu => menu.key === focusedMenu)?.summary;
    (next ?? facetMenus[0]?.summary ?? $("refresh")).focus();
  }
}

function updateTimes(now = Date.now()) {
  const units = [[1440, "day"], [60, "hr"], [1, "min"]];
  for (const time of $("groups").querySelectorAll("time")) {
    const minutes = Math.max(0, Math.floor((now - Date.parse(time.dateTime)) / 60_000));
    const unit = units.find(([size]) => minutes >= size);
    if (!unit) {
      time.textContent = "just now";
      continue;
    }
    const [size, label] = unit;
    const count = Math.floor(minutes / size);
    time.textContent = `${count} ${label}${label === "day" && count !== 1 ? "s" : ""} ago`;
  }
}

function renderSourceChip({ tag, name, url, ask, primary, met }) {
  const source = URL.parse(url);
  const canOpen = source && ["http:", "https:"].includes(source.protocol) && !source.username && !source.password;
  const chip = node(canOpen ? "button" : "span", "", "chip source-chip");
  if (primary) chip.classList.add("source-chip-primary");
  chip.title = [url, ask].filter(Boolean).join("\n");
  chip.append(node("span", tag, "source-chip-tag"), node("span", name));
  if (met) {
    const check = node("span", "✓", "source-chip-met");
    check.setAttribute("role", "img");
    check.setAttribute("aria-label", "End state met");
    chip.append(check);
  }
  if (canOpen) {
    chip.type = "button";
    chip.addEventListener("click", () => host.openUrl(source.href).catch(error => showError(error.message)));
  }
  return chip;
}

function renderRow(view) {
  const { session, title, meta, badges, chips, overflow, source: sourceName, updatedAt } = card(view);
  const entry = node("article", "", "record-row");
  const tag = node("span", sourceName, "source-tag");
  const text = node("div", "", "record-text");
  const open = node("button", title, "record-title");
  open.type = "button";
  open.title = title;
  open.addEventListener("click", () => host.openSession(session).catch(error => showError(error.message)));
  const heading = node("h3");
  heading.append(open);
  text.append(heading);
  if (meta) {
    const line = node("p", meta, "meta");
    line.title = meta;
    text.append(line);
  }
  if (chips.length) {
    const sources = node("div", "", "source-chips");
    sources.setAttribute("role", "group");
    sources.setAttribute("aria-label", "Sources");
    sources.append(...chips.map(renderSourceChip));
    if (overflow.length) {
      const extra = overflow.map(renderSourceChip);
      const toggle = node("button", "", "chip source-chip");
      toggle.type = "button";
      const update = () => {
        const expanded = expandedSources.has(session);
        toggle.textContent = expanded ? "Show fewer" : `+${overflow.length} more`;
        toggle.setAttribute("aria-expanded", String(expanded));
        for (const chip of extra) chip.hidden = !expanded;
      };
      toggle.addEventListener("click", () => {
        if (!expandedSources.delete(session)) expandedSources.add(session);
        update();
      });
      update();
      sources.append(toggle, ...extra);
    }
    text.append(sources);
  }
  const footer = node("footer");
  for (const badge of badges) footer.append(node("span", badge, "badge"));
  if (Number.isFinite(Date.parse(updatedAt))) {
    const time = node("time");
    time.dateTime = new Date(updatedAt).toISOString();
    time.title = new Date(updatedAt).toLocaleString();
    footer.append(time);
  }
  entry.append(tag, text, footer);
  return entry;
}

function renderResults() {
  const { selection, expanded } = preferences();
  const visibleGroups = new Set(Object.keys(columns));
  for (const [key, details] of collapsibleGroups) {
    details.open = expanded.has(key);
    if (!details.open) visibleGroups.delete(key);
  }
  renderFacets(facets(visibleRecords, { visibleGroups, selected: selection }));
  renderSelection(selection);
  const grouped = Object.fromEntries(Object.keys(columns).map(key => [key, []]));
  for (const view of filter(visibleRecords, selection)) grouped[classify(view)].push(view);
  for (const [key, views] of Object.entries(grouped)) {
    $(key).replaceChildren(...(views.length ? views.map(renderRow) : [node("p", "No records", "meta")]));
    const suffix = key === "resolved" ? " · last 7 days" : "";
    $(`${key}-heading`).textContent = `${columns[key]} · ${views.length}${suffix}`;
  }
  updateTimes();
  $("groups").hidden = !hasSnapshot;
}

function setRecords(records) {
  visibleRecords = recent(records);
  // A terminal record can age off the board even if every record is unchanged.
  const snapshot = JSON.stringify(visibleRecords);
  if (displayed === snapshot) {
    updateTimes();
    return;
  }
  displayed = snapshot;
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
    $("groups").hidden = !hasSnapshot;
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
  expandedSources.clear();
  requestVersion++;
  refreshing = false;
  hasSnapshot = false;
  $("refresh").disabled = !id;
  $("groups").hidden = true;
  setRecords([]);
  if (id) void refresh();
}

project.addEventListener("change", () => selectProject(project.value));
$("refresh").addEventListener("click", refresh);
$("clear").addEventListener("click", event => {
  event.preventDefault();
  savePreferences({ ...preferences(), selection: {} });
});
for (const key of collapsibleGroups.keys()) {
  $(`${key}-heading`).addEventListener("click", event => {
    event.preventDefault();
    const state = preferences();
    if (!state.expanded.delete(key)) state.expanded.add(key);
    savePreferences(state);
  });
}
document.addEventListener("click", event => {
  for (const { dropdown } of facetMenus) {
    if (!dropdown.contains(event.target)) dropdown.open = false;
  }
});
document.addEventListener("keydown", event => {
  if (event.key !== "Escape") return;
  const menu = facetMenus.find(({ dropdown }) => dropdown.open);
  if (menu) {
    event.preventDefault();
    menu.dropdown.open = false;
    menu.summary.focus();
  }
});
window.addEventListener("hashchange", () => {
  preferencesChanged = true;
  renderResults();
  // The host can remount the page with a fresh URL (including relay srcdoc frames).
  void host.storage.set(filterStorageKey, location.hash, filterStorageOptions).catch(() => {});
});

host.onReady(({ theme, directory, features }) => {
  const root = document.documentElement;
  root.dataset.colorMode = theme.mode;
  root.style.setProperty("--source-primary", theme.tokens?.primary ?? "");
  root.style.setProperty("--source-success", theme.tokens?.successText ?? "");
  if (projectsSubscribed) return;
  projectsSubscribed = true;
  filterStorageOptions = features?.deviceStorage ? { scope: "device" } : undefined;
  if (!location.hash) {
    void host.storage.get(filterStorageKey, filterStorageOptions).then(hash => {
      if (!preferencesChanged && !location.hash && typeof hash === "string" && hash.startsWith("#")) location.hash = hash;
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
  if (!document.hidden && !$("filters").contains(document.activeElement) &&
      !facetMenus.some(({ dropdown }) => dropdown.open) &&
      !document.activeElement?.matches("input, select, textarea, [contenteditable]")) void refresh();
}, 10_000);
window.addEventListener("pagehide", () => {
  clearInterval(timer);
  host.dispose();
}, { once: true });
