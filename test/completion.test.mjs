import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";
import { adapter } from "../.github/extensions/completion/adapter.mjs";
import { recordWarnings, sessionApi, TOOL_SPECS } from "../.github/extensions/completion/api.mjs";
import { servePanel } from "../.github/extensions/completion/server.mjs";
import { openStore } from "../.github/extensions/completion/store.mjs";
import { initial, summarize, transition, view } from "../.github/extensions/completion/core.mjs";
import { stopPolicy } from "../.github/extensions/completion/stop.mjs";

const now = "2026-01-01T00:00:00Z";
const apply = (r, input, actor = "agent") => transition(r, { reason: "Synthetic evidence", ...input }, actor, now);
const criterion = (id, rest = {}) => ({ op: "criterion", id, statement: `Verify ${id}`, check: "judgment", ...rest });
const verdict = (id, rest = {}) => ({ op: "verdict", id, criterionRevision: 1, result: "met", evidence: "Probe passed", ...rest });
const start = { count: 0, seen: [] };

const workItem = (r, id) => apply(r, { op: "source", id, kind: "work-item", url: `https://example.test/${id}`, ask: "Confirm recovery" });

test("an explicit session goal supersedes a legacy source ask without rewriting history", async () => {
  const store = openStore(":memory:");
  try {
    const api = sessionApi(store);
    const session = "ses_goal";
    const update = (expectedRevision, command) => api.update(session,
      { expectedRevision, reason: "Synthetic goal change", ...command }, "agent").record;
    const source = { op: "source", id: "original", kind: "conversation", ask: "Verify the first export",
      url: "https://example.test/thread" };
    const original = update(0, source);
    update(1, criterion("next-export", { local: true }));
    const legacy = update(2, { op: "status", status: "Waiting for the next export" });

    const { outputFiles: [panel] } = await build({
      entryPoints: [fileURLToPath(new URL("../.github/extensions/completion/panel.js", import.meta.url))],
      platform: "browser", format: "esm", bundle: true, write: false,
    });
    const inertElement = { addEventListener() {}, querySelector: () => inertElement };
    const displayGoal = runInNewContext(`${panel.text}\nsessionGoal`, {
      location: { hash: "" }, document: { getElementById: () => inertElement, addEventListener() {} },
      completionHost: { request: () => new Promise(() => {}) }, setInterval() {},
    });
    assert.equal(displayGoal(legacy), source.ask);
    assert.equal(displayGoal({ ...legacy, sources: [] }), legacy.criteria[0].statement);
    assert.equal(store.view(session).goal, null);
    const { properties } = TOOL_SPECS.find(tool => tool.name === "completion_update").parameters;
    assert.ok(properties.op.enum.includes("goal"));
    assert.equal(properties.goal.type, "string");

    assert.throws(() => update(legacy.revision, { ...source, ask: "Different ask" }), /already exists/);
    assert.throws(() => update(legacy.revision, { op: "goal", goal: " " }), /Invalid goal/);
    const changed = update(legacy.revision, { op: "goal", goal: " Verify the next export " });
    assert.deepEqual(changed, { ...legacy, revision: legacy.revision + 1, goal: "Verify the next export" });
    assert.equal(displayGoal(api.read(session).record), "Verify the next export");
    assert.equal(store.view(session).goal, changed.goal);
    assert.throws(() => update(legacy.revision, { op: "goal", goal: "Stale goal" }), /Record changed/);

    const changedAgain = update(changed.revision, { op: "goal", goal: "Verify the weekly export" });
    assert.equal(displayGoal(changedAgain), "Verify the weekly export");
    const history = store.history(session);
    assert.deepEqual(history[0].record, original);
    assert.deepEqual(history.slice(-2).map(event => [event.operation, event.record.goal]),
      [["goal", "Verify the next export"], ["goal", "Verify the weekly export"]]);
  } finally {
    store.close();
  }
});

test("end-state criteria need a work-item reference and cover only the work items they reference", () => {
  let r = workItem(workItem(initial(), "issue"), "follow-up");
  r = apply(r, { op: "source", id: "thread", kind: "conversation", url: "https://example.test/thread", ask: "Confirm recovery" });
  const issueRef = { source: "issue", anchor: "status" };
  const threadRef = { source: "thread", anchor: "message" };
  assert.throws(() => apply(r, criterion("closed", { refs: [issueRef], endState: null })), /endState must be true or false/);
  assert.throws(() => apply(r, criterion("closed", { refs: [threadRef], endState: true })), /must reference a work-item/);
  r = apply(r, criterion("closed", { refs: [threadRef, issueRef] }));
  assert.deepEqual(recordWarnings(r).map(warning => warning.match(/"([^"]+)"/)[1]), ["issue", "follow-up"]);
  r = apply(r, criterion("closed", { endState: true }));
  r = apply(r, criterion("closed"));
  assert.equal(r.criteria[0].endState, true);
  assert.match(recordWarnings(r).join("\n"), /"follow-up" has no end-state criterion/);
  assert.doesNotMatch(recordWarnings(r).join("\n"), /"issue"/);
  r = apply(r, { op: "remove-source", id: "follow-up" }, "user");
  assert.deepEqual(recordWarnings(r), []);
  assert.throws(() => apply(r, { op: "withdraw", id: "closed", anchor: "status" }), /give source and anchor/);
  assert.throws(() => apply(r, { op: "withdraw", id: "closed", source: "issue" }), /give source and anchor/);
  const retired = apply(r, { op: "retire", id: "closed" }, "user");
  assert.match(recordWarnings(retired).join("\n"), /"issue" has no end-state criterion/);
  r = apply(r, { op: "withdraw", id: "closed", source: "issue", anchor: "status" });
  assert.equal(r.criteria[0].endState, false);
  assert.match(recordWarnings(r).join("\n"), /"issue" has no end-state criterion/);
});

test("posting the answer leaves completion pending until closure; a new question reopens it", () => {
  let r = workItem(initial(), "issue");
  r = apply(r, criterion("posted", { refs: [{ source: "issue", anchor: "description" }] }));
  r = apply(r, criterion("closed", { endState: true, refs: [{ source: "issue", anchor: "status" }] }));
  r = apply(r, verdict("posted"));
  r = apply(r, { op: "wait", id: "closed", next: { kind: "external", name: "Issue assignee", unblock: "Issue is closed." } });
  assert.equal(summarize(r).headline, "waiting-on-others");
  assert.throws(() => apply(r, { op: "outcome", kind: "completed" }), /Unresolved/);
  r = apply(r, verdict("closed", { evidence: "Issue tracker shows closed." }));
  r = apply(r, { op: "outcome", kind: "completed" });
  r = apply(r, criterion("follow-up", { refs: [{ source: "issue", anchor: "comment-2" }] }));
  assert.equal(r.outcome, null);
  assert.equal(r.criteria[1].state, "met");
  assert.throws(() => apply(r, { op: "outcome", kind: "completed" }), /Unresolved/);
});

for (const kind of ["abandoned", "not-ours"]) {
  for (const actor of ["agent", "user"]) {
    test(`${actor}-recorded ${kind} outcome clears only for newly unresolved work`, () => {
      const store = openStore(":memory:");
      try {
        const api = sessionApi(store);
        let revision = 0;
        const update = (command, by = "agent") => {
          const { record } = api.update("reopening", { expectedRevision: revision, reason: "Synthetic evidence", ...command }, by);
          revision = record.revision;
          return record;
        };
        update(criterion("settled"));
        update(verdict("settled"));
        update(criterion("pending"));
        const { outcome } = update({ op: "outcome", kind }, actor);
        assert.equal(outcome.kind, kind);
        assert.equal(outcome.actor, actor);

        const copyEdit = update(criterion("settled", { statement: "Verify the settled item", material: false }));
        assert.deepEqual(copyEdit.outcome, outcome);
        assert.equal(copyEdit.criteria[0].state, "met");
        assert.equal(copyEdit.criteria[0].revision, 1);
        assert.deepEqual(update({ op: "source", id: "file", kind: "document", ask: "Verify work",
          url: "https://example.test/file" }).outcome, outcome);
        assert.deepEqual(update({ op: "status", status: "Note recorded" }).outcome, outcome);
        assert.deepEqual(update(criterion("pending", { statement: "Verify the pending item" })).outcome, outcome);
        assert.equal(update({ op: "recheck", id: "settled" }).outcome, null);
        assert.equal(store.history("reopening").find(event => event.operation === "outcome").record.outcome.kind, kind);
        assert.equal(store.history("reopening").at(-1).record.outcome, null);

        update({ op: "outcome", kind }, actor);
        assert.equal(update(criterion("new")).outcome, null);
      } finally {
        store.close();
      }
    });
  }
}

test("retiring the last settled criterion invalidates a completed outcome", () => {
  let r = apply(initial(), criterion("check"));
  r = apply(r, verdict("check"));
  r = apply(r, { op: "outcome", kind: "completed" }, "user");
  assert.equal(apply(r, { op: "retire", id: "check" }).outcome, null);
});

test("consumer views expose source asks and the current end-state verdicts", () => {
  let r = workItem(workItem(initial(), "issue"), "follow-up");
  const states = () => view(r).sources.map(source => source.endState);
  const refs = [{ source: "issue", anchor: "status" }, { source: "follow-up", anchor: "status" }];
  assert.equal(view(r).sources[0].ask, "Confirm recovery");
  r = apply(r, criterion("verified", { refs }));
  assert.deepEqual(states(), [null, null]);
  r = apply(r, criterion("closed", { refs, endState: true }));
  assert.deepEqual(states(), ["open", "open"]);
  r = apply(r, verdict("closed"));
  assert.deepEqual(states(), ["met", "met"]);
  r = apply(r, { op: "recheck", id: "closed" });
  assert.deepEqual(states(), ["open", "open"]);
  r = apply(r, verdict("closed", { criterionRevision: 2, result: "waived" }), "user");
  assert.deepEqual(states(), ["met", "met"]);
  r = apply(r, criterion("confirmed", { refs: [refs[0]], endState: true }));
  assert.deepEqual(states(), ["open", "met"]);
  r = apply(r, { op: "retire", id: "confirmed" }, "user");
  assert.deepEqual(states(), ["met", "met"]);
  r = apply(r, { op: "remove-source", id: "follow-up" }, "user");
  assert.deepEqual(states(), ["met", null]);
  r = apply(r, { op: "retire", id: "closed" }, "user");
  assert.deepEqual(states(), [null, null]);
});

test("customer request can advance the fix handoff while remediation waits", () => {
  let r = initial();
  for (const id of ["analysis", "rca", "remediation", "fix"]) r = apply(r, { op: "group", id, title: id });
  for (const [id, kind] of [["thread", "conversation"], ["issue", "work-item"]]) {
    r = apply(r, { op: "source", id, kind, url: `https://example.test/${id}`, ask: "Verify staging",
      ...(id === "issue" ? { referredBy: "thread" } : {}) });
  }
  r = apply(r, criterion("staging", { group: "analysis", refs: [
    { source: "thread", anchor: "message" }, { source: "issue", anchor: "description", revision: "r1" },
  ] }));
  r = apply(r, verdict("staging"));
  for (const id of ["rca", "remediation", "fix"]) r = apply(r, criterion(id, { group: id }));
  r = apply(r, verdict("rca"));
  r = apply(r, { op: "automatic", enabled: true }, "user");
  r = apply(r, { op: "wait", id: "remediation", next: { kind: "user", unblock: "Approve the proposed change." } });
  assert.equal(summarize(r).headline, "needs-user");
  assert.equal(summarize(r).groups.find(g => g.id === "rca").complete, true);
  assert.equal(stopPolicy(r, start).kind, "block");
  r = apply(r, verdict("fix", { evidence: "Linked issue delivered; implementation is out of scope" }));
  assert.equal(stopPolicy(r, start).kind, "allow");
  assert.throws(() => apply(r, { op: "outcome", kind: "completed" }), /Unresolved/);
  r = apply(r, { op: "wait", id: "remediation", next: { kind: "agent" } });
  r = apply(r, verdict("remediation"));
  assert.match(stopPolicy(r, start).reason, /record the outcome/);
  r = apply(r, { op: "outcome", kind: "completed" });
  assert.equal(summarize(r).headline, "completed");
  r = apply(r, { op: "withdraw", id: "staging", source: "issue", anchor: "description" });
  r = apply(r, criterion("production", { group: "analysis", refs: [{ source: "issue", anchor: "description", revision: "r2" }] }));
  assert.equal(r.criteria[0].verdict.result, "met");
  assert.equal(r.criteria[0].refs.length, 1);
  assert.equal(r.outcome, null);
});

test("rechecks reject old evidence and user decisions cannot be overridden by the agent", () => {
  let r = apply(initial(), criterion("check"));
  r = apply(r, verdict("check"));
  r = apply(r, { op: "outcome", kind: "completed" });
  r = apply(r, { op: "recheck", id: "check" });
  assert.equal(r.outcome, null);
  assert.throws(() => apply(r, verdict("check")), /obsolete/);
  assert.throws(() => apply(r, verdict("check", { result: "waived", criterionRevision: 2 })), /user decision/);
  r = apply(r, verdict("check", { result: "waived", criterionRevision: 2 }), "user");
  assert.throws(() => apply(r, { op: "recheck", id: "check" }), /protected/);
  assert.throws(() => apply(r, criterion("check", { statement: "Different obligation" })), /protected/);
  r = apply(r, criterion("manual", { check: "manual" }));
  assert.equal(r.criteria[1].next.kind, "user");
  assert.throws(() => apply(r, verdict("manual")), /user decision/);
  assert.throws(() => apply(r, verdict("check", { userDecision: "yes" })), /only to a manual/);
  r = apply(r, verdict("manual", { userDecision: "merge both" }));
  assert.equal(r.criteria[1].state, "met");
  assert.equal(r.criteria[1].verdict.userDecision, "merge both");
  assert.equal(r.criteria[1].protected, true);
  assert.throws(() => apply(r, verdict("manual")), /protected|user decision/);
  r = apply(r, verdict("manual", { result: "waived", userDecision: "skip it after all" }));
  assert.equal(r.criteria[1].state, "waived");
  assert.throws(() => apply(r, { op: "automatic", enabled: true }), /Only the user/);
});

test("sources have no scope; removing a source detaches only its references", () => {
  let r = apply(initial(), { op: "source", id: "doc", url: "https://example.test/doc", kind: "document", ask: "Verify." });
  r = apply(r, criterion("a", { refs: [{ source: "doc", anchor: "a" }] }));
  r = apply(r, criterion("b", { local: true, refs: [{ source: "doc", anchor: "b" }] }));
  r = apply(r, verdict("b"));
  assert.throws(() => apply(r, { op: "retire", id: "a" }), /Withdraw/);
  assert.throws(() => apply(r, { op: "scope", id: "doc", include: ["b"], exclude: [], note: "Only B" }, "user"), /no scope/);
  assert.throws(() => apply(r, { op: "remove-source", id: "doc" }), /Only the user/);
  r = apply(r, { op: "remove-source", id: "doc" }, "user");
  assert.equal(r.criteria[0].state, "retired");
  assert.equal(r.criteria[1].state, "met");
  assert.equal(r.criteria[1].refs.length, 0);
  assert.throws(() => apply(r, { op: "source", id: "new", url: "https://example.test/doc", kind: "document", ask: "Again" }), /removed/);
});

test("stored source scope is dropped on the next write without a revision for a no-op", () => {
  let r = apply(initial(), { op: "source", id: "doc", url: "https://example.test/doc", kind: "document", ask: "Verify." });
  r = apply(r, criterion("a", { refs: [{ source: "doc", anchor: "outside-old-scope" }] }));
  const legacy = structuredClone(r);
  Object.assign(legacy.sources[0], { include: ["x"], exclude: ["y"], scopeNote: "Only X" });
  const same = apply(legacy, { op: "group", id: "g", title: "G" });
  assert.equal(same.sources[0].include, undefined);
  assert.equal(same.sources[0].scopeNote, undefined);
  assert.equal(apply(legacy, criterion("b", { refs: [{ source: "doc", anchor: "z" }] })).criteria[1].refs[0].anchor, "z");
  const unchanged = { ...structuredClone(r), status: "Same" };
  const legacyUnchanged = structuredClone(unchanged);
  legacyUnchanged.sources[0].include = ["x"];
  assert.equal(apply(legacyUnchanged, { op: "status", status: "Same" }).revision, unchanged.revision);
});

test("criteria ordered with after are pending until their prerequisites resolve", () => {
  let r = apply(initial(), criterion("approve", { check: "manual" }));
  r = apply(r, criterion("apply", { after: ["approve"] }));
  r = apply(r, criterion("verify", { after: ["apply", "apply"] }));
  assert.deepEqual(r.criteria[2].after, ["apply"]);
  let s = summarize(r);
  assert.equal(s.headline, "needs-user");
  assert.deepEqual(s.pending.map(p => p.criterion), ["apply", "verify"]);
  assert.deepEqual(s.pending[1].after, ["apply"]);
  assert.deepEqual(s.pending[1].unblockedBy, [{ criterion: "approve", kind: "user", name: null }]);
  const actors = view(r, { session: "s" }).nextActors;
  assert.equal(actors.find(a => a.criterion === "verify").pending, true);
  assert.deepEqual(actors.find(a => a.criterion === "approve").unblockedBy, []);
  assert.throws(() => apply(r, criterion("approve", { check: "manual", after: ["verify"] }), "user"), /cycle: approve -> verify -> apply -> approve/);
  assert.throws(() => apply(r, criterion("apply", { after: ["apply"] })), /another active criterion/);
  assert.throws(() => apply(r, criterion("x", { after: ["missing"] })), /Unknown identifier/);
  r = apply(r, verdict("approve", { userDecision: "go" }));
  s = summarize(r);
  assert.equal(s.headline, "needs-agent");
  assert.deepEqual(s.pending.map(p => p.criterion), ["verify"]);
  r = apply(r, criterion("other", { local: true }));
  r = apply(r, criterion("verify", { after: ["apply", "other"] }));
  r = apply(r, { op: "retire", id: "other" }, "user");
  assert.deepEqual(r.criteria.find(c => c.id === "verify").after, ["apply"]);
  r = apply(r, criterion("verify", { after: [] }));
  assert.deepEqual(summarize(r).pending, []);
});

test("a record whose only agent work is pending waits on its prerequisites' actors", () => {
  let r = apply(initial(), { op: "automatic", enabled: true }, "user");
  r = apply(r, criterion("review", { next: { kind: "external", name: "Review team", unblock: "Review delivered." } }));
  r = apply(r, criterion("merge", { after: ["review"] }));
  assert.equal(summarize(r).headline, "waiting-on-others");
  assert.equal(stopPolicy(r, start).kind, "allow");
  r = apply(r, criterion("cycle-free", { after: ["merge", "review"] }));
  assert.deepEqual(summarize(r).pending.find(p => p.criterion === "cycle-free").unblockedBy.map(x => x.criterion), ["review"]);
});

test("stop policy distinguishes external waits, status churn, and continuation limits", () => {
  let r = apply(initial(), { op: "automatic", enabled: true }, "user");
  assert.equal(stopPolicy(initial(), start).kind, "allow");
  assert.equal(stopPolicy(r, start).kind, "block");
  r = apply(r, criterion("decision", { next: { kind: "external", name: "Review team", unblock: "Review delivered." } }));
  assert.equal(summarize(r).headline, "waiting-on-others");
  assert.equal(stopPolicy(r, start).kind, "allow");
  r = apply(r, { op: "wait", id: "decision", next: { kind: "agent" } });
  const first = stopPolicy(r, start);
  r = apply(r, { op: "status", status: "Still working." });
  assert.equal(stopPolicy(r, { count: 1, seen: [first.fingerprint] }).kind, "stalled");
  assert.equal(stopPolicy(r, { count: 4, seen: [] }).kind, "limit");
  assert.equal(stopPolicy(apply(r, { op: "outcome", kind: "abandoned" }), start).kind, "allow");
});

test("retirement, user correction, invalid input and recorded outcomes stay distinct", () => {
  let r = apply(initial(), { op: "group", id: "rca", title: "RCA" });
  assert.equal(summarize(r).groups[0].complete, false);
  r = apply(r, { op: "group", id: "rca", title: "RCA", summary: "Cause unconfirmed" });
  assert.throws(() => apply(r, { op: "outcome", kind: "completed" }), /Unresolved/);
  r = apply(r, criterion("check", { group: "rca" }));
  r = apply(r, criterion("check", { statement: "Check staging", next: { kind: "agent" } }), "user");
  assert.equal(r.criteria[0].group, "rca");
  assert.equal(r.criteria[0].next.since, now);
  r = apply(r, verdict("check", { criterionRevision: 2 }));
  r = apply(r, { op: "retire", id: "check" }, "user");
  assert.equal(summarize(r).groups[0].complete, false);
  assert.equal(summarize(r).ready, false);
  r = apply(r, { op: "outcome", kind: "not-ours" }, "user");
  assert.equal(summarize(r).headline, "not-ours");
  assert.throws(() => apply(r, { op: "reopen" }), /No outcome/);
  assert.equal(apply(r, { op: "reopen" }, "user").outcome, null);
  assert.throws(() => apply(r, { op: "nonsense" }), /Unknown operation/);
  assert.throws(() => apply(r, { op: "source", id: "bad", kind: "work-item", url: "javascript:alert(1)" }), /Links must/);
  assert.throws(() => apply(r, { op: "source", id: "bad", kind: "work-item", url: "//not-a-url" }), /Links must/);
});

test("goal moves and replacements keep the criterion provenance", () => {
  let r = apply(initial(), { op: "source", id: "doc", url: "https://example.test/doc", kind: "document", ask: "Verify" });
  r = apply(r, criterion("check"));
  const target = { source: "doc", anchor: "CI", revision: "r1" };
  r = apply(r, { op: "move", id: "check", target, proposed: true, url: "https://example.test/pr" });
  assert.equal(r.criteria[0].refs.length, 0);
  r = apply(r, { op: "move", id: "check", target, url: "https://example.test/doc#ci" });
  assert.equal(r.criteria[0].local, false);
  assert.deepEqual(r.criteria[0].refs, [target]);
  assert.equal(r.criteria[0].proposedMove, undefined);
  r = apply(r, criterion("replacement", { refs: [target] }));
  assert.throws(() => apply(r, { op: "retire", id: "check", replacements: ["check"] }), /Invalid replacement/);
  r = apply(r, { op: "retire", id: "check", replacements: ["replacement"] });
  assert.deepEqual(r.criteria[0].replacements, ["replacement"]);
  r = apply(r, { op: "label", namespace: "dashboard", id: "queue", value: "support" }, "user");
  assert.equal(r.labels[0].value, "support");
  r = apply(r, { op: "label", namespace: "dashboard", id: "queue", value: null }, "user");
  assert.deepEqual(r.labels, []);
});

test("sqlite commits history atomically, rejects stale writers, and reopens per session", async () => {
  const dir = await mkdtemp(join(tmpdir(), "completion-"));
  const path = join(dir, "test.sqlite");
  const one = openStore(path);
  const two = openStore(path);
  const raw = new DatabaseSync(path);
  try {
    const observed = [];
    one.subscribe((session, revision) => observed.push([session, revision, two.read(session)?.revision]));
    one.apply("a", 0, { ...criterion("verify"), reason: "Track request" }, "agent", now);
    assert.throws(() => two.apply("a", 0, { op: "status", status: "Lost race", reason: "No" }, "agent"), /Reload/);
    raw.exec("CREATE TRIGGER reject_update BEFORE INSERT ON history WHEN NEW.revision=2 BEGIN SELECT RAISE(ABORT,'test failure'); END");
    assert.throws(() => one.apply("a", 1, { ...verdict("verify"), reason: "Verified" }, "agent"), /test failure/);
    assert.deepEqual(observed, [["a", 1, 1]]);
    assert.equal(two.history("a").length, 1);
    const [change] = two.changes();
    assert.deepEqual([change.session, change.revision], ["a", 1]);
    assert.deepEqual(two.changes(change.cursor), []);
    assert.equal(two.read("a").criteria[0].state, "open");
    assert.equal(two.read("b"), null);
  } finally {
    raw.close();
    two.close();
    one.close();
  }
  const reopened = openStore(path);
  try {
    assert.deepEqual(reopened.list().map(row => row.session), ["a"]);
    assert.equal(reopened.read("a").revision, 1);
  } finally {
    reopened.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("enabling continuation in the panel starts an idle Copilot session", async () => {
  const store = openStore(":memory:");
  const sent = [];
  const binding = adapter(store, () => "current", () => {}, { send: prompt => sent.push(prompt) });
  const toggle = (enabled, expectedRevision) => binding.update("current",
    { op: "automatic", enabled, expectedRevision, reason: "User toggle" }, "user");
  try {
    toggle(true, 0);
    await Promise.resolve();
    assert.equal(sent.length, 0, "a running session continues through its stop hook");
    toggle(false, 1);
    binding.report("current", "idle");
    toggle(true, 2);
    await Promise.resolve();
    assert.equal(sent.length, 1);
    assert.match(sent[0], /Read the completion record/);
    toggle(false, 3);
    toggle(true, 4);
    await Promise.resolve();
    assert.equal(sent.length, 1, "the started session is no longer idle");
  } finally {
    store.close();
  }
});

test("adapter and loopback panel enforce session identity and user-only actions", async () => {
  const store = openStore(":memory:");
  const binding = adapter(store, () => "current", () => {});
  const panel = await servePanel(binding, "current");
  try {
    const url = new URL(panel.url);
    const headers = { "X-Completion-Key": url.hash.slice(1) };
    const state = `${url.origin}/state`;
    assert.equal((await fetch(state)).status, 403);
    assert.equal((await fetch(url.origin)).status, 200);
    assert.equal((await fetch(`${url.origin}/panel.js`)).status, 200);
    const [read, update] = binding.tools;
    assert.throws(() => read.handler({}, { sessionId: "other" }), /does not belong/);
    const command = { op: "automatic", expectedRevision: 0, enabled: true, reason: "User opt-in" };
    assert.throws(() => update.handler(command, { sessionId: "current" }), /not available/);
    const post = (body, origin = url.origin) => fetch(state, { method: "POST",
      headers: { ...headers, "Content-Type": "application/json", Origin: origin }, body: JSON.stringify(body) });
    assert.equal((await post(command, "https://example.test")).status, 403);
    assert.equal((await post(command)).status, 200);
    assert.equal((await post(command)).status, 409);
    const result = await (await fetch(state, { headers })).json();
    assert.equal(result.record.automatic, true);
    assert.equal(binding.hooks.onAgentStop({ sessionId: "current" }).decision, "block");
    assert.equal(binding.hooks.onAgentStop({ sessionId: "current", stopHookActive: true }), undefined);
  } finally {
    panel.close();
    store.close();
  }
});
