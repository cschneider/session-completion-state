import { mountOverview, setRecords, showError } from "./overview-page.mjs";
import { isSessionUuid } from "./session-id.mjs";

const key = location.hash.slice(1);
const status = document.getElementById("status");
let refreshing = false;
let hasSnapshot = false;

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

async function refresh() {
  if (refreshing) return;
  refreshing = true;
  try {
    const { records } = await action("read");
    const count = setRecords(records, true);
    status.textContent = count ? "" : "No completion records.";
    hasSnapshot = true;
  } catch (error) {
    status.textContent = hasSnapshot ? "Showing records from the last successful refresh." : "";
    showError(error.message);
  } finally {
    refreshing = false;
  }
}

mountOverview({
  refresh,
  repositoryFacet: true,
  copyOnOpenFailure: true,
  canOpenSession: ({ harness, session }) => harness === "copilot" && isSessionUuid(session),
  openSession: session => {
    showError("");
    return action("open_session", { session });
  },
});
document.getElementById("refresh").disabled = false;
void refresh();
