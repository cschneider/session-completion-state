// OpenChamber host service: serves single-session panel requests and local project overview reads.
import { createServiceHost, readSessionEventRequest, SESSION_EVENTS_PATH } from "@openchamber/sdk";
import { timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { CompletionError, requireThat } from "../.github/extensions/completion/core.mjs";
import { sessionApi } from "../.github/extensions/completion/api.mjs";
import { classify, NUDGE_PROMPT, ownRecords } from "../.github/extensions/completion/overview.mjs";
import { databasePath } from "../.github/extensions/completion/paths.mjs";
import { openStore } from "../.github/extensions/completion/store.mjs";
import { stopPolicy } from "../.github/extensions/completion/stop.mjs";
import { loadReminderSettings } from "../.github/extensions/completion/reminders.mjs";

const shortcuts = [
  { id: "status", label: "Status", text: "Are we done? Summarize what's verified, what's still open, and who acts next. Flag any completion criteria that no longer match the work." },
  { id: "reassess", label: "Reassess completion", text: "Reassess the completion record. Review it against the scope we agreed and the relevant current evidence. " +
    "Where the evidence justifies it, correct a stale goal, criteria, verdicts, handoffs or outcome, and check whether the session title can safely be improved. " +
    "Keep approvals and completed work unless new in-scope evidence warrants reopening. " +
    "This request does not authorize changes outside the session, such as posting, merging, releasing or deploying. " +
    "Tell me what you changed and which genuine blockers remain." },
  { id: "continue", label: "Continue", text: "Pick up from where you stopped. Work through the remaining steps you can take and stop only if you hit a blocker or need my decision." },
  { id: "proposed-changes", label: "Show proposed changes", text: "Show me the changes you propose, in the form that fits the work: a mockup for a visual change, a diff for code or documents, " +
    "the exact text of a draft, or the scoped commands and parameters for an operational change. If there is no proposal yet, say so. " +
    "Do not apply, approve or publish anything." },
  { id: "follow-through", label: "Follow through until live", text: "If this session has a change to ship, carry it through the remaining review, merge, release, or rollout steps that apply. Get any required approvals and verify it's live on the intended target." },
];
// Shortcut ids sent by earlier panels keep working.
const shortcutAliases = { recheck: "reassess", preview: "proposed-changes" };
export const BASE_CAPABILITIES = { continuation: true, live: false, draftApproval: true, linkedGoals: true, shortcuts };
const sessionId = "ses[\\w-]{1,160}";
const sessionPattern = new RegExp(`^${sessionId}$`);
const panelRoute = new RegExp(`^/completion/(${sessionId})(/history)?$`);
const overviewLimit = 500;
const linkSessionStates = { "session-archived": "archived", "session-created": "idle", "turn-finished": "idle", "turn-failed": "idle" };

export function createService({ token, upstream, store, sessions, fetch = globalThis.fetch, reminders = loadReminderSettings() }) {
  const credential = Buffer.from(`Bearer ${token}`);
  const api = sessionApi(store, reminders.enabled ? { reminders: () => null } : {});
  // The panel shows the "no record needed" controls only where reminders are on.
  const CAPABILITIES = { ...BASE_CAPABILITIES, reminders: reminders.enabled };
  const wakeups = new Map();
  async function approveDraft(session, command) {
    const state = api.read(session);
    const criterion = state.record?.criteria.find(item => item.id === command.id);
    requireThat(criterion?.draft && criterion.revision === command.criterionRevision && criterion.state !== "retired",
      "The draft approval has changed. Review the current draft.", "stale");
    if (criterion.draft.state === "pending") {
      api.update(session, { op: "approve-draft", id: criterion.id, criterionRevision: criterion.revision,
        expectedRevision: state.record.revision, reason: "Approved the displayed draft and destination in the panel." }, "user");
    } else if (criterion.draft.state !== "approved") {
      return state;
    }
    const key = JSON.stringify([session, criterion.id, criterion.revision]);
    let wake = wakeups.get(key);
    if (!wake) {
      wake = sessions.send(session, `The user approved draft ${JSON.stringify(criterion.id)} at criterion revision ${criterion.revision} in the Completion panel. Read the record and follow the draft delivery procedure in the completion-criteria skill. No further chat approval is needed.`)
        .finally(() => wakeups.delete(key));
      wakeups.set(key, wake);
    }
    try {
      await wake;
    } catch {
      throw new CompletionError("wake", "Approval was saved, but the session could not be notified. Use Resume send to notify it again.");
    }
    return api.read(session);
  }
  async function verifiedSession(session) {
    const target = await fetch(new URL(`/api/session/${session}`, upstream), {
      headers: { authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(5000),
    });
    const verified = target.ok ? (await target.json()).data : null;
    return verified?.id === session ? verified : null;
  }
  // Only idle, non-archived, top-level sessions with open agent work receive the overview's nudge.
  async function nudgeable(session) {
    const view = store.view(session);
    if (!view || view.harness !== "opencode" || view.parent || classify(view) !== "needs-agent") return false;
    const verified = await verifiedSession(session);
    if (!verified || verified.time?.archived !== undefined || verified.parentID) return false;
    return (await sessions.status(session)).status === "idle";
  }
  // Enabling continuation on an idle session starts the first follow-up instead of waiting for a turn.
  async function start(session) {
    if ((await sessions.status(session)).status !== "idle") return;
    const result = stopPolicy(store.read(session), { count: 0, seen: [] });
    if (result.kind === "block") await sessions.send(session, result.reason);
  }
  async function bodyText(request, limit) {
    const chunks = [];
    let size = 0;
    for await (const chunk of request.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      requireThat(size <= limit, "Request is too large.");
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString("utf8");
  }
  async function body(request, limit = 65536) {
    const text = await bodyText(request, limit);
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
    try {
      if (request.method === "POST" && url.pathname === SESSION_EVENTS_PATH) {
        const delivery = readSessionEventRequest(await bodyText(request, 65536));
        requireThat(delivery && sessionPattern.test(delivery.event.session.id), "Invalid session event.");
        const { session: { id, parentId }, type, linked } = delivery.event;
        // The OpenCode plugin retains its lifecycle handling for hosts without this feed.
        if (type === "session-deleted") store.deleteRecord(id);
        else store.mirrorLinks(id, linked, undefined, { harness: "opencode", state: linkSessionStates[type] ?? "active",
          parent: typeof parentId === "string" && sessionPattern.test(parentId) ? parentId : null });
        return json(200, { ok: true });
      }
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
      if (request.method === "POST" && url.pathname === "/nudge") {
        const { sessions: ids } = await body(request, 96 * 1024) ?? {};
        requireThat(Array.isArray(ids) && ids.length > 0 && ids.length <= overviewLimit
          && ids.every(id => typeof id === "string" && sessionPattern.test(id)),
        `Expected a sessions array of 1 to ${overviewLimit} session IDs.`);
        const nudged = [];
        const skipped = [];
        for (const session of new Set(ids)) {
          try {
            if (!await nudgeable(session)) {
              skipped.push(session);
              continue;
            }
            await sessions.send(session, NUDGE_PROMPT);
            nudged.push({ session, at: store.recordNudge(session) });
          } catch {
            skipped.push(session);
          }
        }
        return json(200, { nudged, skipped });
      }
      const route = panelRoute.exec(url.pathname);
      if (!route || (request.method !== "GET" && !(request.method === "POST" && !route[2]))) return json(404, { error: "Unknown Completion request" });
      const [, session, history] = route;
      const command = request.method === "POST" ? await body(request) : undefined;
      const target = await fetch(new URL(`/api/session/${session}`, upstream), {
        headers: { authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(5000),
      });
      if (target.status === 404) return json(404, { error: "This session is not available on the connected OpenCode server." });
      const verified = target.ok ? (await target.json()).data : null;
      if (verified?.id !== session) return json(502, { error: "Could not verify the OpenCode session." });
      if (history) return json(200, api.history(session));
      if (command) {
        if (command.op === "shortcut" || command.op === "approve-draft") {
          requireThat(verified.time?.archived === undefined, "Unarchive this session before sending it a command.");
          if (command.op === "approve-draft") return json(200, { ...await approveDraft(session, command), capabilities: CAPABILITIES });
          const id = Object.hasOwn(shortcutAliases, command.id) ? shortcutAliases[command.id] : command.id;
          const shortcut = shortcuts.find(item => item.id === id);
          requireThat(shortcut, "Unknown session shortcut.");
          try {
            await sessions.send(session, shortcut.text);
          } catch {
            throw new CompletionError("wake", `OpenChamber could not send ${shortcut.label}.`);
          }
          return json(200, { ...api.read(session), capabilities: CAPABILITIES });
        }
        const result = api.update(session, command, "user");
        if (command.op === "verdict" && result.record.revision !== command.expectedRevision && verified.time?.archived === undefined) {
          try {
            await sessions.send(session, "The user recorded a criterion decision in the Completion panel. Read the completion record and continue based on the saved decision.");
          } catch {
            throw new CompletionError("wake", "Decision was saved, but the session could not be notified. Use Continue to resume it.");
          }
        }
        if (command.op === "automatic" && command.enabled === true && verified.time?.archived === undefined && verified.outcome === "succeeded") {
          void start(session).catch(error => process.emitWarning("Completion could not start an OpenChamber continuation: " + error.name));
        }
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
  const { sessions } = createServiceHost({ env: process.env });
  createService({ token, upstream, store: openStore(databasePath()), sessions }).listen(port, "127.0.0.1");
}
