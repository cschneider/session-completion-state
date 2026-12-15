# Session Completion State

**Keep an AI session's goal explicit: what was asked, what must be true to be done, who acts
next, and how the work ended.**

## Quick install

**OpenChamber:** in **Settings → Extensions → Add extension**, paste

```text
https://github.com/cschneider/session-completion-state.git#release
```

and choose **Allow and enable**. New releases are offered as updates on the same page.

**GitHub Copilot:**

```sh
copilot plugin marketplace add cschneider/session-completion-state
copilot plugin install session-completion-state@session-completion-state
```

Details and other options: [Install](#install).

Long-running work waits on reviewers, colleagues and other systems. Somewhere along the way it
becomes unclear what "done" means, who is on the hook, and whether anything is still open. The
completion state keeps that explicit for each session, so the user and the agent see the same answer,
and dashboards can show many sessions at a glance without reading their conversations.

Each session has one completion record:

- **Session goal:** the current objective. To change it, ask the agent to update it with
  `completion_update` (`op: "goal"`, `goal: "<new objective>"`). Goal sources keep their original asks.
- **Goal sources:** where the work was asked for, starting with the thread or issue it came from,
  plus sources those refer to.
- **Completion criteria:** what must be true for the work to be done, which goal source asked for
  it, how each is checked, and who acts next. A criterion that has to wait for other criteria lists
  them in `after`; the panel shows it under **Pending** until they are resolved.
- **Status:** where the work stands, in a sentence or two.
- **Outcome:** how the work ended, with a reason.

New open work automatically reopens the record, even if the user recorded its outcome. This
happens when a criterion is added or when a recheck makes a settled criterion unresolved.
The panel has no manual reopen control; the API and CLI support `reopen`.

Both harnesses give the agent the same baseline guidance without a task skill: replace a generic
intake goal once the scope is verified, reconcile the goal when the agreed scope changes, and use
the status for routine progress. When the work is identifiable, the agent titles an untitled
session, or one that still has a title the host reliably reports as its default, with the host's
own naming facility. It keeps every other title, including names the user chose, and suggests a
title in its reply when it cannot confirm a default or the host offers no naming facility.

The OpenChamber panel's quick actions only send a request to the session; they never change the
record themselves. **Reassess completion** asks the agent to review the record against the agreed
scope and current evidence, correct stale parts, check the title and report genuine blockers,
keeping approvals and completed work and without authorizing outside changes. **Show proposed
changes** asks for the proposal in the form that fits the work (mockup, diff, exact draft or scoped
commands) without applying, approving or publishing it. A criterion's own recheck is unchanged.

Session Completion State complements the
[session source watcher](https://github.com/cschneider/session-source-watcher). The watcher
tells a session what happened outside. The session decides whether the update affects a
criterion and records the relevant evidence. Neither project calls or requires the other.

**Status:** Phases 1 and 2 are implemented for GitHub Copilot and OpenCode/OpenChamber. Waking an
idle session when a deadline passes (Phase 3) is not. See the [vision and goals](docs/vision.md) and
the [architecture](docs/architecture.md).

## Install

Each harness installs the tools, the panel and the `completion-criteria` skill from one artifact
of one release. Both harnesses share one local store, so a consumer sees every session on the
machine.

- **GitHub Copilot (CLI and Desktop):** register this repository as a plugin marketplace and
  install the plugin:

  ```sh
  copilot plugin marketplace add cschneider/session-completion-state
  copilot plugin install session-completion-state@session-completion-state
  ```

  Existing installs can run `copilot plugin update session-completion-state@session-completion-state`
  to pick up a stable release. For previews, install `session-completion-state-next@session-completion-state`
  instead. Keep only one channel enabled. Start a new session after installing or updating.
  Ask Copilot to track a request with the Completion tools, then open the
  **Completion** canvas. If you installed an earlier release into
  `~/.copilot/extensions/completion`, remove that folder
  (`rm -rf ~/.copilot/extensions/completion`); until then the plugin stays inactive and logs a
  warning, and the old copy keeps serving the tools. Records are kept either way.
- **OpenChamber:** in **Settings → Extensions**, add the Git URL
  `https://github.com/cschneider/session-completion-state.git#release` for stable releases or
  `https://github.com/cschneider/session-completion-state.git#next` for previews. Approve its
  OpenCode plugin, skills and panel service. OpenChamber offers updates from the selected branch
  in Settings → Extensions. To move from a ZIP or `#openchamber` install, remove the old extension
  and add the Git URL; records stay in the shared store. To install
  a pinned release instead, add `openchamber-extension.zip` from a
  [release](https://github.com/cschneider/session-completion-state/releases) after comparing
  `shasum -a 256 openchamber-extension.zip` with its line in `SHA256SUMS`; a ZIP install is not
  updated.
  OpenChamber loads the plugin and the skill into the OpenCode it manages; the **Completion**
  panel shows the current chat's record. With the sessions capability approved, open **Completion
  overview** from **Extension pages** to see a project's OpenCode records. **Needs action by me**
  appears first, followed by **Agent work** and **Waiting on others**. Subsessions, which another
  session started for part of its own work, are left out: their parent tracks that work.
  Use OpenChamber 2.8.2 or later and OpenCode 2.4.4 or later.
- **Standalone OpenCode:** extract the OpenChamber archive and add the absolute paths of its
  `plugin` folder to `plugins` and of its `skills` folder to `skills` in `opencode.json(c)`.

### Completion overview in Copilot Desktop

Run `/completion-overview`, select **Completion overview** in a session's canvas picker, or ask
Copilot to open it. It groups Copilot session records across projects into **Needs action by me**,
**Agent work**, **Waiting on others**, **Resolved**, and **Archived with open work**. A session
that needs you appears once, under **Needs action by me**, even if the agent can also act. An
archived session without a recorded outcome appears under **Archived with open work**.
Where a directory has been reported, filter by **Repository** (the Git
root's name, or the working directory's name outside a repository). A Copilot record acquires
directory metadata the next time its session runs with an SDK that reports it.

### Reading overview cards

Each card is headed by the session's title where the harness reports one (OpenChamber), and by
the record's goal otherwise; a titled card keeps the goal under **Details**. **Headline label**
promotes one label key, such as a customer or team label, to a badge before every title, and
cards without that label say so explicitly. Every card shows its
other labels directly below its source chips.

### Re-evaluate and continue

An idle session with open agent work runs only when it receives a message. **Re-evaluate and
continue (N)** in the **Agent work** section sends one fixed prompt to the N sessions there that
are idle, not archived and top-level, after one confirmation that lists their titles:

> Re-evaluate your completion criteria against current evidence and continue the agent's work.
> This is an automatic nudge from the completion overview, not an answer to any question you asked the user.

Each nudged row shows **Nudged** with the time. A session is offered again only after its record
changes. Approvals for merging, releasing or posting stay with each session and its permissions.
OpenChamber sends the prompt through its session control. Copilot Desktop sends it through its
experimental session management, to live sessions that have it turned on; otherwise the button is
disabled with that explanation.

Select a row's title to open that session in Copilot Desktop. Rows without a Copilot
session link, or whose opener reports a failure, show a selectable session ID and a **Copy
session ID** button.

A deleted Copilot session's row shows **Session missing** in its existing group. Its record
continues to claim its sources by URL and identity until you select **Remove record** and confirm
in the overview. This removes the completion record and its history from the shared store.
Records are never removed automatically in Copilot. If the local session state cannot be checked,
the overview leaves the record available and does not offer removal.

If the `completion-criteria` skill is missing or from another release, `completion_read` returns
a setup warning and the tools keep working.

No watcher, provider credentials, or Node package installation is required. The panel provides
user corrections, evidence, waivers, source removal, labels, deadlines, and change history.

Automatic continuation is experimental and off until enabled for the session in the panel.
Copilot uses its stop hook; OpenCode sends a synthetic follow-up to the same session after a
successful turn. Enabling it while the session is idle sends the first follow-up right away. Both stop when there is no progress or only outside work remains, never grant
permissions, and request at most four continuations per chain.

### Customize the end-of-turn reminder

Reminders keep the completion record current without waiting for the user to ask. They are
experimental, OpenCode/OpenChamber only, and off unless your own settings file enables them:
`settings.json` in the store's directory (see [Store](#store); `COMPLETION_STATE_DIR` applies).

```json
{ "reminders": { "enabled": true, "mode": "safety-net", "skill": "my-org-completion" } }
```

| Field | Default | Purpose |
|---|---|---|
| `reminders.enabled` | `false` | Turn reminders on for your sessions |
| `reminders.mode` | `safety-net` | `safety-net` follows up only after a turn that did not read or update the record; `always` follows up after every successful turn |
| `reminders.skill` | `completion-criteria` | An organization skill used in addition to `completion-criteria`: when a record is needed and what it must contain |

Settings are read when OpenCode and the OpenChamber extension start; restart them after a change.

When enabled:

- Every turn's context asks the agent to check the record against what the turn did before its
  final reply, with a one-line summary of the record. A session without a record is asked to
  create one if the turn is work, or to mark that none is needed.
- A successful turn that left the record unchecked gets one follow-up labelled
  **Completion check**, asking for a one-line reply. A follow-up never triggers another one, and
  automatic continuation takes precedence. Child sessions are skipped.
- A session can be marked **No record needed** with a reason, by the agent
  (`completion_update` op `no-record`, `clear: true` to remove) or by you in the panel. The panel
  shows the reason and who set it; **Track this session** clears it, and creating a record
  clears it too. While marked, the session gets no follow-ups, and each turn's context repeats the
  reason so the agent can start a record when the work grows.
- `completion_read` reports the setup, for example
  `Reminders: on (safety-net) · skills: completion-criteria + my-org-completion (user settings)`.
  A configured skill that is not installed is reported, and only `completion-criteria` applies.

The plugin looks for the configured skill in `.opencode/skills` and `.claude/skills` of the
OpenCode server's working directory, in `~/.config/opencode/skills`, `~/.claude/skills`, and in
installed OpenChamber extensions. A template for an organization skill:

```markdown
---
name: my-org-completion
description: When this organization's sessions need a completion record and what it must contain.
---

# Completion rules

## When a record is needed
- Any session that changes code or configuration, posts outside the session, or tracks a decision.
- Not needed for read-only questions; mark those with op no-record and a reason.

## Required criteria
- ...

## Evidence
- ...
```

The loopback panel and the store are for use on one trusted machine; they are not a security
boundary against other processes running as your OS user.

## Store

Records live in one SQLite database per user:

| Platform | Directory |
| --- | --- |
| macOS | `~/Library/Application Support/session-completion-state` |
| Linux | `$XDG_STATE_HOME/session-completion-state`, or `~/.local/state/session-completion-state` |
| Windows | `%LOCALAPPDATA%\session-completion-state` |

Set `COMPLETION_STATE_DIR` to use another directory. On first use of the default location, records
from the Copilot-only `~/.copilot/extensions/completion/artifacts/completion.sqlite` are copied
over; the old file stays as a backup.

## Consumers

A consumer, such as a dashboard, creates sessions for its work items and reads their records. It
seeds a record with the initiating source, labels in its own namespace, the label keys the session
may update, and an optional guidance reference such as `skill:<name>`. It never writes criteria,
verdicts, status, or outcomes. See [Consumers](docs/architecture.md#consumers).

The `completion` command line offers the consumer interface:

```sh
completion="node <plugin>/extensions/session-completion-state/cli.mjs"   # see `copilot plugin list` for <plugin>
$completion list --label board/queue=support
$completion lookup --url https://example.test/issue/1 --harness copilot
$completion seed <session> --consumer board --harness copilot \
  --source-url https://example.test/issue/1 --source-kind work-item --source-ask "Fix the issue" \
  --label queue=support --writable owner --guidance skill:board-item
$completion changes --follow
```

`view` and `export` print one record's view or a read-only snapshot with its history. The same
functions are available in process from `store.mjs` through `openStore(databasePath())`.

The same source can be owned by one session per harness. Use `lookup --harness <name>` to find
only sessions in that harness, matching by source identity first and falling back to the
normalized URL within the same harness. Omit `--harness` to search across harnesses.
`seed --harness <name>` records the harness immediately with state `idle` until the harness
reports its state. Seeding an existing session preserves its reported state and rejects a
conflicting harness. The store API accepts `harness` in the seed input and lookup options.

In OpenCode, archiving a session keeps its completion record. Deleting a session removes the
record and its history, releases its goal sources from lookup, and emits a `deleted` entry in
`changes` with the record's last revision so consumers can discard cached views.

## Develop

With Node.js 22.13 or later:

```sh
npm ci
npm test          # tests, with a 90% branch-coverage gate on core.mjs and stop.mjs
npm run package   # dist/: Copilot plugin, OpenChamber extension, zips and SHA256SUMS;
                  # also refreshes copilot-plugin/, which the marketplace installs
```

Opening this checkout as a trusted Copilot Desktop project loads the extension from
`.github/extensions/completion` directly. The skill is in `skills/completion-criteria/`;
`test/fixtures/parity/` holds a neutral request and the record shape both harnesses should produce.

For a Desktop smoke test, create a synthetic criterion, open the panel, reload the extension in
the same session, and confirm the record remains. For continuation, enable it in a throwaway
session and let the agent naturally stop with an actionable synthetic criterion; then repeat
with only a criterion waiting for the user. The first should continue and the second should
pause. For OpenChamber, install the built `dist/openchamber-extension` folder, record a criterion
from a chat, and confirm the Completion panel follows the chat you select. Before a release, run
the parity request in both harnesses and compare criteria, checks, verdict states and next actors.

## Release

Development goes to `main`. Release `v<version>` advances `release` and `next` to the same
tagged commit. A candidate `v<version>-rc.N` publishes a version-stamped build to `next` only.

1. Bump the npm version (`npm version <version> --no-git-tag-version`), run `npm run package`,
   and merge the pull request. CI verifies both committed Git packages match the build.
2. Push a stable or candidate tag at that merged commit. The release workflow tests and
   packages both adapters, attests the archives, updates the appropriate branches, and publishes
   the GitHub release with the ZIPs and `SHA256SUMS`.

## License

[Apache License 2.0](LICENSE)
