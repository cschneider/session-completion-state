import { card, classify, columns, facets, facetValue, filter, recent } from "./overview.mjs";

const $ = id => document.getElementById(id);
const collapsibleGroups = new Map(["resolved", "archived"].map(key => [key, $(key).closest("details")]));
const expandedSources = new Set();
let visibleRecords = [];
let facetMenus = [];
let displayedFacets = "";
let hasSnapshot = false;
let displayed = "";
let host;
let hash = "";

function node(tag, text, className) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (className) el.className = className;
  return el;
}

export function showError(message) {
  $("error").textContent = message;
  $("error").hidden = !message;
}

function preferences() {
  const selection = Object.create(null);
  const expanded = new Set();
  for (const [key, encoded] of new URLSearchParams(hash)) {
    if (key === "harness") continue; // Ignore stale preferences for the retired facet.
    if (encoded.startsWith("value:")) (selection[key] ??= []).push(encoded.slice(6));
    if (key === "expanded" && collapsibleGroups.has(encoded)) expanded.add(encoded);
  }
  return { selection, expanded };
}

function savePreferences({ selection, expanded }) {
  const params = new URLSearchParams();
  for (const [key, values] of Object.entries(selection)) {
    for (const value of values) params.append(key, `value:${value}`);
  }
  for (const key of expanded) params.append("expanded", key);
  restorePreferences(params.toString());
  host.savePreferences?.(hash);
}

export function restorePreferences(value) {
  const next = value.replace(/^#/, "");
  if (next === hash) return;
  hash = next;
  renderResults();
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
  const labels = { source: "Source", where: "Where", state: "State", repository: "Repository" };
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
  const canOpen = host.openUrl && source && ["http:", "https:"].includes(source.protocol) && !source.username && !source.password;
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

function sessionIdControls(session) {
  const controls = node("div", "", "session-id-controls");
  const id = node("input", "", "session-id");
  id.value = session;
  id.readOnly = true;
  id.setAttribute("aria-label", "Session ID");
  const copy = node("button", "Copy session ID", "chip");
  copy.type = "button";
  copy.addEventListener("click", async () => {
    id.focus();
    id.select();
    try {
      await navigator.clipboard.writeText(session);
    } catch {
      showError("Could not copy automatically. Use your keyboard to copy the selected session ID.");
    }
  });
  controls.append(id, copy);
  return controls;
}

function removeRecordControls(session) {
  const controls = node("div", "", "session-id-controls");
  const remove = node("button", "Remove record", "chip");
  const prompt = node("span", "Remove this completion record and release its sources?");
  const confirm = node("button", "Confirm removal", "chip");
  const cancel = node("button", "Cancel", "chip");
  remove.type = confirm.type = cancel.type = "button";
  function confirmRemoval(show) {
    remove.hidden = show;
    prompt.hidden = confirm.hidden = cancel.hidden = !show;
  }
  confirmRemoval(false);
  remove.addEventListener("click", () => {
    confirmRemoval(true);
    cancel.focus();
  });
  cancel.addEventListener("click", () => {
    confirmRemoval(false);
    remove.focus();
  });
  confirm.addEventListener("click", async () => {
    confirm.disabled = cancel.disabled = true;
    try {
      await host.removeRecord(session);
    } catch (error) {
      showError(error.message);
    } finally {
      confirm.disabled = cancel.disabled = false;
    }
  });
  controls.append(remove, prompt, confirm, cancel);
  return controls;
}

function renderRow(view) {
  const { session, title, meta, badges, chips, overflow, source: sourceName, updatedAt } = card(view);
  const entry = node("article", "", "record-row");
  const tag = node("span", sourceName, "source-tag");
  const text = node("div", "", "record-text");
  const canOpen = !view.sessionMissing && (host.canOpenSession?.(view) ?? true);
  const heading = node("h3", canOpen ? "" : title);
  text.append(heading);
  if (canOpen) {
    const open = node("button", title, "record-title");
    open.type = "button";
    open.title = title;
    open.addEventListener("click", async () => {
      try {
        await host.openSession(session);
      } catch (error) {
        showError(error.message);
        if (host.copyOnOpenFailure && !text.querySelector(".session-id-controls")) heading.after(sessionIdControls(session));
      }
    });
    heading.append(open);
  } else {
    text.append(sessionIdControls(session));
  }
  if (meta) {
    const line = node("p", meta, "meta");
    line.title = meta;
    text.append(line);
  }
  if (view.labels?.length) {
    const labels = node("div", "", "source-chips");
    labels.setAttribute("role", "group");
    labels.setAttribute("aria-label", "Labels");
    labels.append(node("span", "Labels", "record-metadata-title"));
    for (const { namespace, id, value } of view.labels) {
      const chip = node("span", "", "chip source-chip label-chip");
      const name = id.replaceAll("-", " ").replace(/^./, first => first.toUpperCase());
      chip.title = `${namespace}/${id}`;
      chip.append(node("span", name, "source-chip-tag"), node("span", value));
      labels.append(chip);
    }
    text.append(labels);
  }
  if (chips.length) {
    const sources = node("div", "", "source-chips");
    sources.setAttribute("role", "group");
    sources.setAttribute("aria-label", "Sources");
    sources.append(node("span", "Sources", "record-metadata-title"), ...chips.map(renderSourceChip));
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
  if (view.sessionMissing && host.removeRecord) text.append(removeRecordControls(session));
  const footer = node("footer");
  if (view.sessionMissing) footer.append(node("span", "Session missing", "badge"));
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
  renderFacets(facets(visibleRecords, { visibleGroups, selected: selection, repositoryFacet: host.repositoryFacet }));
  renderSelection(selection);
  const grouped = Object.fromEntries(Object.keys(columns).map(key => [key, []]));
  for (const view of filter(visibleRecords, selection)) grouped[classify(view)].push(view);
  for (const [key, views] of Object.entries(grouped)) {
    $(key).replaceChildren(...(views.length ? views.map(renderRow) : [node("p", "No records", "meta")]));
    const suffix = key === "resolved" && host.recentOnly ? " · last 7 days" : "";
    $(`${key}-heading`).textContent = `${columns[key]} · ${views.length}${suffix}`;
  }
  updateTimes();
  $("groups").hidden = !hasSnapshot;
}

export function setRecords(records, ready) {
  hasSnapshot = ready;
  $("groups").hidden = !ready;
  visibleRecords = host.recentOnly ? recent(records) : records;
  // A terminal record can age off the board even if every record is unchanged.
  const snapshot = JSON.stringify(visibleRecords);
  if (displayed === snapshot) {
    updateTimes();
  } else {
    displayed = snapshot;
    renderResults();
  }
  return visibleRecords.length;
}

export function resetRecords() {
  expandedSources.clear();
  setRecords([], false);
}

export function mountOverview(options) {
  host = options;
  $("refresh").addEventListener("click", host.refresh);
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
  const timer = setInterval(() => {
    if (!document.hidden && !$("filters").contains(document.activeElement) &&
        !facetMenus.some(({ dropdown }) => dropdown.open) &&
        !document.activeElement?.matches("input, select, textarea, [contenteditable]")) void host.refresh();
  }, 10_000);
  window.addEventListener("pagehide", () => clearInterval(timer), { once: true });
}
