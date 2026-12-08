// Queues a completion follow-up to an idle OpenCode session after a successful turn.
import { createHash } from "node:crypto";
import { stopPolicy } from "../.github/extensions/completion/stop.mjs";

export async function continueSession(state, host, sessionID, signal) {
  const options = { signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]) };
  const messages = await host.session.context({ sessionID }, options);
  const idle = messages.at(-1);
  if (idle?.type !== "idle" || idle.outcome !== "succeeded") return;
  const input = messages.findLast(message => message.type === "user" || message.type === "synthetic");
  if (!input) return;
  const seen = input.type === "synthetic" ? input.metadata?.completionContinuation : undefined;
  const run = { count: seen?.length ?? 0, seen: seen ?? [] };
  const session = await host.session.get({ sessionID }, options);
  if (session.id !== sessionID || session.time.archived !== undefined || session.outcome !== "succeeded") return;
  const result = stopPolicy(state.store.read(sessionID), run);
  if (result.kind !== "block") return;
  // The host deduplicates inbox IDs. Multiple plugin instances observing the same idle message
  // can only admit one follow-up, and it won't steer another input already in progress.
  const key = `completion:${sessionID}:${idle.id}`;
  const id = `msg_${createHash("sha256").update(key).digest("hex")}`;
  await host.session.synthetic({ sessionID, id, text: result.reason, description: "Completion continuation",
    metadata: { completionContinuation: [...run.seen, result.fingerprint] }, delivery: "queue", resume: true }, options);
}
