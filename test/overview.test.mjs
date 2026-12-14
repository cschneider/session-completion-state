import assert from "node:assert/strict";
import test from "node:test";
import { card, classify, commonLabels, facets, facetValue, filter, NUDGE_PROMPT, nudgeTargets, ownRecords, recent } from "../.github/extensions/completion/overview.mjs";

test("each overview selects only records explicitly marked for its harness", () => {
  const copilot = { harness: "copilot" };
  const opencode = { harness: "opencode" };
  const views = [null, copilot, {}, opencode, { harness: "other" }, { harness: null }];
  assert.deepEqual(ownRecords(views, "copilot"), [copilot]);
  assert.deepEqual(ownRecords(views, "opencode"), [opencode]);
  assert.deepEqual(ownRecords(views, undefined), []);
});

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
  assert.equal(classify({ sessionState: "archived", orphaned: false, headline: "needs-agent" }), "archived");
  assert.equal(classify({ sessionState: "archived", outcome: { kind: "completed" } }), "resolved");
  assert.equal(classify({ outcome: null, headline: "waiting-on-others" }), "waiting-on-others");
  assert.equal(classify({ headline: "needs-user" }), "needs-user");
  assert.equal(classify({ headline: "needs-agent" }), "needs-agent");
  assert.equal(classify({}), "needs-agent");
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
    assert.equal(card(view).chips[0].url, item.url);
  }
  assert.equal(card({ session: "ses_one", sources: [{ ...jira, removed: true }] }).source, undefined);
  assert.equal(card({ sources: [jira] }).source, "Jira");
  assert.equal(card({ goal, sources: [{ ...jira, url: "invalid" }] }).title, goal);
});

test("rows put the initiating chip first, omit removed sources, and separate overflow after five", () => {
  const added = item => ({ ...item, role: "added" });
  const primary = { ...pr, ask: "Review the change", endState: "met" };
  const slackUrlOnly = source("https://example.slack.com/archives/C67890/p1712345678000000");
  const sources = [added(jira), { ...added(pr), removed: true }, added(slack), primary,
    added(source("https://github.com/owner/repo/issues/31")), added(source("https://example.org/document")),
    added(slackUrlOnly), added(source("https://docs.example.org/guide"))];
  const { chips, overflow } = card({ sources });
  assert.deepEqual(chips.map(({ tag, name, primary, met }) => [tag, name, primary, met]), [
    ["PR", "demo#4", true, true], ["Jira", "DEMO-12", false, false], ["Slack", "C12345", false, false],
    ["Issue", "repo#31", false, false], ["Link", "example.org", false, false],
  ]);
  assert.deepEqual(chips[0], { id: primary.id, tag: "PR", name: "demo#4", url: primary.url, ask: primary.ask, identity: null, primary: true, met: true });
  assert.deepEqual(overflow.map(chip => chip.name), ["C67890", "docs.example.org"]);
  assert.deepEqual(card({ sources: sources.slice(0, 6) }).overflow, []);
  assert.deepEqual(card({ sources: [added(jira), { ...pr, removed: true }] }).chips.map(chip => chip.primary), [false]);
  assert.deepEqual(card({}).chips, []);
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
  const needsUser = { headline: "needs-user", nextActors: [{ kind: "user" }, { kind: "agent", pending: true }] };
  assert.deepEqual(card(needsUser).badges, []);
  assert.deepEqual(card({ ...needsUser, nextActors: [...needsUser.nextActors, { kind: "agent" }] }).badges,
    ["Agent can also act"]);
  assert.deepEqual(card({}).badges, []);
});

const label = (id, value) => ({ namespace: "board", id, value });
const records = [
  { session: "ses_jira", sources: [jira], labels: [label("lane", "alpha"), label("single", "fixed")], headline: "needs-user" },
  { session: "ses_slack", sources: [slack], labels: [label("lane", "alpha"), label("single", "fixed")], headline: "waiting-on-others" },
  { session: "ses_pr", sources: [pr], labels: [label("lane", "beta"), label("single", "fixed")] },
  { session: "ses_local", labels: [label("single", "fixed")], outcome: { kind: "completed" } },
  { session: "ses_other", sources: [source("https://example.org/document")], labels: [label("lane", "not set"), label("single", "fixed")] },
];

test("a valid channel label names only the initiating Slack source and matches its Where count", () => {
  const named = { goal: "Verify the change", sources: [slack, { ...slack, role: "added" }], labels: [
    label("channel", "invalid"), { namespace: "team", id: "channel", value: "#example-channel.ops" },
  ] };
  const invalid = { sources: [slack], labels: [label("channel", "#bad channel"), label("channel", `#${"a".repeat(81)}`)] };
  const nonSlack = { sources: [jira, { ...slack, role: "added" }], labels: [label("channel", "#example-channel.ops")] };
  assert.equal(card(named).title, "#example-channel.ops · Verify the change");
  assert.deepEqual(card(named).chips.map(chip => chip.name), ["#example-channel.ops", "C12345"]);
  assert.equal(card(invalid).chips[0].name, "C12345");
  assert.deepEqual(card(nonSlack).chips.map(chip => chip.name), ["DEMO-12", "C12345"]);
  const views = [named, invalid, nonSlack];
  assert.deepEqual(facets(views).find(menu => menu.key === "where").groups[0].values, [
    { value: "#example-channel.ops", count: 1 }, { value: "C12345", count: 1 }, { value: "DEMO", count: 1 },
  ]);
  assert.deepEqual(filter(views, { where: ["#example-channel.ops"] }), [named]);
  assert.deepEqual(filter(views, { where: ["C12345"] }), [invalid]);
});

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
    ["Agent work", 2], ["Needs action by me", 1], ["Resolved", 1], ["Waiting on others", 1],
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
  const visibleGroups = new Set(["needs-user", "needs-agent", "waiting-on-others"]);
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
  assert.deepEqual(values(resolved, "state").map(choice => choice.value), ["needs-user", "resolved", "waiting-on-others"]);

  visibleGroups.add("archived");
  const expanded = facets(views, { visibleGroups, selected });
  assert.deepEqual(values(expanded, "board/extra"), [{ value: "archived", count: 1 }]);
  assert.deepEqual(values(expanded, "state").map(choice => choice.value), ["archived", "needs-user", "resolved", "waiting-on-others"]);
  assert.equal(facetValue("state", "archived"), "Archived with open work");

  assert.deepEqual(facets(views, { visibleGroups: new Set(), selected: { state: ["archived"] } }), [
    { key: "state", label: "State", groups: [{ key: "state", values: [{ value: "archived", count: 0 }] }] },
  ]);
});

test("filters OR within a key and AND across keys, without matching missing labels", () => {
  assert.deepEqual(filter(records, { source: ["jira", "slack"], "board/lane": ["alpha"], state: ["needs-user"] }), [records[0]]);
  assert.deepEqual(filter(records, { state: ["needs-agent"] }), [records[2], records[4]]);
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

test("the overview leaves out subsessions and nudges only idle, top-level agent work not updated since its last nudge", () => {
  assert.deepEqual(ownRecords([{ harness: "opencode", parent: "ses_parent" }, { harness: "opencode", parent: null }], "opencode"),
    [{ harness: "opencode", parent: null }]);
  assert.equal(NUDGE_PROMPT, "Re-evaluate your completion criteria against current evidence and continue the agent's work. " +
    "This is an automatic nudge from the completion overview, not an answer to any question you asked the user.");
  const updatedAt = "2026-01-02T00:00:00.000Z";
  const agent = session => ({ session, headline: "needs-agent", updatedAt });
  const views = [agent("idle"), agent("busy"), agent("archived"), agent("child"), agent("unknown"),
    { ...agent("stale-nudge"), nudgedAt: "2026-01-01T00:00:00.000Z" }, { ...agent("nudged"), nudgedAt: updatedAt },
    { ...agent("record-child"), parent: "idle" }, { ...agent("record-archived"), sessionState: "archived" },
    { ...agent("user"), headline: "needs-user" }];
  const sessions = new Map([["idle", { idle: true }], ["busy", { idle: false }], ["archived", { idle: true, archived: true }],
    ["child", { idle: true, parent: "idle" }], ["stale-nudge", { idle: true }], ["nudged", { idle: true }],
    ["record-child", { idle: true }], ["record-archived", { idle: true }], ["user", { idle: true }]]);
  assert.deepEqual(nudgeTargets(views, sessions).map(view => view.session), ["idle", "stale-nudge"]);
  assert.equal(card({ ...agent("x"), nudgedAt: updatedAt }).nudgedAt, updatedAt);
  assert.equal(card({ ...agent("x"), nudgedAt: "invalid" }).nudgedAt, undefined);
});

test("cards lead with the session title, a promoted label and only the labels that tell records apart", () => {
  const team = { namespace: "consumer", id: "team", value: "Platform" };
  const owner = { namespace: "session", id: "owner", value: "Example Corp" };
  const view = { session: "ses_one", goal: "Verify the rollout on every region", sessionTitle: "Rollout check",
    sources: [{ role: "initiating", url: "https://example.atlassian.net/browse/DEMO-12" }], labels: [team, owner] };
  assert.equal(card(view).title, "Rollout check");
  assert.equal(card(view).goal, "Verify the rollout on every region");
  assert.equal(card({ ...view, sessionTitle: "Verify the rollout on every region" }).goal, "");
  for (const placeholder of ["New session - 2026-01-08T10:00:00.000Z", "Untitled", "ses_one", " "]) {
    assert.equal(card({ ...view, sessionTitle: placeholder }).title, "DEMO-12 · Verify the rollout on every region");
    assert.equal(card({ ...view, sessionTitle: placeholder }).goal, "");
  }
  assert.equal(card(view).headline, undefined);
  assert.deepEqual(card(view, { headline: "session/owner" }).headline, { name: "Owner", value: "Example Corp" });
  assert.deepEqual(card({ ...view, labels: [team] }, { headline: "session/owner" }).headline, { name: "Owner", value: null });
  assert.deepEqual(card(view, { headline: "session/owner", common: [team] }).labels, []);
  assert.deepEqual(card(view).labels.map(label => label.key), ["consumer/team", "session/owner"]);

  const other = { ...view, session: "ses_two", labels: [team, { ...owner, value: "Other Corp" }] };
  assert.deepEqual(commonLabels([view, other]), [team]);
  assert.deepEqual(commonLabels([view]), []);
  assert.deepEqual(commonLabels([view, { session: "ses_three" }]), []);
});
