import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createCanvas, joinSession } from "@microsoft/copilot-sdk/extension";
import { adapter } from "./adapter.mjs";
import { SKILL, skillWarning } from "./api.mjs";
import { databasePath } from "./paths.mjs";
import { overviewActions } from "./overview-actions.mjs";
import { sessionIdPattern } from "./session-id.mjs";
import { openStore } from "./store.mjs";
import { serveOverview, servePanel } from "./server.mjs";

function canvasServer(title, serve) {
  const instances = new Map();
  return {
    async open(ctx) {
      if (!instances.has(ctx.instanceId)) instances.set(ctx.instanceId, serve(ctx));
      const instance = instances.get(ctx.instanceId);
      try {
        return { url: (await instance).url, title };
      } catch (error) {
        if (instances.get(ctx.instanceId) === instance) instances.delete(ctx.instanceId);
        throw error;
      }
    },
    async onClose(ctx) {
      const instance = instances.get(ctx.instanceId);
      instances.delete(ctx.instanceId);
      if (instance) (await instance).close();
    },
  };
}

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
  const overview = overviewActions(store, undefined, undefined, () => session?.rpc?.management ?? null);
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
      ...canvasServer("Completion", ctx => {
        handlers.snapshot(ctx.sessionId);
        return servePanel(handlers, ctx.sessionId);
      }),
    }), createCanvas({
      id: "completion-overview",
      displayName: "Completion overview",
      description: "See completion records across local sessions.",
      inputSchema: empty,
      actions: [
        { name: "read", description: "List local completion records.", inputSchema: empty, handler: overview.read },
        { name: "open_session", description: "Open a Copilot session by UUID.",
          inputSchema: { ...empty, required: ["session"], properties: { session: { type: "string", pattern: sessionIdPattern } } },
          handler: ctx => overview.open_session(ctx.input) },
      ],
      ...canvasServer("Completion overview", () => serveOverview(overview)),
    })] },
  });
  handlers.report(session.sessionId, "active");
  session.on("session.idle", () => handlers.report(session.sessionId, "idle"));
  let hasContextEvent = false;
  session.on("session.context_changed", ({ data, agentId }) => {
    if (agentId || !data.cwd) return;
    hasContextEvent = true;
    handlers.reportDirectory(session.sessionId, data.cwd, data.gitRoot);
  });
  // Older hosts may not support metadata RPCs. The overview still works without directory data.
  void (async () => {
    const { workingDirectory } = await session.rpc.metadata.snapshot();
    if (!workingDirectory || hasContextEvent) return;
    const context = await session.rpc.metadata.getWorkingDirectoryContext({ cwd: workingDirectory }).catch(() => null);
    if (!hasContextEvent) handlers.reportDirectory(session.sessionId, workingDirectory, context?.gitRoot);
  })().catch(() => {});
}
