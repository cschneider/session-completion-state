import assert from "node:assert/strict";
import { constants } from "node:fs";
import { access, readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { build } from "esbuild";

async function chromeExecutable() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
  for (const path of ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"]) {
    if (await access(path, constants.X_OK).then(() => true, () => false)) return path;
  }
}

function panelHost() {
  const criterion = { id: "check", statement: "Verify the change", revision: 2, state: "open", group: null, refs: [],
    next: { kind: "user", since: "2026-01-01" } };
  const record = { revision: 3, groups: [], criteria: [criterion],
    labels: [{ namespace: "session", id: "project-team", value: "Platform" }],
    sources: [
      { id: "runbook", kind: "document", url: "https://example.com/runbook", ask: "Verify the result", role: "initiating",
        identity: "doc:runbook" },
      { kind: "document", url: "https://example.com/old", ask: "Old runbook", removed: true },
    ] };
  const params = new URL(location.href).searchParams;
  criterion.check = params.has("manual") || params.has("draft") ? "manual" : "judgment";
  const outcomeKind = params.get("outcome");
  const withDraft = params.has("draft");
  const withPending = params.has("pending");
  const withLinks = params.has("links");
  const summary = { headline: outcomeKind ?? "needs-user", overdue: [], groups: [] };
  if (withLinks) {
    record.sources[0].origin = "default";
    record.links = [{ url: record.sources[0].url, title: "Runbook", kind: "issue" }];
  }
  if (withPending) {
    record.criteria.push({ id: "apply", statement: "Apply the change", revision: 1, state: "open", group: null, refs: [],
      after: ["check"], next: { kind: "agent", since: "2026-01-01" } });
    summary.pending = [{ criterion: "apply", after: ["check"], unblockedBy: [{ criterion: "check", kind: "user", name: null }] }];
  }
  if (params.has("mixed")) {
    const group = { id: "review", title: "Review" };
    record.groups = [group];
    summary.groups = [group];
    criterion.group = group.id;
    record.criteria.unshift({ ...criterion, id: "prepare", statement: "Prepare the change", next: { ...criterion.next, kind: "agent" } });
  }
  if (withDraft) criterion.draft = { state: "pending", target: "https://example.com/issues/3", text: "Full draft\n\nFooter" };
  if (outcomeKind) record.outcome = { kind: outcomeKind, reason: "An outcome was recorded" };
  globalThis.writes = [];
  if (params.has("norecord")) {
    let noRecord = { actor: "agent", reason: "Design question only", at: "2026-01-01" };
    globalThis.completionHost = {
      async request(path, command) {
        if (command) {
          writes.push(command);
          noRecord = command.clear ? null : { actor: "user", reason: command.reason, at: "2026-01-02" };
        }
        return { record: null, summary: null, noRecord, capabilities: { reminders: !params.has("off") } };
      },
    };
    return;
  }
  globalThis.completionHost = {
    async request(path, command) {
      if (path !== "/state") throw new Error(`Unexpected request: ${path}`);
      if (command?.op === "shortcut") {
        writes.push(command);
      } else if (command?.op === "approve-draft") {
        writes.push(command);
        record.revision++;
        criterion.draft = { ...criterion.draft, state: "posted", url: "https://example.com/issues/3#comment-5" };
      } else if (command?.op === "use-linked-goal") {
        writes.push(command);
        record.revision++;
        record.sources[0].origin = "user";
      } else if (command) {
        writes.push(command);
        record.revision++;
        criterion.state = command.result;
        criterion.verdict = { actor: "user", evidence: command.evidence };
      }
      return { record: structuredClone(record), summary: structuredClone(summary),
        capabilities: { linkedGoals: withLinks, ...(withDraft ? { draftApproval: true, shortcuts: [{ id: "status", label: "Status" }] } : {}) } };
    },
  };
}

test("Completion panel in an iframe sandboxed with allow-scripts only", async t => {
  const executablePath = await chromeExecutable();
  if (!executablePath) return t.skip("Chromium is unavailable; set CHROME_BIN to run the browser test");
  const browser = await chromium.launch({ executablePath });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(3000);
  // The other browser smoke test can cold-start Chromium on the same CI runner.
  page.setDefaultNavigationTimeout(15000);
  const source = new URL("../.github/extensions/completion/", import.meta.url);
  const html = await readFile(new URL("panel.html", source), "utf8");
  const panel = html.replace('<script type="module" src="panel.js"></script>', '<script src="panel.js" defer></script>')
    .replace("</head>", () => `<script>(${panelHost})();</script></head>`);
  const { outputFiles: [script] } = await build({ entryPoints: [fileURLToPath(new URL("panel.js", source))],
    platform: "browser", format: "iife", bundle: true, write: false });
  await page.route("http://panel.test/**", async route => {
    const { pathname, search } = new URL(route.request().url());
    if (pathname === "/") return route.fulfill({ contentType: "text/html", body:
      `<iframe sandbox="allow-scripts" src="panel.html${search}" style="width: ${new URLSearchParams(search).has("narrow") ? 320 : 700}px; height: 500px"></iframe>` });
    if (pathname === "/panel.html") return route.fulfill({ contentType: "text/html", body: panel });
    if (pathname === "/panel.js") return route.fulfill({ contentType: "text/javascript", body: script.text });
    if (["/panel.css", "/source-chips.css"].includes(pathname)) {
      return route.fulfill({ path: fileURLToPath(new URL(pathname.slice(1), source)) });
    }
    return route.abort();
  });

  for (const activation of ["Save button", "Control+Enter", "Meta+Enter", "Enter in a single-line input"]) {
    await t.test(`Mark met saves via ${activation}`, async () => {
      await page.goto("http://panel.test/");
      const frame = page.frameLocator("iframe");
      const mark = frame.getByRole("button", { name: "Mark met" });
      const dialog = frame.getByRole("dialog");
      const reason = dialog.getByLabel("Reason or evidence");
      const save = dialog.getByRole("button", { name: "Save" });
      await mark.press("Enter");
      if (activation === "Save button") {
        await save.click();
        assert.equal(await dialog.isVisible(), true);
        assert.equal(await reason.evaluate(el => el.validity.valueMissing), true);
        await dialog.getByRole("button", { name: "Cancel" }).click();
        await dialog.waitFor({ state: "hidden" });
        await mark.press("Enter");
        await reason.press("Escape");
        await dialog.waitFor({ state: "hidden" });
        await mark.press("Enter");
        await reason.press("Enter");
        assert.equal(await reason.inputValue(), "\n");
      }
      await reason.fill("Verified in the browser");
      if (activation === "Save button") {
        await save.click();
      } else if (activation === "Enter in a single-line input") {
        await reason.evaluate(el => el.after(el.ownerDocument.createElement("input")));
        await dialog.locator("input").press("Enter");
      } else {
        await reason.press(activation);
      }
      assert.deepEqual(await frame.locator("body").evaluate(() => writes), [
        { op: "verdict", id: "check", result: "met", criterionRevision: 2,
          evidence: "Verified in the browser", reason: "Verified in the browser", expectedRevision: 3 },
      ]);
      await dialog.waitFor({ state: "hidden" });
      await frame.getByRole("button", { name: "Met", exact: true }).waitFor();
    });
  }
  await t.test("Manual approval records a user verdict without opening the evidence form", async () => {
    await page.goto("http://panel.test/?manual&pending&narrow");
    const frame = page.frameLocator("iframe");
    const approve = frame.getByRole("button", { name: "Approve", exact: true });
    await approve.waitFor();
    assert.equal(await approve.evaluate(button => {
      const actions = button.closest(".criterion-actions");
      const header = actions.parentElement;
      return getComputedStyle(actions).opacity === "1" && getComputedStyle(actions).pointerEvents === "auto" &&
        actions.getBoundingClientRect().top >= header.querySelector(".criterion-toggle").getBoundingClientRect().bottom;
    }), true);
    await approve.press("Enter");
    await frame.getByRole("button", { name: "Met", exact: true }).waitFor();
    assert.equal(await frame.getByRole("dialog").isVisible(), false);
    assert.deepEqual(await frame.locator("body").evaluate(() => writes), [
      { op: "verdict", id: "check", result: "met", criterionRevision: 2, expectedRevision: 3,
        evidence: "Approved in the Completion panel.", reason: "Approved in the Completion panel." },
    ]);
  });
  await t.test("The no-record mark shows who set it and can be cleared or set", async () => {
    await page.goto("http://panel.test/?norecord");
    const frame = page.frameLocator("iframe");
    await frame.getByText("“Design question only” · set by agent").waitFor();
    await frame.getByRole("button", { name: "Track this session" }).click();
    await frame.getByRole("button", { name: "No record needed" }).click();
    await frame.getByText("set by you").waitFor();
    assert.deepEqual(await frame.locator("body").evaluate(() => writes.map(({ op, clear }) => ({ op, clear }))),
      [{ op: "no-record", clear: true }, { op: "no-record", clear: undefined }]);
    await page.goto("http://panel.test/?norecord&off");
    await frame.getByText("No completion record yet", { exact: false }).count();
    assert.equal(await frame.getByRole("button", { name: "Track this session" }).count(), 0);
  });
  await t.test("Recorded outcomes render without a Reopen button", async () => {
    for (const outcome of ["completed", "abandoned", "not-ours"]) {
      await page.goto(`http://panel.test/?outcome=${outcome}`);
      const frame = page.frameLocator("iframe");
      await frame.getByText("An outcome was recorded").waitFor();
      assert.equal(await frame.getByRole("button", { name: "Reopen", exact: true }).count(), 0);
    }
  });
  await t.test("A provisional link can be selected as the goal", async () => {
    await page.goto("http://panel.test/?links");
    const frame = page.frameLocator("iframe");
    const provisional = frame.getByText("from first eligible link · awaiting confirmation");
    await provisional.waitFor();
    const links = frame.getByRole("group", { name: "Session links" });
    await links.getByRole("button", { name: "Use as goal" }).click();
    await links.getByText("Selected goal").waitFor();
    assert.equal(await provisional.count(), 0);
    assert.deepEqual(await frame.locator("body").evaluate(() => writes.map(({ op, url, expectedRevision }) =>
      ({ op, url, expectedRevision }))), [{ op: "use-linked-goal", url: "https://example.com/runbook", expectedRevision: 3 }]);
  });
  await t.test("Session shortcuts and draft approvals send without opening the edit dialog", async () => {
    await page.goto("http://panel.test/?draft");
    const frame = page.frameLocator("iframe");
    const actions = frame.getByRole("group", { name: "Quick Actions" });
    assert.equal(await actions.evaluate(el => el.previousElementSibling?.id), "sources");
    assert.equal(await actions.evaluate(el => el.nextElementSibling?.querySelector("h2")?.textContent), "Needs action by me");
    await actions.getByRole("button", { name: "Status" }).click();
    const approve = frame.getByRole("button", { name: "Approve and send" });
    assert.equal(await approve.isVisible(), false);
    await frame.getByRole("button", { name: "Verify the change" }).click();
    const preview = frame.locator(".draft-preview");
    assert.equal(await preview.locator("pre").textContent(), "Full draft\n\nFooter");
    assert.equal(await preview.getByRole("link").getAttribute("href"), "https://example.com/issues/3");
    await approve.click();
    await preview.getByRole("link", { name: "Open posted message" }).waitFor();
    assert.equal(await frame.getByRole("dialog").isVisible(), false);
    assert.deepEqual(await frame.locator("body").evaluate(() => writes), [
      { op: "shortcut", id: "status" }, { op: "approve-draft", id: "check", criterionRevision: 2 },
    ]);
  });
  await t.test("Record labels show in the overview and sources in their own group with a details menu", async () => {
    await page.goto("http://panel.test/");
    const frame = page.frameLocator("iframe");
    const overview = frame.locator("#overview");
    const group = frame.locator("#sources");
    assert.equal(await group.evaluate(el => el.previousElementSibling?.id), "overview");
    assert.equal(await overview.locator(".source-chips").count(), 0);
    const source = group.getByRole("link", { name: "Link example.com" });
    await source.waitFor();
    assert.equal(await source.getAttribute("href"), "https://example.com/runbook");
    assert.equal(await overview.getByText("Platform").isVisible(), true);
    assert.equal(await source.getAttribute("class"), "chip source-chip source-chip-primary");
    assert.match(await source.getAttribute("title"), /Verify the result/);
    assert.equal(await source.evaluate(el => getComputedStyle(el).borderRadius), "999px");
    assert.equal(await frame.getByText("Old runbook").count(), 0);
    const menu = group.locator(".source-menu");
    assert.equal(await menu.isVisible(), false);
    await group.getByRole("button", { name: "More about example.com" }).click();
    assert.equal(await menu.getByText("Verify the result").isVisible(), true);
    assert.equal(await menu.getByText("doc:runbook · initiating").isVisible(), true);
    await frame.locator("h1").click();
    assert.equal(await menu.isVisible(), false);
    await group.getByRole("button", { name: "More about example.com" }).click();
    await menu.getByRole("button", { name: "Remove…" }).click();
    assert.equal(await frame.locator("#edit-title").textContent(), "Remove goal source");
    assert.equal(await frame.getByText("Set scope").count(), 0);
  });
  await t.test("Pending criteria show their prerequisites in their own section", async () => {
    await page.goto("http://panel.test/?pending&mixed");
    const frame = page.frameLocator("iframe");
    const pending = frame.locator("details.criterion-section");
    await pending.waitFor();
    assert.equal(await pending.locator("summary").textContent(), "Pending · 1");
    assert.equal(await pending.getAttribute("open"), "");
    assert.equal(await pending.locator(".after-chip").textContent(), "after: Verify the change · You");
    assert.equal(await frame.locator(".unblocks").textContent(), "unblocks 1");
    assert.equal(await frame.locator(".ready-count").textContent(), "Agent: 1 ready · 1 pending");
    const sections = await frame.locator(".criterion-section").evaluateAll(els => els.map(el =>
      el.querySelector(":scope > h2, :scope > summary").textContent));
    assert.deepEqual(sections, ["Needs action by me", "Agent work", "Pending · 1"]);
    const groups = frame.locator(".criterion-section");
    assert.equal(await groups.nth(0).getByRole("heading", { name: "Review" }).isVisible(), true);
    assert.equal(await groups.nth(1).getByRole("heading", { name: "Review" }).isVisible(), true);
    assert.deepEqual(await groups.evaluateAll(els => els.map(el => [...el.querySelectorAll(".criterion-title")].map(row => row.textContent))),
      [["Verify the change"], ["Prepare the change"], ["Apply the change"]]);
  });
});
