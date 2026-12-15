import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { sessionApi } from "../.github/extensions/completion/api.mjs";
import { initial, tracked, transition } from "../.github/extensions/completion/core.mjs";
import { extraSkill, loadReminderSettings, reminderContext, reminderPolicy, setupLine, skillFolders }
  from "../.github/extensions/completion/reminders.mjs";
import { openStore } from "../.github/extensions/completion/store.mjs";
import plugin, { remindSession } from "../opencode/plugin.mjs";
import { createService } from "../openchamber/service.mjs";

const now = "2026-01-01T00:00:00Z";
const apply = (r, input, actor = "agent") => transition(r, { reason: "Synthetic evidence", ...input }, actor, now);
const on = { enabled: true, mode: "safety-net", skill: "completion-criteria", source: "user settings", warning: null };

test("reminder settings are off unless a valid per-user file enables them", async () => {
  const dir = await mkdtemp(join(tmpdir(), "completion-settings-"));
  try {
    assert.equal(loadReminderSettings(dir).enabled, false);
    await writeFile(join(dir, "settings.json"), "{");
    assert.match(loadReminderSettings(dir).warning, /not valid JSON/);
    await writeFile(join(dir, "settings.json"), JSON.stringify({ reminders: { enabled: true, mode: "sometimes" } }));
    assert.match(loadReminderSettings(dir).warning, /invalid reminders/);
    await writeFile(join(dir, "settings.json"), JSON.stringify({ other: 1 }));
    assert.equal(loadReminderSettings(dir).enabled, false);
    await writeFile(join(dir, "settings.json"), JSON.stringify({ reminders: { enabled: true, mode: "always", skill: "org-rules" } }));
    const settings = loadReminderSettings(dir);
    assert.deepEqual(settings, { enabled: true, mode: "always", skill: "org-rules", source: "user settings", warning: null });

    const folders = skillFolders({ directory: dir, home: dir });
    assert.deepEqual(extraSkill(settings, folders).skill, null);
    assert.match(extraSkill(settings, folders).warning, /org-rules was not found/);
    await mkdir(join(dir, ".opencode", "skills", "org-rules"), { recursive: true });
    await writeFile(join(dir, ".opencode", "skills", "org-rules", "SKILL.md"), "# Org rules");
    assert.equal(extraSkill(settings, folders).skill, "org-rules");
    assert.equal(setupLine(settings, "org-rules"), "Reminders: on (always) · skills: completion-criteria + org-rules (user settings)");
    assert.equal(setupLine({ enabled: false }), "Reminders: off");
    assert.equal(extraSkill(on, folders).skill, null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the reminder policy follows up only on unchecked turns and never chains", () => {
  const record = apply(initial(), { op: "criterion", id: "a", statement: "Do it", local: true, check: "judgment" });
  const flag = { actor: "agent", reason: "Question only" };
  assert.equal(reminderPolicy({ settings: { ...on, enabled: false }, record: null }).kind, "allow");
  assert.equal(reminderPolicy({ settings: on, record: null, touched: false }).kind, "remind");
  assert.match(reminderPolicy({ settings: on, record: null, touched: false }).reason, /op no-record/);
  assert.equal(reminderPolicy({ settings: on, record: null, flag, touched: false }).kind, "allow");
  assert.equal(reminderPolicy({ settings: on, record, touched: true }).kind, "allow");
  assert.match(reminderPolicy({ settings: on, record, touched: false }).reason, /revise it/);
  assert.equal(reminderPolicy({ settings: { ...on, mode: "always" }, record, touched: true }).kind, "remind");
  assert.equal(reminderPolicy({ settings: on, record, touched: false, reminded: true }).kind, "allow");
  const done = apply(apply(record, { op: "verdict", id: "a", result: "met", criterionRevision: 1, evidence: "ok" }),
    { op: "outcome", kind: "completed" });
  assert.equal(reminderPolicy({ settings: on, record: done, touched: false }).kind, "allow");

  assert.match(reminderContext(record, null, null), /r1: 0 of 1 criteria settled/);
  assert.match(reminderContext(done, null, "org"), /outcome completed[\s\S]*reopens[\s\S]*`org` skill/);
  assert.match(reminderContext(null, flag, null), /marked not needed by the agent \("Question only"\)/);
  assert.match(reminderContext(null, null, null), /op no-record/);
});

test("the no-record mark is shared, visible and cleared by creating a record", () => {
  const store = openStore(":memory:");
  try {
    const api = sessionApi(store, { reminders: () => "Reminders: on" });
    let state = api.update("s", { op: "no-record", reason: "Design question only" }, "agent");
    assert.deepEqual({ ...state.noRecord, at: undefined }, { actor: "agent", reason: "Design question only", at: undefined });
    assert.equal(state.reminders, "Reminders: on");
    state = api.update("s", { op: "no-record", reason: "Known quick check" }, "user");
    assert.equal(state.noRecord.actor, "user");
    assert.throws(() => api.update("s", { op: "no-record", reason: " " }, "agent"), /reason/);
    state = api.update("s", { op: "no-record", clear: true, reason: "Turned into work" }, "agent");
    assert.equal(state.noRecord, null);
    api.update("s", { op: "no-record", reason: "Again" }, "agent");
    // Mirrored links alone do not count as a record.
    store.mirrorLinks("s", [{ url: "https://example.test/issue/1", kind: "issue" }], now);
    assert.equal(tracked(store.read("s")), false);
    assert.equal(store.noRecord("s").reason, "Again");
    api.update("s", { op: "status", status: "Working", expectedRevision: store.read("s").revision, reason: "Start" }, "agent");
    assert.equal(store.noRecord("s"), null);
    assert.throws(() => api.update("s", { op: "no-record", reason: "Late" }, "agent"), /already has a completion record/);
    api.update("t", { op: "no-record", reason: "Gone" }, "agent");
    store.deleteRecord("t");
    assert.equal(store.noRecord("t"), null);
    assert.equal(sessionApi(store).read("t").noRecord, undefined);
  } finally {
    store.close();
  }
});

test("OpenCode sends one labelled reminder after an unchecked turn", async () => {
  const store = openStore(":memory:");
  try {
    const sent = [];
    const idle = { id: "msg_idle", type: "idle", outcome: "succeeded" };
    let messages = [{ type: "user" }, idle];
    const session = { id: "ses_one", time: {}, outcome: "succeeded" };
    const host = { session: { context: async () => messages, get: async () => session, synthetic: async m => sent.push(m) } };
    const state = { store, reminders: on };
    const go = (touched = false) => remindSession(state, host, session.id, touched, new AbortController().signal);
    await go(true);
    assert.equal(sent.length, 0);
    await go();
    await go();
    assert.equal(sent.length, 2);
    assert.equal(sent[0].id, sent[1].id, "the same idle message admits one reminder");
    assert.equal(sent[0].description, "Completion check");
    assert.deepEqual(sent[0].metadata, { completionReminder: true });
    messages = [{ type: "synthetic", metadata: { completionReminder: true } }, idle];
    await go();
    messages = [{ type: "synthetic", metadata: { completionContinuation: ["x"] } }, idle];
    await go();
    messages = [{ type: "user" }, idle];
    session.parentID = "ses_parent";
    await go();
    delete session.parentID;
    store.setNoRecord(session.id, "user", "Quick check");
    await go();
    assert.equal(sent.length, 2);
    messages = [{ type: "user" }, { ...idle, outcome: "interrupted" }];
    store.setNoRecord(session.id, "user", null);
    await go();
    assert.equal(sent.length, 2);
  } finally {
    store.close();
  }
});

test("the OpenCode plugin adds reminder context and reports the setup when enabled", async () => {
  const dir = await mkdtemp(join(tmpdir(), "completion-plugin-reminders-"));
  process.env.COMPLETION_STATE_DIR = dir;
  await writeFile(join(dir, "settings.json"), JSON.stringify({ reminders: { enabled: true } }));
  const hooks = [];
  const tools = new Map();
  const host = {
    session: { hook: async (name, callback) => hooks.push([name, callback]) },
    tool: { transform: async transform => transform({ add: tool => tools.set(tool.name, tool) }) },
    event: { subscribe: async function* () {} },
  };
  let dispose;
  try {
    dispose = await plugin.setup(host);
    const system = [];
    hooks[0][1]({ system, sessionID: "ses_new" });
    assert.match(system[0].text, /decide whether this session needs a completion record/);
    const read = JSON.parse((await tools.get("completion_read").execute({}, { sessionID: "ses_new" })).content);
    assert.match(read.reminders, /^Reminders: on \(safety-net\)/);
    assert.equal(read.noRecord, null);
  } finally {
    dispose?.();
    delete process.env.COMPLETION_STATE_DIR;
    await rm(dir, { recursive: true, force: true });
  }
});

test("the OpenChamber panel gets the no-record controls only when reminders are on", async t => {
  const store = openStore(":memory:");
  const session = "ses_flag";
  const servers = [false, true].map(enabled => createService({ token: "secret", upstream: "http://localhost", store,
    fetch: async () => Response.json({ data: { id: session } }), reminders: { ...on, enabled } }));
  await Promise.all(servers.map(server => new Promise(resolve => server.listen(0, "127.0.0.1", resolve))));
  t.after(() => { servers.forEach(server => server.close()); store.close(); });
  const call = (server, body) => fetch(`http://127.0.0.1:${server.address().port}/completion/${session}`, {
    headers: { authorization: "Bearer secret" }, ...(body ? { method: "POST", body: JSON.stringify(body) } : {}) }).then(r => r.json());
  const off = await call(servers[0]);
  assert.equal(off.capabilities.reminders, false);
  assert.equal(off.noRecord, undefined);
  const set = await call(servers[1], { op: "no-record", reason: "Marked in the panel" });
  assert.equal(set.capabilities.reminders, true);
  assert.equal(set.noRecord.actor, "user");
  assert.equal((await call(servers[1], { op: "no-record", clear: true, reason: "Track" })).noRecord, null);
});
