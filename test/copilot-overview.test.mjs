import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { chromium } from "playwright-core";
import { adapter } from "../.github/extensions/completion/adapter.mjs";
import { copilotSessionExists, overviewActions } from "../.github/extensions/completion/overview-actions.mjs";
import { facets, filter, NUDGE_PROMPT } from "../.github/extensions/completion/overview.mjs";
import { serveOverview } from "../.github/extensions/completion/server.mjs";
import { openStore } from "../.github/extensions/completion/store.mjs";

const copilot = "10000000-0000-4000-8000-000000000001";
const waiting = "10000000-0000-4000-8000-000000000002";
const resolved = "10000000-0000-4000-8000-000000000003";
const archived = "10000000-0000-4000-8000-000000000004";
const other = "10000000-0000-4000-8000-000000000005";
const now = "2025-01-01T00:00:00Z";

function record(store, id, goal, next) {
  const apply = (revision, input) => store.apply(id, revision, { reason: "Fixture", ...input }, "agent", now);
  apply(0, { op: "goal", goal });
  apply(1, { op: "criterion", id: "check", statement: "Verify the change", check: "judgment", local: true });
  if (next) apply(2, next);
}

function fixture(store) {
  record(store, copilot, "Check the result");
  store.reportSession(copilot, "copilot", "active", now, { directory: "/projects/sample/src", gitRoot: "/projects/sample" });
  record(store, waiting, "Wait for review", { op: "wait", id: "check",
    next: { kind: "external", name: "Reviewer", unblock: "Review arrives" } });
  store.reportSession(waiting, "copilot", "idle", now);
  record(store, resolved, "Earlier work", { op: "outcome", kind: "abandoned" });
  store.reportSession(resolved, "copilot", "idle", now);
  record(store, archived, "Archived work");
  store.reportSession(archived, "copilot", "archived", now, { directory: "C:\\projects\\playground\\" });
  record(store, "ses_other", "OpenCode work");
  store.reportSession("ses_other", "opencode", "idle", now, { directory: "/projects/other" });
  record(store, "ses_unknown", "Unclassified work");
}

test("Copilot session existence uses COPILOT_HOME and preserves records when state cannot be checked", async t => {
  const home = await mkdtemp(join(tmpdir(), "completion-copilot-home-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const env = { COPILOT_HOME: home };
  const state = join(home, "session-state");
  assert.equal(copilotSessionExists(copilot, env), true, "unavailable state root");
  await mkdir(join(state, copilot), { recursive: true });
  assert.equal(copilotSessionExists(copilot, env), true);
  assert.equal(copilotSessionExists(waiting, env), false);
  assert.equal(copilotSessionExists("../outside", env), true);
  await t.test("unreadable session state", async t => {
    if (process.platform === "win32" || process.getuid?.() === 0) return t.skip("chmod cannot deny access here");
    await chmod(state, 0o000);
    try {
      assert.equal(copilotSessionExists(waiting, env), true);
    } finally {
      await chmod(state, 0o700);
    }
  });
});

test("Copilot overview marks missing sessions and derives the repository facet without exposing paths", t => {
  const store = openStore(":memory:");
  t.after(() => store.close());
  fixture(store);
  const { records } = overviewActions(store, undefined, session => session !== archived).read();
  assert.deepEqual(records.map(({ harness, sessionState }) => [harness, sessionState]), [
    ["copilot", "active"], ["copilot", "idle"], ["copilot", "idle"], ["copilot", "archived"],
  ]);
  assert.deepEqual(records.filter(view => view.sessionMissing).map(view => view.session), [archived]);
  assert.ok(!("sessionMissing" in store.view(archived)));
  assert.ok(records.every(record => !("directory" in record || "gitRoot" in record)));
  const menus = facets(records, { repositoryFacet: true, visibleGroups: new Set(["needs-user", "needs-agent"]) });
  const options = key => menus.find(menu => menu.key === key)?.groups[0].values;
  assert.equal(options("harness"), undefined);
  assert.deepEqual(options("repository"), [{ value: "playground", count: 1 }, { value: "sample", count: 1 }]);
  assert.deepEqual(filter(records, { repository: ["sample"] }).map(view => view.session), [copilot]);
  assert.ok(!facets(records).some(menu => menu.key === "repository"));
  assert.ok(!facets(records.filter(view => !view.repository), { repositoryFacet: true }).some(menu => menu.key === "repository"));
});

test("the session action sends exactly one UUID deep link to the opener", async () => {
  const opened = [];
  const { open_session } = overviewActions(null, url => opened.push(url), session => session === copilot);
  for (const input of [undefined, null, [], {}, { session: 123 }, { session: "ses_local" }, { session: `${copilot}\n` },
    { session: `ghapp://sessions/${copilot}` }, { session: `${copilot}?param` }, { session: copilot, url: "https://example.test" }]) {
    await assert.rejects(open_session(input), /only a UUID/);
  }
  await assert.rejects(open_session({ session: archived }), /missing and cannot be opened/);
  assert.deepEqual(opened, []);
  assert.deepEqual(await open_session({ session: copilot }), { opened: true });
  assert.deepEqual(opened, [`ghapp://sessions/${copilot}`]);
});

test("removal rechecks existence and releases only the missing Copilot record's source", t => {
  const store = openStore(":memory:");
  t.after(() => store.close());
  fixture(store);
  record(store, other, "Other harness");
  store.reportSession(other, "opencode", "idle", now);
  const source = { url: "https://example.test/issues/42", identity: "tracker:42" };
  store.apply(archived, 2, { op: "source", id: "request", kind: "work-item", ...source,
    ask: "Check the result", reason: "Fixture" }, "agent", now);
  let restored = false;
  const actions = overviewActions(store, undefined, session => session === copilot || (session === archived && restored));
  assert.equal(actions.read().records.find(view => view.session === archived).sessionMissing, true);
  assert.deepEqual(store.lookup({ url: source.url }), [{ session: archived, source: "request" }]);
  restored = true;
  assert.throws(() => actions.remove_record({ session: archived }), /Only records for missing/);
  assert.throws(() => actions.remove_record({ session: other }), /No Copilot completion record/);
  assert.throws(() => actions.remove_record({ session: archived, extra: true }), /only a UUID/);
  restored = false;
  assert.deepEqual(actions.remove_record({ session: archived }), { removed: true });
  assert.deepEqual(store.lookup({ url: source.url }), []);
  assert.deepEqual(store.lookup({ identity: source.identity }), []);
  assert.equal(store.read(archived), null);
  assert.deepEqual(store.history(archived), []);
  assert.ok(store.read(copilot));
  assert.ok(store.read(other));
});

test("directory metadata preserves the schema-2 store contract and completion record", async () => {
  const temp = await mkdtemp(join(tmpdir(), "completion-overview-"));
  const path = join(temp, "completion.sqlite");
  const identity = "tracker:42";
  try {
    const original = openStore(path);
    record(original, copilot, "Existing record");
    original.apply(copilot, 2, { op: "source", id: "request", kind: "work-item", identity,
      url: "https://example.test/issues/42", ask: "Check the result", reason: "Fixture" }, "agent", now);
    original.reportSession(copilot, "copilot", "active", now);
    const before = original.read(copilot);
    const history = original.history(copilot);
    original.close();
    const v2 = new DatabaseSync(path);
    v2.exec("DROP TABLE IF EXISTS session_context;");
    v2.close();

    const migrated = openStore(path);
    try {
      const handlers = adapter(migrated, () => copilot, assert.fail);
      assert.equal(migrated.view(copilot).sessionState, "active");
      assert.equal(migrated.view(copilot).directory, undefined);
      const cursor = migrated.changes().at(-1).cursor;
      handlers.reportDirectory(copilot, "/projects/sample/src", "/projects/sample");
      assert.deepEqual(migrated.changes(cursor).map(({ kind }) => kind), ["session"]);
      assert.equal(migrated.view(copilot).directory, "/projects/sample/src");
      assert.equal(migrated.view(copilot).gitRoot, "/projects/sample");

      const fixtureCode = await readFile(new URL("fixtures/store-v2.txt", import.meta.url), "utf8");
      const { openLegacyStore } = await import(`data:text/javascript;base64,${Buffer.from(fixtureCode).toString("base64")}`);
      const legacy = openLegacyStore(path);
      try {
        record(migrated, "ses_legacy", "Older harness record");
        legacy.reportSession("ses_legacy", "opencode", "active", now);
        legacy.reportSession(copilot, "copilot", "idle", now);
        assert.deepEqual(legacy.list().map(({ session, harness, sessionState }) => [session, harness, sessionState]),
          [[copilot, "copilot", "idle"], ["ses_legacy", "opencode", "active"]]);
        assert.deepEqual(legacy.lookup(identity), [{ session: copilot, source: "request" }]);
        assert.equal(migrated.view(copilot).directory, "/projects/sample/src");
      } finally {
        legacy.close();
      }
      assert.equal(migrated.view(copilot).sessionState, "idle");
      assert.equal(migrated.reportSession(copilot, "copilot", "idle", now), false);
      handlers.report(copilot, "idle");
      handlers.reportDirectory(copilot, "/projects/playground");
      assert.equal(migrated.view(copilot).gitRoot, null);
      assert.equal(overviewActions(migrated).read().records[0].repository, "playground");
      assert.deepEqual(migrated.read(copilot), before);
      assert.deepEqual(migrated.history(copilot), history);
    } finally {
      migrated.close();
    }
    const reopened = openStore(path);
    assert.equal(reopened.view(copilot).directory, "/projects/playground");
    reopened.close();
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

test("Copilot overview opens existing sessions and confirms removal of missing sessions in a sandboxed canvas", async t => {
  const executablePath = process.env.CHROME_BIN ?? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome", "/usr/bin/chromium"].find(existsSync);
  if (!executablePath) return t.skip("Chromium is unavailable; set CHROME_BIN to run the browser test");
  const store = openStore(":memory:");
  t.after(() => store.close());
  fixture(store);
  record(store, other, "Decide whether to proceed", { op: "wait", id: "check",
    next: { kind: "user", unblock: "Decision recorded" } });
  store.reportSession(other, "copilot", "idle", now);
  // A second value for the same key brings up the Labels facet next to the headline selector.
  store.apply(other, store.view(other).revision, { op: "label", namespace: "session", id: "project-team", value: "Delivery",
    reason: "Fixture" }, "agent", now);
  store.apply(copilot, 2, { op: "label", namespace: "session", id: "project-team", value: "Platform",
    reason: "Fixture" }, "agent", now);
  store.apply(copilot, 3, { op: "source", id: "runbook", kind: "document", url: "https://example.com/runbook",
    ask: "Verify the result", reason: "Fixture" }, "agent", now);
  const opened = [];
  let openerAvailable = true;
  const overview = await serveOverview(overviewActions(store, url => {
    if (!openerAvailable) throw new Error("No handler");
    opened.push(url);
  }, session => session !== archived));
  t.after(() => overview.close());
  const url = new URL(overview.url);
  const key = url.hash.slice(1);
  assert.equal((await fetch(`${url.origin}/read`)).status, 403);
  const headers = { "x-completion-key": key, "content-type": "application/json" };
  const post = { method: "POST", body: JSON.stringify({ session: copilot }) };
  assert.equal((await fetch(`${url.origin}/open_session`, { ...post, headers })).status, 403);
  const removePost = { method: "POST", body: JSON.stringify({ session: archived }) };
  assert.equal((await fetch(`${url.origin}/remove_record`, { ...removePost, headers })).status, 403);
  assert.equal((await fetch(`${url.origin}/remove_record`, { ...removePost, headers: { origin: url.origin,
    "content-type": "application/json" } })).status, 403);
  assert.deepEqual(opened, []);

  const browser = await chromium.launch({ executablePath });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  page.setDefaultNavigationTimeout(15000);
  const host = createServer((_req, res) => {
    res.setHeader("Content-Type", "text/html");
    res.end(`<iframe sandbox="allow-scripts allow-same-origin" src="${overview.url}" style="width: 850px; height: 700px"></iframe>`);
  }).listen(0, "127.0.0.1");
  t.after(() => host.close());
  await once(host, "listening");
  await page.goto(`http://127.0.0.1:${host.address().port}/`);
  const frame = page.frameLocator("iframe");
  const row = frame.getByRole("button", { name: "Check the result" });
  await row.waitFor();
  const existing = frame.locator("article").filter({ hasText: "Check the result" });
  assert.equal(await existing.getByRole("group", { name: "Labels" }).getByText("Platform").isVisible(), false);
  await existing.getByText("Details", { exact: true }).click();
  assert.equal(await existing.getByRole("group", { name: "Labels" }).getByText("Platform").isVisible(), true);
  assert.equal(await existing.getByRole("group", { name: "Sources" }).getByText("example.com").isVisible(), true);
  assert.equal(await frame.getByLabel("Project", { exact: true }).isVisible(), false);
  await frame.getByLabel("Headline label").selectOption("session/project-team");
  assert.equal(await existing.locator(".headline-label").textContent(), "Platform");
  assert.equal(await frame.locator("#needs-user .headline-label").textContent(), "Delivery");
  assert.equal(await frame.locator("#facets summary", { hasText: "Labels" }).isVisible(), true);
  assert.deepEqual(await frame.locator("#groups > section > h2, #groups > details > summary").allTextContents(), [
    "Needs action by me · 1", "Agent work · 1", "Waiting on others · 1", "Resolved · 1", "Archived with open work · 1",
  ]);
  assert.equal(await frame.locator("#needs-user").getByRole("button", { name: "Decide whether to proceed" }).isVisible(), true);
  assert.equal(await frame.locator("#needs-agent").getByRole("button", { name: "Check the result" }).isVisible(), true);
  await frame.getByText("Resolved · 1", { exact: true }).click();
  await frame.getByRole("button", { name: "Earlier work" }).waitFor();
  assert.equal(await frame.getByTitle("Harness", { exact: true }).count(), 0);

  await frame.getByTitle("Repository", { exact: true }).click();
  await frame.getByRole("checkbox", { name: "sample (1)" }).check();
  assert.equal(await frame.getByRole("button", { name: "Wait for review" }).count(), 0);
  await frame.getByRole("button", { name: "Remove Repository: sample filter" }).click();
  await frame.getByRole("button", { name: "Wait for review" }).waitFor();
  const actionCalled = page.waitForResponse(response => new URL(response.url()).pathname === "/open_session");
  await row.press("Enter");
  assert.equal((await actionCalled).status(), 200);
  assert.deepEqual(opened, [`ghapp://sessions/${copilot}`]);
  openerAvailable = false;
  await row.click();
  await existing.getByRole("button", { name: "Copy session ID" }).waitFor();
  assert.equal(await existing.getByLabel("Session ID").inputValue(), copilot);

  await frame.getByText("Archived with open work · 1", { exact: true }).click();
  const missing = frame.locator("article").filter({ hasText: "Archived work" });
  assert.equal(await missing.getByText("Session missing", { exact: true }).isVisible(), true);
  assert.equal(await missing.getByRole("button", { name: "Archived work" }).count(), 0);
  assert.equal(await missing.getByLabel("Session ID").inputValue(), archived);
  assert.equal(await missing.getByRole("button", { name: "Copy session ID" }).isVisible(), true);
  const remove = missing.getByRole("button", { name: "Remove record" });
  await remove.click();
  await missing.getByRole("button", { name: "Cancel" }).click();
  assert.ok(store.read(archived));
  await remove.click();
  const removal = page.waitForResponse(response => new URL(response.url()).pathname === "/remove_record");
  await missing.getByRole("button", { name: "Confirm removal" }).click();
  assert.equal((await removal).status(), 200);
  await missing.waitFor({ state: "detached" });
  assert.equal(store.read(archived), null);
});

function management(peers, { fail = false, accept = () => true } = {}) {
  const messages = [];
  return { messages, rpc: () => ({
    list: async () => {
      if (fail) throw new Error("Session management is off.");
      return { sessions: peers };
    },
    message: async params => {
      messages.push(params);
      return { accepted: accept(params.targetSessionId) };
    },
  }) };
}

test("Copilot nudges reach only live, idle, top-level peers with agent work through session management", async t => {
  const store = openStore(":memory:");
  t.after(() => store.close());
  fixture(store);
  record(store, other, "Rejected work");
  store.reportSession(other, "copilot", "idle", now);
  const peer = (sessionId, state = "idle", parentSessionId) => ({ sessionId, name: sessionId, cwd: "/", state, parentSessionId });
  const live = management([peer(copilot), peer(waiting), peer(archived, "busy"), peer(other)], { accept: id => id !== other });
  const actions = overviewActions(store, undefined, () => true, live.rpc);
  assert.deepEqual((await actions.sessions()).sessions.map(({ session, idle, parent }) => [session, idle, parent]),
    [[copilot, true, null], [waiting, true, null], [archived, false, null], [other, true, null]]);
  const result = await actions.nudge({ sessions: [copilot, waiting, archived, other, resolved, copilot] });
  assert.deepEqual(result.nudged.map(item => item.session), [copilot]);
  assert.deepEqual(result.skipped, [waiting, archived, other, resolved]);
  assert.deepEqual(live.messages.map(item => item.targetSessionId), [copilot, other]);
  assert.equal(live.messages[0].message, NUDGE_PROMPT);
  assert.equal(store.view(copilot).nudgedAt, result.nudged[0].at);
  await assert.rejects(actions.nudge({ sessions: ["ses_local"] }), /UUID/);
  await assert.rejects(actions.nudge({ sessions: [] }), /UUID/);

  const child = overviewActions(store, undefined, () => true, management([peer(copilot, "idle", waiting)]).rpc);
  assert.deepEqual((await child.nudge({ sessions: [copilot] })).skipped, [copilot]);
  for (const unavailable of [overviewActions(store), overviewActions(store, undefined, undefined, management([], { fail: true }).rpc)]) {
    assert.match((await unavailable.sessions()).unavailable, /experimental session management/);
    await assert.rejects(unavailable.nudge({ sessions: [copilot] }), /experimental session management/);
  }
});

test("the Copilot overview confirms one nudge for idle agent work and marks the nudged card", async t => {
  const executablePath = process.env.CHROME_BIN ?? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome", "/usr/bin/chromium"].find(existsSync);
  if (!executablePath) return t.skip("Chromium is unavailable; set CHROME_BIN to run the browser test");
  const store = openStore(":memory:");
  t.after(() => store.close());
  fixture(store);
  const live = management([{ sessionId: copilot, name: "x", cwd: "/", state: "idle" }]);
  const overview = await serveOverview(overviewActions(store, () => {}, () => true, live.rpc));
  t.after(() => overview.close());
  const disabled = await serveOverview(overviewActions(store, () => {}, () => true));
  t.after(() => disabled.close());
  const browser = await chromium.launch({ executablePath });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.goto(disabled.url);
  const unavailable = page.getByRole("button", { name: "Re-evaluate and continue (0)" });
  await unavailable.waitFor();
  assert.equal(await unavailable.isDisabled(), true);
  assert.equal(await page.locator("#nudge").getByText(/experimental session management/).isVisible(), true);

  await page.goto(overview.url);
  const open = page.getByRole("button", { name: "Re-evaluate and continue (1)" });
  await open.waitFor();
  await open.click();
  assert.deepEqual(await page.locator("#nudge li").allTextContents(), ["Check the result"]);
  await page.getByRole("button", { name: "Cancel" }).click();
  assert.equal(live.messages.length, 0);
  await open.click();
  await page.getByRole("button", { name: "Send to 1" }).click();
  await page.getByRole("button", { name: "Re-evaluate and continue (0)" }).waitFor();
  assert.deepEqual(live.messages.map(item => item.targetSessionId), [copilot]);
  const card = page.locator("#needs-agent article").filter({ hasText: "Check the result" });
  assert.match(await card.locator(".nudged").textContent(), /^Nudged (just now|\d+ \w+ ago)$/);
});
