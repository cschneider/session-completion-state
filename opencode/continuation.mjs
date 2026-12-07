// Queues a completion follow-up to an idle OpenCode session. Both the server plugin (after a
// successful turn) and the OpenChamber service (when the user enables continuation) use it.
import { createHash } from "node:crypto";
import { stopPolicy } from "../.github/extensions/completion/stop.mjs";

/** With `start`, the user has just enabled continuation: the chain starts fresh. */
export async function continueSession(state, host, sessionID, signal, { start = false } = {}) {
  const options = { signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]) };
  const messages = await host.session.context({ sessionID }, options);
  const idle = messages.at(-1);
  if (idle?.type !== "idle" || idle.outcome !== "succeeded") return;
  const input = messages.findLast(message => message.type === "user" || message.type === "synthetic");
  if (!input) return;
  const seen = !start && input.type === "synthetic" ? input.metadata?.completionContinuation : undefined;
  const run = { count: seen?.length ?? 0, seen: seen ?? [] };
  const session = await host.session.get({ sessionID }, options);
  if (session.id !== sessionID || session.time.archived !== undefined || session.outcome !== "succeeded") return;
  const result = stopPolicy(state.store.read(sessionID), run);
  if (result.kind !== "block") return;
  // The host deduplicates inbox IDs. Multiple plugin instances observing the same idle message
  // can only admit one follow-up, and it won't steer another input already in progress.
  const key = `completion:${start ? "start:" : ""}${sessionID}:${idle.id}`;
  const id = `msg_${createHash("sha256").update(key).digest("hex")}`;
  await host.session.synthetic({ sessionID, id, text: result.reason, description: "Completion continuation",
    metadata: { completionContinuation: [...run.seen, result.fingerprint] }, delivery: "queue", resume: true }, options);
}

/** The session calls `continueSession` needs, over the OpenCode server's HTTP API. */
export function httpHost(upstream, token, fetch = globalThis.fetch) {
  async function call(path, { signal }, body) {
    const response = await fetch(new URL(path, upstream), {
      method: body ? "POST" : "GET", redirect: "error", signal,
      headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) throw new Error(`OpenCode returned ${response.status}`);
    return (await response.json()).data;
  }
  const route = sessionID => `/api/session/${encodeURIComponent(sessionID)}`;
  return { session: {
    context: ({ sessionID }, options) => call(`${route(sessionID)}/context`, options),
    get: ({ sessionID }, options) => call(route(sessionID), options),
    synthetic: ({ sessionID, ...message }, options) => call(`${route(sessionID)}/synthetic`, options, message),
  } };
}
