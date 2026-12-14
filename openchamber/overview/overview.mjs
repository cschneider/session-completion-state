import { connectHost } from "@openchamber/sdk";
import { mountOverview, resetRecords, restorePreferences, setRecords, showError } from "../../.github/extensions/completion/overview-page.mjs";
import { nudgeTargets } from "../../.github/extensions/completion/overview.mjs";

const host = connectHost();
const $ = id => document.getElementById(id);
const project = $("project");
const status = $("status");
const filterStorageKey = "overview-filters";
let projectId = "";
let requestVersion = 0;
let refreshing = false;
let hasSnapshot = false;
let projectsSubscribed = false;
let filterStorageOptions;
let preferencesChanged = false;
let sessionInfo = new Map();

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
    sessionInfo = new Map(sessions.map(session => [session.id,
      { idle: session.activity === "idle", archived: session.archivedAt != null, parent: session.parentId }]));
    // Subsessions belong to their parent's work; the overview lists only top-level sessions.
    const topLevel = sessions.filter(session => !session.parentId);
    const titles = new Map(sessions.map(session => [session.id, session.title]));
    const views = [];
    // Stay below the host request size limit even with maximum-length session identifiers.
    const batchSize = 300;
    for (let start = 0; start < topLevel.length; start += batchSize) {
      const batch = await readBatch(topLevel.slice(start, start + batchSize).map(session => session.id));
      views.push(...batch.map(view => titles.get(view.session) ? { ...view, sessionTitle: titles.get(view.session) } : view));
      if (version !== requestVersion) return;
    }
    hasSnapshot = state === "ready" || sessions.length > 0;
    const count = setRecords(views, hasSnapshot);
    status.textContent = {
      error: "Some sessions could not be loaded.",
      loading: "Loading sessions…",
      ready: count ? "" : "No current completion records for this project.",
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
  resetRecords();
  if (id) void refresh();
}

mountOverview({
  refresh,
  recentOnly: true,
  openSession: session => host.openSession(session),
  openUrl: url => host.openUrl(url),
  nudgeTargets: views => ({ targets: nudgeTargets(views, sessionInfo) }),
  async nudge(sessions) {
    showError("");
    const response = await host.serviceRequest({ method: "POST", path: "/nudge", body: JSON.stringify({ sessions }) });
    const data = JSON.parse(response.body);
    if (response.status !== 200) throw new Error(data.error ?? "Completion is unavailable.");
    await refresh();
    if (data.skipped.length) throw new Error(`${data.skipped.length} session(s) were not nudged because they are no longer idle or could not be reached.`);
  },
  savePreferences(value) {
    preferencesChanged = true;
    location.hash = value;
  },
});
$("project-control").hidden = false;
status.textContent = "Loading projects…";
project.addEventListener("change", () => selectProject(project.value));
restorePreferences(location.hash);
window.addEventListener("hashchange", () => {
  preferencesChanged = true;
  restorePreferences(location.hash);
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

window.addEventListener("pagehide", () => host.dispose(), { once: true });
