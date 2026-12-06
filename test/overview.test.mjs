import assert from "node:assert/strict";
import test from "node:test";
import { card, classify, facets, facetValue, filter, recent } from "../.github/extensions/completion/overview.mjs";

const source = (url, identity) => ({ role: "initiating", url, identity });
const jira = source("https://jira.example.org/browse/DEMO-12");
const slack = source("https://example.slack.com/archives/C12345/p1712345678000000", "slack-thread:T12345/C12345/1712345678.000000");
const pr = source("https://github.com/example/demo/pull/4");

test("overview classification prioritizes outcomes, then orphaned records, then the headline", () => {
  for (const kind of ["completed", "abandoned", "not-ours"]) {
    assert.equal(classify({ outcome: { kind }, orphaned: true, headline: "waiting-on-others" }), "resolved");
  }
  assert.equal(classify({ orphaned: true, headline: "waiting-on-others" }), "archived");
  assert.equal(classify({ orphaned: true, headline: "needs-agent" }), "archived");
  assert.equal(classify({ outcome: null, headline: "waiting-on-others" }), "waiting-on-others");
  for (const headline of ["needs-user", "needs-agent", undefined]) {
    assert.equal(classify({ headline }), "needs-action");
  }
});

test("overview titles prefix the goal with the active initiating source label", () => {
  const goal = "Verify the change";
  const namedSlack = source("https://example.slack.com/archives/example-room/p1712345678000000");
  const slackNamedByIdentity = { ...slack, identity: `${slack.identity}:#sample-room` };
  for (const [item, title] of [
    [jira, `DEMO-12 · ${goal}`],
    [namedSlack, `#example-room · ${goal}`],
    [slackNamedByIdentity, `#sample-room · ${goal}`],
    [slack, goal],
    [pr, `example/demo#4 · ${goal}`],
    [source("https://github.com/example/demo/issues/3"), `example/demo#3 · ${goal}`],
    [source("https://example.org/document"), goal],
  ]) {
    const view = { session: "ses_one", sources: [{ ...pr, role: "added" }, item] };
    assert.equal(card({ ...view, goal }).title, title);
    assert.equal(card(view).url, item.url);
  }
  assert.equal(card({ session: "ses_one", sources: [{ ...jira, removed: true }] }).source, undefined);
  assert.equal(card({ sources: [jira] }).source, "Jira");
  assert.equal(card({ goal, sources: [{ ...jira, url: "invalid" }] }).title, goal);
});

test("overview titles fall back to the first status sentence or untitled and date", () => {
  const view = { session: "ses_one", updatedAt: "2026-01-08T12:34:56.000Z" };
  assert.equal(card({ ...view, sources: [jira], status: "Review pending. More details follow." }).title, "DEMO-12 · Review pending.");
  assert.equal(card({ ...view, status: `${"a".repeat(125)}. More follows.` }).title, `${"a".repeat(119)}…`);
  assert.equal(card({ ...view, goal: " ", sources: [jira] }).title, "DEMO-12 · Untitled session · 2026-01-08");
  for (const value of ["", jira.url, view.session]) {
    assert.equal(card({ ...view, goal: value, status: value }).title, "Untitled session · 2026-01-08");
  }
  assert.equal(card({ ...view, status: `${jira.url}. Review pending.` }).title, "Untitled session · 2026-01-08");
  assert.equal(card({ session: "ses_one", updatedAt: "invalid" }).title, "Untitled session");
});

test("rows show current status, external unblock or name, and outstanding work badges", () => {
  const waiting = { headline: "waiting-on-others", status: "Status", nextActors: [
    { kind: "agent" }, { kind: "external", name: "Maintainer", unblock: "Review submitted" },
    { kind: "external", name: "Other" },
  ] };
  assert.equal(card(waiting).meta, "Waiting: Review submitted");
  assert.equal(card({ ...waiting, nextActors: [{ kind: "external", name: "Maintainer" }] }).meta, "Waiting: Maintainer");
  assert.equal(card({ ...waiting, nextActors: [] }).meta, "Status");
  assert.equal(card({ ...waiting, outcome: { kind: "completed" } }).meta, "Status");
  assert.equal(card({ status: "Current status" }).meta, "Current status");
  assert.deepEqual(card({ overdue: ["review"], orphaned: true }).badges, ["overdue"]);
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

test("dropdowns count sources, locations, grouped labels and states, and hide with fewer than two choices", () => {
  const result = facets(records);
  assert.deepEqual(result.map(facet => facet.label), ["Source", "Where", "Labels", "State"]);
  assert.deepEqual(result[1].groups, [{ key: "where", values: [
    { value: "C12345", count: 1 }, { value: "DEMO", count: 1 }, { value: "example/demo", count: 1 },
  ] }]);
  assert.deepEqual(result[2].groups, [
    { key: "board/lane", values: [{ value: "alpha", count: 2 }, { value: "beta", count: 1 }, { value: "not set", count: 1 }] },
    { key: "board/single", values: [{ value: "fixed", count: 5 }] },
  ]);
  assert.deepEqual(result[3].groups[0].values.map(({ value, count }) => [facetValue("state", value), count]), [
    ["Needs action", 3], ["Resolved", 1], ["Waiting on others", 1],
  ]);
  assert.deepEqual(facets([{ labels: [label("lane", "alpha")] }, {}]), []);
  assert.deepEqual(facets([]), []);
  assert.deepEqual(facets([...records, { sources: [source("https://github.com/example/demo/issues/3")] },
    { sources: [source("https://example.org/item", "jira-issue:123")] }])[0].groups[0].values, [
    { value: "jira", count: 2 }, { value: "github-issue", count: 1 }, { value: "github-pr", count: 1 },
    { value: "none", count: 1 }, { value: "other", count: 1 }, { value: "slack", count: 1 },
  ]);
});

test("source filter values use their display names", () => {
  assert.deepEqual(
    ["jira", "slack", "github-pr", "github-issue", "other", "none"].map(value => facetValue("source", value)),
    ["Jira", "Slack", "GitHub PR", "GitHub issue", "Other", "No source"],
  );
});

test("facets count only the visible groups and retain selected zero-count choices", () => {
  const archived = { orphaned: true, sources: [pr], labels: [label("extra", "archived")] };
  const views = [records[0], records[1], records[3], archived];
  const visibleGroups = new Set(["needs-action", "waiting-on-others"]);
  const selected = { "board/extra": ["archived"] };
  const values = (menus, key) => menus.flatMap(menu => menu.groups).find(group => group.key === key)?.values;

  const collapsed = facets(views, { visibleGroups, selected });
  assert.deepEqual(values(collapsed, "source"), [{ value: "jira", count: 1 }, { value: "slack", count: 1 }]);
  assert.deepEqual(values(collapsed, "where"), [{ value: "C12345", count: 1 }, { value: "DEMO", count: 1 }]);
  assert.deepEqual(values(collapsed, "board/extra"), [{ value: "archived", count: 0 }]);
  assert.deepEqual(values(collapsed, "board/single"), [{ value: "fixed", count: 2 }]);
  assert.deepEqual(filter(views, selected), [archived]);

  visibleGroups.add("resolved");
  const resolved = facets(views, { visibleGroups, selected });
  assert.deepEqual(values(resolved, "board/single"), [{ value: "fixed", count: 3 }]);
  assert.deepEqual(values(resolved, "state").map(choice => choice.value), ["needs-action", "resolved", "waiting-on-others"]);

  visibleGroups.add("archived");
  const expanded = facets(views, { visibleGroups, selected });
  assert.deepEqual(values(expanded, "board/extra"), [{ value: "archived", count: 1 }]);
  assert.deepEqual(values(expanded, "state").map(choice => choice.value), ["archived", "needs-action", "resolved", "waiting-on-others"]);
  assert.equal(facetValue("state", "archived"), "Archived with open work");

  assert.deepEqual(facets(views, { visibleGroups: new Set(), selected: { state: ["archived"] } }), [
    { key: "state", label: "State", groups: [{ key: "state", values: [{ value: "archived", count: 0 }] }] },
  ]);
});

test("filters OR within a key and AND across keys, without matching missing labels", () => {
  assert.deepEqual(filter(records, { source: ["jira", "slack"], "board/lane": ["alpha"], state: ["needs-action"] }), [records[0]]);
  assert.deepEqual(filter(records, { "board/lane": ["alpha", "beta"], "board/single": ["fixed"] }), records.slice(0, 3));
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
    { orphaned: true, updatedAt: "2024-01-01T00:00:00.000Z" },
  ];
  assert.deepEqual(recent(views, now), [views[0], views[2], views[5], views[6], views[7]]);
});
