import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createCanvas, joinSession } from "@microsoft/copilot-sdk/extension";
import { adapter } from "./adapter.mjs";
import { openStore } from "./store.mjs";
import { servePanel } from "./server.mjs";

const directory = join(process.env.COPILOT_HOME || join(homedir(), ".copilot"), "extensions", "completion", "artifacts");
mkdirSync(directory, { mode: 0o700, recursive: true });
const store = openStore(join(directory, "completion.sqlite"));
let session;
const handlers = adapter(store, () => session?.sessionId, message => {
  void session.log(message, { level: "warning" });
});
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
