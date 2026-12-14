import { card, classify, columns, commonLabels, facets, facetValue, filter, recent } from "./overview.mjs";
import { renderSourceChips } from "./source-chips.mjs";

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
let nudgeConfirm = null;
let nudging = false;
let agentViews = [];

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
  let headline = "";
  for (const [key, encoded] of new URLSearchParams(hash)) {
    if (key === "harness") continue; // Ignore stale preferences for the retired facet.
    if (key === "headline") {
      headline = encoded;
      continue;
    }
    if (encoded.startsWith("value:")) {
      const value = encoded.slice(6);
      const choices = selection[key] ??= [];
      if (key === "state" && value === "needs-action") choices.push("needs-user", "needs-agent");
      else choices.push(value);
    }
    if (key === "expanded" && collapsibleGroups.has(encoded)) expanded.add(encoded);
  }
  return { selection, expanded, headline };
}

function savePreferences({ selection, expanded, headline }) {
  const params = new URLSearchParams();
  for (const [key, values] of Object.entries(selection)) {
    for (const value of values) params.append(key, `value:${value}`);
  }
  for (const key of expanded) params.append("expanded", key);
  if (headline) params.set("headline", headline);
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

function labelChip({ key, name, value }) {
  const chip = node("span", "", "chip source-chip label-chip");
  chip.title = key;
  chip.append(node("span", name, "source-chip-tag"), node("span", value));
  return chip;
}

function renderRow(view, display = {}) {
  const { session, title, goal, headline, labels, meta, badges, chips, overflow, source: sourceName, updatedAt, nudgedAt } =
    card(view, display);
  const entry = node("article", "", "record-row");
  const tag = node("span", sourceName, "source-tag");
  const text = node("div", "", "record-text");
  const canOpen = !view.sessionMissing && (host.canOpenSession?.(view) ?? true);
  const heading = node("h3", "", "record-heading");
  if (headline) {
    const badge = node("span", headline.value ?? `No ${headline.name.toLowerCase()}`,
      headline.value ? "headline-label" : "headline-label absent");
    badge.title = headline.value ? headline.name : `No ${headline.name.toLowerCase()} label`;
    heading.append(badge);
  }
  if (!canOpen) heading.append(node("span", title, "record-title-text"));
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
  if (chips.length) {
    text.append(renderSourceChips({ chips, overflow }, { openUrl: host.openUrl, onError: showError,
      expanded: expandedSources.has(session),
      setExpanded: expanded => expanded ? expandedSources.add(session) : expandedSources.delete(session) }));
  }
  if (goal || labels.length) {
    const details = node("details", "", "record-details");
    details.append(node("summary", "Details"));
    if (goal) details.append(node("p", goal, "record-goal"));
    if (labels.length) {
      const group = node("div", "", "source-chips");
      group.setAttribute("role", "group");
      group.setAttribute("aria-label", "Labels");
      group.append(node("span", "Labels", "record-metadata-title"), ...labels.map(labelChip));
      details.append(group);
    }
    text.append(details);
  }
  if (view.sessionMissing && host.removeRecord) text.append(removeRecordControls(session));
  const footer = node("footer");
  if (view.sessionMissing) footer.append(node("span", "Session missing", "badge"));
  for (const badge of badges) footer.append(node("span", badge, "badge"));
  if (nudgedAt) {
    const nudged = node("span", "Nudged ", "badge nudged");
    const time = node("time");
    time.dateTime = new Date(nudgedAt).toISOString();
    time.title = `Nudged at ${new Date(nudgedAt).toLocaleString()}`;
    nudged.append(time);
    footer.append(nudged);
  }
  if (Number.isFinite(Date.parse(updatedAt))) {
    const time = node("time");
    time.dateTime = new Date(updatedAt).toISOString();
    time.title = new Date(updatedAt).toLocaleString();
    footer.append(time);
  }
  entry.append(tag, text, footer);
  return entry;
}

// One button for the agent-work section: nudge its idle top-level sessions after one confirmation.
function renderNudge(views) {
  const container = $("nudge");
  if (!host.nudgeTargets) {
    container.hidden = true;
    return;
  }
  const { targets, unavailable } = host.nudgeTargets(views);
  const focused = container.contains(document.activeElement) ? document.activeElement.dataset.role : null;
  const button = (label, role) => {
    const item = node("button", label, "chip");
    item.type = "button";
    item.dataset.role = role;
    return item;
  };
  const children = [];
  if (nudgeConfirm) {
    const titles = nudgeConfirm.map(({ title }) => node("li", title));
    const list = node("ul");
    list.append(...titles);
    const send = button(`Send to ${nudgeConfirm.length}`, "confirm");
    const cancel = button("Cancel", "cancel");
    send.disabled = cancel.disabled = nudging;
    send.addEventListener("click", async () => {
      nudging = true;
      renderNudge(views);
      try {
        await host.nudge(nudgeConfirm.map(({ session }) => session));
      } catch (error) {
        showError(error.message);
      } finally {
        nudging = false;
        nudgeConfirm = null;
        renderResults();
      }
    });
    cancel.addEventListener("click", () => {
      nudgeConfirm = null;
      renderNudge(views);
      $("nudge").querySelector("[data-role=open]")?.focus();
    });
    children.push(node("span", "Ask these sessions to re-evaluate their criteria and continue?"), list, send, cancel);
  } else {
    const open = button(`Re-evaluate and continue (${unavailable ? 0 : targets.length})`, "open");
    open.disabled = Boolean(unavailable) || !targets.length;
    open.title = unavailable ?? (targets.length ? "Send each idle session a fixed prompt to re-evaluate its criteria and continue."
      : "No idle top-level session in this section needs a nudge.");
    open.addEventListener("click", () => {
      nudgeConfirm = targets.map(view => ({ session: view.session, title: card(view).title }));
      renderNudge(views);
      $("nudge").querySelector("[data-role=cancel]")?.focus();
    });
    children.push(open);
    if (unavailable) children.push(node("p", unavailable, "meta"));
  }
  container.replaceChildren(...children);
  container.hidden = false;
  if (focused) container.querySelector(`[data-role=${focused}]`)?.focus();
}

function renderHeadline(menus, headline) {
  const select = $("headline");
  const keys = [...new Set([...(menus.find(menu => menu.key === "labels")?.groups.map(group => group.key) ?? []),
    ...visibleRecords.flatMap(view => (view.labels ?? []).map(label => `${label.namespace}/${label.id}`)),
    ...(headline ? [headline] : [])])].sort();
  const snapshot = JSON.stringify([keys, headline]);
  if (select.dataset.snapshot !== snapshot) {
    select.dataset.snapshot = snapshot;
    select.replaceChildren(new Option("None", ""), ...keys.map(key => new Option(key, key)));
    select.value = headline;
  }
  $("headline-control").hidden = !keys.length;
}

function renderResults() {
  const { selection, expanded, headline } = preferences();
  const visibleGroups = new Set(Object.keys(columns));
  for (const [key, details] of collapsibleGroups) {
    details.open = expanded.has(key);
    if (!details.open) visibleGroups.delete(key);
  }
  renderFacets(facets(visibleRecords, { visibleGroups, selected: selection, repositoryFacet: host.repositoryFacet }));
  renderSelection(selection);
  renderHeadline(facetMenus, headline);
  const grouped = Object.fromEntries(Object.keys(columns).map(key => [key, []]));
  for (const view of filter(visibleRecords, selection)) grouped[classify(view)].push(view);
  for (const [key, views] of Object.entries(grouped)) {
    const common = commonLabels(views);
    const shared = node("div", "", "source-chips section-labels");
    if (common.length) {
      shared.append(node("span", "All", "record-metadata-title"), ...common.map(({ namespace, id, value }) =>
        labelChip({ key: `${namespace}/${id}`, name: id.replaceAll("-", " ").replace(/^./, first => first.toUpperCase()), value })));
    }
    const rows = views.map(view => renderRow(view, { headline, common }));
    $(key).replaceChildren(...(views.length ? [...(common.length ? [shared] : []), ...rows] : [node("p", "No records", "meta")]));
    const suffix = key === "resolved" && host.recentOnly ? " · last 7 days" : "";
    $(`${key}-heading`).textContent = `${columns[key]} · ${views.length}${suffix}`;
  }
  agentViews = grouped["needs-agent"];
  renderNudge(agentViews);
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
    // Session activity can change while every record stays the same.
    renderNudge(agentViews);
    updateTimes();
  } else {
    displayed = snapshot;
    renderResults();
  }
  return visibleRecords.length;
}

export function resetRecords() {
  expandedSources.clear();
  nudgeConfirm = null;
  setRecords([], false);
}

export function mountOverview(options) {
  host = options;
  $("refresh").addEventListener("click", host.refresh);
  $("headline").addEventListener("change", event => savePreferences({ ...preferences(), headline: event.target.value }));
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
