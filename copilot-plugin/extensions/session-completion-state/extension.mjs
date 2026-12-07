import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createCanvas, joinSession } from "@microsoft/copilot-sdk/extension";
import { adapter } from "./adapter.mjs";
import { SKILL, skillWarning } from "./api.mjs";
import { databasePath } from "./paths.mjs";
import { openStore } from "./store.mjs";
import { servePanel } from "./server.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const version = (() => {
  try {
    return JSON.parse(readFileSync(join(here, "version.json"), "utf8")).version ?? null;
  } catch {
    return null;
  }
})();
// Plugin layout: <plugin>/extensions/session-completion-state; development layout: <repo>/.github/extensions/completion.
const skill = [join(here, "..", "..", "skills", SKILL), join(here, "..", "..", "..", "skills", SKILL)]
  .find(path => existsSync(join(path, "SKILL.md")));
const standalone = join(process.env.COPILOT_HOME || join(homedir(), ".copilot"), "extensions", "completion");

if (resolve(here) !== resolve(standalone) && existsSync(join(standalone, "version.json"))) {
  // Registering the same tools twice would break both copies; the standalone copy keeps serving them.
  const session = await joinSession({});
  void session.log(`Session Completion State is installed twice. Remove the standalone copy at ${standalone} ` +
    "so the plugin can provide the tools, the panel and the completion-criteria skill.", { level: "warning" });
} else {
  const store = openStore(databasePath());
  let session;
  const handlers = adapter(store, () => session?.sessionId, message => {
    void session.log(message, { level: "warning" });
  }, { setupWarning: skillWarning(skill, version), send: prompt => session.send({ prompt }) });
  const panels = new Map();
  const empty = { type: "object", additionalProperties: false };
  session = await joinSession({
    tools: { definitions: handlers.tools },
    hooks: { handlers: handlers.hooks },
    canvases: { definitions: [createCanvas({
      id: "completion",
      displayName: "Completion",
      description: "See this session's criteria, evidence, and who acts next.",
      inputSchema: empty,
      actions: [{ name: "read", description: "Read this session's completion record.",
        inputSchema: empty, handler: ctx => handlers.snapshot(ctx.sessionId) }],
      async open(ctx) {
        handlers.snapshot(ctx.sessionId);
        if (!panels.has(ctx.instanceId)) panels.set(ctx.instanceId, servePanel(handlers, ctx.sessionId));
        try {
          return { url: (await panels.get(ctx.instanceId)).url, title: "Completion" };
        } catch (error) {
          panels.delete(ctx.instanceId);
          throw error;
        }
      },
      async onClose(ctx) {
        const panel = panels.get(ctx.instanceId);
        panels.delete(ctx.instanceId);
        if (panel) (await panel).close();
      },
    })] },
  });
  handlers.report(session.sessionId, "active");
  session.on("session.idle", () => handlers.report(session.sessionId, "idle"));
}
