// OpenChamber host service: serves the Completion panel for the session shown in OpenChamber.
// It verifies the session on the OpenCode server the host selected before touching the store.
import { timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { CompletionError } from "../.github/extensions/completion/core.mjs";
import { sessionApi } from "../.github/extensions/completion/api.mjs";
import { databasePath } from "../.github/extensions/completion/paths.mjs";
import { openStore } from "../.github/extensions/completion/store.mjs";

export const CAPABILITIES = { continuation: false, live: false };

export function createService({ token, upstream, store, fetch = globalThis.fetch }) {
  const credential = Buffer.from(`Bearer ${token}`);
  const api = sessionApi(store);
  async function body(request) {
    let text = "";
    request.setEncoding("utf8");
    for await (const chunk of request) {
      text += chunk;
      if (text.length > 65536) throw new CompletionError("invalid", "Request is too large.");
    }
    try {
      return JSON.parse(text);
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
    const route = /^\/completion\/(ses[\w-]{1,160})(\/history)?$/.exec(url.pathname);
    if (!route || (request.method !== "GET" && !(request.method === "POST" && !route[2]))) return json(404, { error: "Unknown Completion request" });
    const [, session, history] = route;
    try {
      const command = request.method === "POST" ? await body(request) : undefined;
      if (command?.op === "automatic") return json(400, { error: "Automatic continuation is not available in OpenCode." });
      const target = await fetch(new URL(`/api/session/${session}`, upstream), {
        headers: { authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(5000),
      });
      if (target.status === 404) return json(404, { error: "This session is not available on the connected OpenCode server." });
      if (!target.ok || (await target.json()).data?.id !== session) return json(502, { error: "Could not verify the OpenCode session." });
      if (history) return json(200, api.history(session));
      if (command) return json(200, { ...api.update(session, command, "user"), capabilities: CAPABILITIES });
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
