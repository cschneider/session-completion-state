import { mountOverview, setRecords, showError } from "./overview-page.mjs";
import { nudgeTargets } from "./overview.mjs";
import { isSessionUuid } from "./session-id.mjs";

const key = location.hash.slice(1);
const status = document.getElementById("status");
let refreshInFlight;
let hasSnapshot = false;
let nudge = { unavailable: "Loading sessions…" };

async function action(name, input) {
  const headers = { "x-completion-key": key };
  const options = { headers };
  if (input !== undefined) {
    headers["content-type"] = "application/json";
    options.method = "POST";
    options.body = JSON.stringify(input);
  }
  const response = await fetch(`/${name}`, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

function refresh() {
  refreshInFlight ??= loadRecords().finally(() => { refreshInFlight = undefined; });
  return refreshInFlight;
}

async function loadRecords() {
  try {
    const [{ records }, sessions] = await Promise.all([action("read"),
      action("sessions").catch(error => ({ unavailable: error.message }))]);
    nudge = sessions.unavailable ? { unavailable: sessions.unavailable }
      : { sessions: new Map(sessions.sessions.map(({ session, ...info }) => [session, info])) };
    const count = setRecords(records, true);
    status.textContent = count ? "" : "No completion records.";
    hasSnapshot = true;
  } catch (error) {
    status.textContent = hasSnapshot ? "Showing records from the last successful refresh." : "";
    showError(error.message);
  }
}

mountOverview({
  refresh,
  repositoryFacet: true,
  copyOnOpenFailure: true,
  nudgeTargets: views => nudge.unavailable ? { targets: [], unavailable: nudge.unavailable }
    : { targets: nudgeTargets(views, nudge.sessions) },
  async nudge(sessions) {
    showError("");
    const { skipped } = await action("nudge", { sessions });
    await refreshInFlight;
    await refresh();
    if (skipped.length) throw new Error(`${skipped.length} session(s) were not nudged because they are no longer idle or could not be reached.`);
  },
  canOpenSession: ({ harness, session }) => harness === "copilot" && isSessionUuid(session),
  openSession: session => {
    showError("");
    return action("open_session", { session });
  },
  async removeRecord(session) {
    showError("");
    await action("remove_record", { session });
    // A refresh that started before removal may have read the old record.
    await refreshInFlight;
    await refresh();
  },
});
document.getElementById("refresh").disabled = false;
void refresh();
