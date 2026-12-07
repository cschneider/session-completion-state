// OpenChamber host service: serves single-session panel requests and local project overview reads.
import { timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { CompletionError, requireThat } from "../.github/extensions/completion/core.mjs";
import { sessionApi } from "../.github/extensions/completion/api.mjs";
import { ownRecords } from "../.github/extensions/completion/overview.mjs";
import { databasePath } from "../.github/extensions/completion/paths.mjs";
import { openStore } from "../.github/extensions/completion/store.mjs";
import { continueSession, httpHost } from "../opencode/continuation.mjs";

export const CAPABILITIES = { continuation: true, live: false };
const sessionId = "ses[\\w-]{1,160}";
const sessionPattern = new RegExp(`^${sessionId}$`);
const panelRoute = new RegExp(`^/completion/(${sessionId})(/history)?$`);
const overviewLimit = 500;

export function createService({ token, upstream, store, fetch = globalThis.fetch }) {
  const credential = Buffer.from(`Bearer ${token}`);
  const api = sessionApi(store);
  const opencode = httpHost(upstream, token, fetch);
  // Enabling continuation on an idle session starts the first follow-up instead of waiting for a turn.
  function start(session) {
    void continueSession({ store }, opencode, session, AbortSignal.timeout(10_000), { start: true }).catch(error =>
      process.emitWarning("Completion could not start an OpenCode continuation: " + error.name));
  }
  async function body(request, limit = 65536) {
    const chunks = [];
    let size = 0;
    for await (const chunk of request.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      requireThat(size <= limit, "Request is too large.");
      chunks.push(chunk);
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      throw new CompletionError("invalid", "Malformed JSON.");
    }
  }
  return createServer({ requestTimeout: 10_000 }, async (request, response) => {
    const json = (status, data) => response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" })
      .end(JSON.stringify(data));
    const supplied = Buffer.from(request.headers.authorization ?? "");
    if (supplied.length !== credential.length || !timingSafeEqual(supplied, credential)) return json(401, { error: "Unauthorized" });
    const url = new URL(request.url ?? "/", "http://localhost");
    if (request.method === "GET" && url.pathname === "/health") return json(200, { ok: true });
    try {
      if (request.method === "POST" && url.pathname === "/overview") {
        // Allow 500 maximum-length IDs plus JSON framing, while bounding the request body.
        const { sessions } = await body(request, 96 * 1024) ?? {};
        requireThat(Array.isArray(sessions) && sessions.length <= overviewLimit
          && sessions.every(id => typeof id === "string" && sessionPattern.test(id)),
        `Expected a sessions array of at most ${overviewLimit} session IDs.`);
        const now = new Date().toISOString();
        const views = [...new Set(sessions)].map(id => store.view(id, now));
        return json(200, { records: ownRecords(views, "opencode") });
      }
      const route = panelRoute.exec(url.pathname);
      if (!route || (request.method !== "GET" && !(request.method === "POST" && !route[2]))) return json(404, { error: "Unknown Completion request" });
      const [, session, history] = route;
      const command = request.method === "POST" ? await body(request) : undefined;
      const target = await fetch(new URL(`/api/session/${session}`, upstream), {
        headers: { authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(5000),
      });
      if (target.status === 404) return json(404, { error: "This session is not available on the connected OpenCode server." });
      if (!target.ok || (await target.json()).data?.id !== session) return json(502, { error: "Could not verify the OpenCode session." });
      if (history) return json(200, api.history(session));
      if (command) {
        const result = api.update(session, command, "user");
        if (command.op === "automatic" && command.enabled === true) start(session);
        return json(200, { ...result, capabilities: CAPABILITIES });
      }
      return json(200, { ...api.read(session), capabilities: CAPABILITIES });
    } catch (error) {
      if (error instanceof CompletionError) return json(error.code === "stale" ? 409 : 400, { error: error.message });
      return json(503, { error: "Completion State is unavailable." });
    }
  });
}

if (process.env.OPENCHAMBER_SERVICE_TOKEN) {
  const token = process.env.OPENCHAMBER_SERVICE_TOKEN;
  const upstream = process.env.OPENCHAMBER_OPENCODE_URL;
  const port = Number(process.env.OPENCHAMBER_SERVICE_PORT);
  if (!upstream || !Number.isInteger(port) || port < 1 || port > 65_535) throw new Error("OpenChamber service configuration is unavailable");
  createService({ token, upstream, store: openStore(databasePath()) }).listen(port, "127.0.0.1");
}
