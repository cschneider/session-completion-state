import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { chromium } from "playwright-core";
import { adapter } from "../.github/extensions/completion/adapter.mjs";
import { overviewActions } from "../.github/extensions/completion/overview-actions.mjs";
import { facets, filter } from "../.github/extensions/completion/overview.mjs";
import { serveOverview } from "../.github/extensions/completion/server.mjs";
import { openStore } from "../.github/extensions/completion/store.mjs";

const copilot = "10000000-0000-4000-8000-000000000001";
const waiting = "10000000-0000-4000-8000-000000000002";
const resolved = "10000000-0000-4000-8000-000000000003";
const archived = "10000000-0000-4000-8000-000000000004";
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

test("Copilot overview reads only Copilot records and derives the repository facet without exposing paths", t => {
  const store = openStore(":memory:");
  t.after(() => store.close());
  fixture(store);
  const { records } = overviewActions(store).read();
  assert.deepEqual(records.map(({ harness, sessionState }) => [harness, sessionState]), [
    ["copilot", "active"], ["copilot", "idle"], ["copilot", "idle"], ["copilot", "archived"],
  ]);
  assert.ok(records.every(record => !("directory" in record || "gitRoot" in record)));
  const menus = facets(records, { repositoryFacet: true, visibleGroups: new Set(["needs-action"]) });
  const options = key => menus.find(menu => menu.key === key)?.groups[0].values;
  assert.equal(options("harness"), undefined);
  assert.deepEqual(options("repository"), [{ value: "playground", count: 1 }, { value: "sample", count: 1 }]);
  assert.deepEqual(filter(records, { repository: ["sample"] }).map(view => view.session), [copilot]);
  assert.ok(!facets(records).some(menu => menu.key === "repository"));
  assert.ok(!facets(records.filter(view => !view.repository), { repositoryFacet: true }).some(menu => menu.key === "repository"));
});

test("the session action sends exactly one UUID deep link to the opener", async () => {
  const opened = [];
  const { open_session } = overviewActions(null, url => opened.push(url));
  for (const input of [undefined, null, [], {}, { session: 123 }, { session: "ses_local" }, { session: `${copilot}\n` },
    { session: `ghapp://sessions/${copilot}` }, { session: `${copilot}?param` }, { session: copilot, url: "https://example.test" }]) {
    await assert.rejects(open_session(input), /only a UUID/);
  }
  assert.deepEqual(opened, []);
  assert.deepEqual(await open_session({ session: copilot }), { opened: true });
  assert.deepEqual(opened, [`ghapp://sessions/${copilot}`]);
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

test("Copilot overview serves all four groups and opens a session from a sandboxed canvas", async t => {
  const executablePath = process.env.CHROME_BIN ?? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome", "/usr/bin/chromium"].find(existsSync);
  if (!executablePath) return t.skip("Chromium is unavailable; set CHROME_BIN to run the browser test");
  const store = openStore(":memory:");
  t.after(() => store.close());
  fixture(store);
  const opened = [];
  let openerAvailable = true;
  const overview = await serveOverview(overviewActions(store, url => {
    if (!openerAvailable) throw new Error("No handler");
    opened.push(url);
  }));
  t.after(() => overview.close());
  const url = new URL(overview.url);
  const key = url.hash.slice(1);
  assert.equal((await fetch(`${url.origin}/read`)).status, 403);
  const headers = { "x-completion-key": key, "content-type": "application/json" };
  const post = { method: "POST", body: JSON.stringify({ session: copilot }) };
  assert.equal((await fetch(`${url.origin}/open_session`, { ...post, headers })).status, 403);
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
  assert.equal(await frame.getByLabel("Project").isVisible(), false);
  for (const text of ["Needs action · 1", "Waiting on others · 1", "Resolved · 1", "Archived with open work · 1"]) {
    assert.equal(await frame.getByText(text, { exact: true }).isVisible(), true);
  }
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
  await frame.getByRole("button", { name: "Copy session ID" }).waitFor();
  assert.equal(await frame.getByLabel("Session ID").inputValue(), copilot);
});
