// Connects the shared Completion panel to OpenChamber: the current session, theme, links and
// the host service. The sandboxed panel never reaches the store or the network directly.
import { connectHost } from "@openchamber/sdk";

const host = connectHost();
const listeners = new Set();
let session;

host.onReady(({ theme }) => {
  const root = document.documentElement;
  root.dataset.colorMode = theme.mode;
  root.style.setProperty("--source-primary", theme.tokens?.primary ?? "");
  root.style.setProperty("--source-success", theme.tokens?.successText ?? "");
});
host.onSession(current => {
  const next = current?.id ?? null;
  if (next === session) return;
  session = next;
  for (const listener of listeners) listener();
});

globalThis.completionHost = {
  live: false,
  onSession: listener => listeners.add(listener),
  openUrl: url => host.openUrl(url),
  async request(path, command) {
    if (!session) {
      if (path === "/state" && !command) return { record: null, summary: null, capabilities: { continuation: false } };
      throw new Error("Open a chat to see its completion record.");
    }
    const route = `/completion/${encodeURIComponent(session)}${path === "/history" ? "/history" : ""}`;
    const response = await host.serviceRequest({ method: command ? "POST" : "GET", path: route,
      ...(command ? { body: JSON.stringify(command) } : {}) });
    const data = JSON.parse(response.body);
    if (response.status !== 200) throw new Error(data.error ?? "Completion is unavailable.");
    return data;
  },
};
window.addEventListener("pagehide", () => host.dispose(), { once: true });
