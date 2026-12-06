import assert from "node:assert/strict";
import test from "node:test";
import { card, classify, facets, facetValue, filter, recent } from "../.github/extensions/completion/overview.mjs";

const source = (url, identity) => ({ role: "initiating", url, identity });
const jira = source("https://jira.example.org/browse/DEMO-12");
const slack = source("https://example.slack.com/archives/C12345/p1712345678000000", "slack-thread:T12345/C12345/1712345678.000000");
const pr = source("https://github.com/example/demo/pull/4");

test("overview classification gives outcomes precedence over the headline", () => {
  for (const kind of ["completed", "abandoned", "not-ours"]) {
    assert.equal(classify({ outcome: { kind }, headline: "waiting-on-others" }), "resolved");
  }
  assert.equal(classify({ outcome: null, headline: "waiting-on-others" }), "waiting-on-others");
  for (const headline of ["needs-user", "needs-agent", undefined]) {
    assert.equal(classify({ headline }), "needs-action");
  }
});

test("card titles use the active initiating source and fall back to the URL and then the session", () => {
  const goal = "Verify the change";
  const namedSlack = source("https://example.slack.com/archives/example-room/p1712345678000000");
  const slackNamedByIdentity = { ...slack, identity: `${slack.identity}:#sample-room` };
  for (const [item, title] of [
    [jira, `DEMO-12 — ${goal}`],
    [namedSlack, `#example-room — ${goal}`],
    [slackNamedByIdentity, `#sample-room — ${goal}`],
    [slack, goal],
    [pr, `example/demo#4 — ${goal}`],
    [source("https://github.com/example/demo/issues/3"), `example/demo#3 — ${goal}`],
    [source("https://example.org/document"), goal],
  ]) {
    const view = { session: "ses_one", sources: [{ ...pr, role: "added" }, item] };
    assert.equal(card({ ...view, goal }).title, title);
    assert.equal(card(view).title, item.url);
    assert.equal(card(view).url, item.url);
  }
  assert.equal(card({ session: "ses_one", sources: [{ ...jira, removed: true }] }).title, "ses_one");
  assert.equal(card({ session: "ses_one" }).title, "ses_one");
  assert.equal(card({ goal, sources: [{ ...jira, url: "invalid" }] }).title, goal);
});

test("cards show current status, external unblock or name, and outstanding work badges", () => {
  const waiting = { headline: "waiting-on-others", status: "Status", nextActors: [
    { kind: "agent" }, { kind: "external", name: "Maintainer", unblock: "Review submitted" },
    { kind: "external", name: "Other" },
  ] };
  assert.equal(card(waiting).meta, "Waiting: Review submitted");
  assert.equal(card({ ...waiting, nextActors: [{ kind: "external", name: "Maintainer" }] }).meta, "Waiting: Maintainer");
  assert.equal(card({ ...waiting, nextActors: [] }).meta, undefined);
  assert.equal(card({ ...waiting, outcome: { kind: "completed" } }).meta, undefined);
  assert.equal(card({ status: "Current status" }).meta, "Current status");
  assert.deepEqual(card({ overdue: ["review"], orphaned: true }).badges, ["overdue", "archived with open work"]);
  assert.deepEqual(card({}).badges, []);
});

const label = (id, value) => ({ namespace: "board", id, value });
const records = [
  { session: "ses_jira", sources: [jira], labels: [label("lane", "alpha"), label("single", "fixed")] },
  { session: "ses_slack", sources: [slack], labels: [label("lane", "alpha"), label("single", "fixed")], headline: "waiting-on-others" },
  { session: "ses_pr", sources: [pr], labels: [label("lane", "beta"), label("single", "fixed")] },
  { session: "ses_local", labels: [label("single", "fixed")], outcome: { kind: "completed" } },
  { session: "ses_other", sources: [source("https://example.org/document")], labels: [label("lane", "not set"), label("single", "fixed")] },
];

test("facets count sources, locations, labels and states; omit single-valued facets and sort by count then name", () => {
  const result = facets(records);
  assert.deepEqual(result.map(facet => facet.key), ["source", "where", "board/lane", "state"]);
  assert.deepEqual(result[1], { key: "where", label: "Where", values: [
    { value: "C12345", count: 1 }, { value: "DEMO", count: 1 }, { value: "example/demo", count: 1 },
  ] });
  assert.deepEqual(result[2].values, [
    { value: "alpha", count: 2 }, { value: "beta", count: 1 }, { value: "not set", count: 1 }, { value: null, count: 1 },
  ]);
  assert.equal(facetValue("board/lane", null), "not set");
  assert.deepEqual(result[3].values.map(({ value, count }) => [facetValue("state", value), count]), [
    ["Needs action", 3], ["Resolved", 1], ["Waiting on others", 1],
  ]);
  assert.deepEqual(facets(records.slice(0, 1)), []);
  assert.deepEqual(facets([]), []);
  assert.deepEqual(facets([...records, { sources: [source("https://github.com/example/demo/issues/3")] },
    { sources: [source("https://example.org/item", "jira-issue:123")] }])[0].values, [
    { value: "jira", count: 2 }, { value: "github-issue", count: 1 }, { value: "github-pr", count: 1 },
    { value: "none", count: 1 }, { value: "other", count: 1 }, { value: "slack", count: 1 },
  ]);
});

test("filters OR within a facet and AND across facets, including missing label values", () => {
  assert.deepEqual(filter(records, { source: ["jira", "slack"], "board/lane": ["alpha"], state: ["needs-action"] }), [records[0]]);
  assert.deepEqual(filter(records, { "board/lane": ["alpha", null] }), [records[0], records[1], records[3]]);
  assert.deepEqual(filter(records, { "board/lane": ["not set"], source: [] }), [records[4]]);
  assert.deepEqual(filter(records, { where: ["C12345", "example/demo"] }), [records[1], records[2]]);
  assert.deepEqual(filter(records, {}), records);
});

test("only resolutions updated in the last seven days appear; ongoing work is not age-limited", () => {
  const now = Date.parse("2026-01-08T00:00:00.000Z");
  const views = [
    { outcome: { kind: "completed" }, updatedAt: "2026-01-01T00:00:00.000Z" },
    { outcome: { kind: "abandoned" }, updatedAt: "2025-12-31T23:59:59.999Z" },
    { outcome: { kind: "not-ours" }, updatedAt: "2026-01-03T00:00:00.000Z" },
    { outcome: { kind: "completed" } },
    { outcome: { kind: "completed" }, updatedAt: "2026-01-09T00:00:00.000Z" },
    { status: "Pending", updatedAt: "2024-01-01T00:00:00.000Z" },
    { headline: "waiting-on-others" },
  ];
  assert.deepEqual(recent(views, now), [views[0], views[2], views[5], views[6]]);
});
