import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { CompletionError } from "./core.mjs";

const assets = new Map([
  ["/", ["panel.html", "text/html; charset=utf-8"]],
  ["/panel.css", ["panel.css", "text/css; charset=utf-8"]],
  ["/panel.js", ["panel.js", "text/javascript; charset=utf-8"]],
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

export async function servePanel(adapter, sessionId) {
  const token = randomBytes(32).toString("hex");
  const streamClients = new Set();
  const server = createServer(async (req, res) => {
    const send = (status, data, type = "application/json; charset=utf-8") => {
      res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'" });
      res.end(type.startsWith("application/json") ? JSON.stringify(data) : data);
    };
    try {
      if (req.headers.host !== new URL(origin).host) return send(403, { error: "Unexpected host." });
      const url = new URL(req.url, origin);
      if (req.method === "GET" && assets.has(url.pathname)) {
        const [file, type] = assets.get(url.pathname);
        return send(200, await readFile(new URL(file, import.meta.url)), type);
      }
      if (req.headers["x-completion-key"] !== token &&
          !(req.method === "GET" && url.pathname === "/events" && url.searchParams.get("key") === token)) {
        return send(403, { error: "Missing panel key." });
      }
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
        if (req.headers.origin !== origin || req.headers["content-type"] !== "application/json") {
          return send(403, { error: "Expected a same-origin JSON request." });
        }
        return send(200, adapter.update(sessionId, await body(req), "user"));
      }
      return send(404, { error: "Not found." });
    } catch (error) {
      if (error instanceof CompletionError) return send(error.code === "stale" ? 409 : 400, { error: error.message });
      process.emitWarning(error instanceof Error ? error : String(error));
      return send(500, { error: "Could not access Completion State." });
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  return {
    url: `${origin}/#${token}`,
    close() {
      for (const stream of streamClients) stream.end();
      server.close();
    },
  };
}
