import { active, eligible, nextKind, pendingOn, unresolved } from "./core.mjs";

export function stopPolicy(record, run, limit = 4, now) {
  if (!record?.automatic || record.outcome) return { kind: "allow" };
  const current = record.criteria.filter(active);
  const ready = eligible(current);
  if (current.length && !ready && !current.some(c => unresolved(c) && !pendingOn(record, c) && nextKind(c, now) === "agent")) {
    return { kind: "allow" };
  }
  if (run.count >= limit) return { kind: "limit" };
  // Status rewrites, reassignment, and new evidence for an already-met criterion are not progress.
  const fingerprint = JSON.stringify(current.map(c => [c.id, c.state, c.recheck]).sort());
  if (run.seen.includes(fingerprint)) return { kind: "stalled" };
  return { kind: "block", fingerprint, reason: ready
    ? "Criteria are settled. Read the completion record and record the outcome before stopping."
    : "Read the completion record. Advance any criterion that can proceed within existing permissions, then record evidence or the exact external blocker. Do not retry a blocked action without new input." };
}
