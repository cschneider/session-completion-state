import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { CompletionError } from "./core.mjs";

const chipCss = ["/source-chips.css", ["source-chips.css", "text/css; charset=utf-8"]];
const moduleAssets = files => files.map(file => [`/${file}`, [file, "text/javascript; charset=utf-8"]]);
const panelAssets = new Map([
  ["/", ["panel.html", "text/html; charset=utf-8"]],
  ["/panel.css", ["panel.css", "text/css; charset=utf-8"]],
  chipCss,
  ...moduleAssets(["panel.js", "core.mjs", "overview.mjs", "source-chips.mjs"]),
]);
const overviewAssets = new Map([
  ["/", ["overview.html", "text/html; charset=utf-8"]],
  ["/overview.css", ["overview.css", "text/css; charset=utf-8"]],
  chipCss,
  ...moduleAssets(["copilot-overview.mjs", "overview-page.mjs", "overview.mjs", "session-id.mjs", "source-chips.mjs"]),
]);

async function body(req) {
  let data = "";
  req.setEncoding("utf8");
  for await (const chunk of req) {
    data += chunk;
    if (data.length > 65536) throw new CompletionError("invalid", "Request is too large.");
  }
  try {
    return JSON.parse(data);
  } catch {
    throw new CompletionError("invalid", "Malformed JSON.");
  }
}

async function serveCanvas(assets, handle, streamClients) {
  const token = randomBytes(32).toString("hex");
  let origin;
  const server = createServer(async (req, res) => {
    const send = (status, data, type = "application/json; charset=utf-8") => {
      res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'" });
      res.end(type.startsWith("application/json") ? JSON.stringify(data) : data);
    };
    try {
      const url = new URL(req.url, origin);
      if (req.headers.host !== url.host || url.origin !== origin) return send(403, { error: "Unexpected host." });
      if (req.method === "GET" && assets.has(url.pathname)) {
        const [file, type] = assets.get(url.pathname);
        return send(200, await readFile(new URL(file, import.meta.url)), type);
      }
      if (req.headers["x-completion-key"] !== token &&
          !(streamClients && req.method === "GET" && url.pathname === "/events" && url.searchParams.get("key") === token)) {
        return send(403, { error: "Missing canvas key." });
      }
      return await handle(req, res, url, send);
    } catch (error) {
      if (error instanceof CompletionError) return send(error.code === "stale" ? 409 : 400, { error: error.message });
      process.emitWarning(error instanceof Error ? error : String(error));
      return send(500, { error: "Could not access Completion State." });
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      origin = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
  return {
    url: `${origin}/#${token}`,
    close() {
      if (streamClients) for (const stream of streamClients) stream.end();
      server.close();
    },
  };
}

function sameOriginJson(req, url) {
  return req.headers.origin === url.origin && req.headers["content-type"] === "application/json";
}

export function servePanel(adapter, sessionId) {
  const streamClients = new Set();
  return serveCanvas(panelAssets, async (req, res, url, send) => {
    if (req.method === "GET" && url.pathname === "/state") return send(200, { ...adapter.snapshot(sessionId), capabilities: adapter.capabilities });
    if (req.method === "GET" && url.pathname === "/history") return send(200, adapter.history(sessionId));
    if (req.method === "GET" && url.pathname === "/events") {
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
      res.write(": connected\n\n");
      streamClients.add(res);
      const unsubscribe = adapter.subscribe(sessionId, revision => res.write(`data: ${revision}\n\n`));
      res.on("close", () => { unsubscribe(); streamClients.delete(res); });
      return;
    }
    if (req.method === "POST" && url.pathname === "/state") {
      if (!sameOriginJson(req, url)) return send(403, { error: "Expected a same-origin JSON request." });
      return send(200, adapter.update(sessionId, await body(req), "user"));
    }
    return send(404, { error: "Not found." });
  }, streamClients);
}

export function serveOverview(actions) {
  return serveCanvas(overviewAssets, async (req, _res, url, send) => {
    if (req.method === "GET" && url.pathname === "/read") return send(200, actions.read());
    if (req.method === "POST" && url.pathname === "/open_session") {
      if (!sameOriginJson(req, url)) return send(403, { error: "Expected a same-origin JSON request." });
      return send(200, await actions.open_session(await body(req)));
    }
    if (req.method === "GET" && url.pathname === "/sessions") return send(200, await actions.sessions());
    // Nudging, like removal, stays on the interactive canvas rather than a model-callable action.
    if (req.method === "POST" && url.pathname === "/nudge") {
      if (!sameOriginJson(req, url)) return send(403, { error: "Expected a same-origin JSON request." });
      return send(200, await actions.nudge(await body(req)));
    }
    // Keep removal on the interactive canvas, rather than exposing a model-callable action.
    if (req.method === "POST" && url.pathname === "/remove_record") {
      if (!sameOriginJson(req, url)) return send(403, { error: "Expected a same-origin JSON request." });
      return send(200, actions.remove_record(await body(req)));
    }
    return send(404, { error: "Not found." });
  });
}
