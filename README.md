# Session Completion State

**Keep an AI session's goal explicit: what was asked, what must be true to be done, who acts
next, and how the work ended.**

Long-running work waits on reviewers, colleagues and other systems. Somewhere along the way it
becomes unclear what "done" means, who is on the hook, and whether anything is still open. The
completion state keeps that explicit for each session, so the user and the agent see the same answer,
and dashboards can show many sessions at a glance without reading their conversations.

Each session has one completion record:

- **Goal sources:** where the work was asked for, starting with the thread or issue it came from,
  plus sources those refer to.
- **Completion criteria:** what must be true for the work to be done, which goal source asked for
  it, how each is checked, and who acts next.
- **Status:** where the work stands, in a sentence or two.
- **Outcome:** how the work ended, with a reason.

Session Completion State complements the
[session source watcher](https://github.com/cschneider/session-source-watcher). The watcher
tells a session what happened outside. The session decides whether the update affects a
criterion and records the relevant evidence. Neither project calls or requires the other.

**Status:** Phases 1 and 2 are implemented for GitHub Copilot and OpenCode/OpenChamber. Waking an
idle session when a deadline passes (Phase 3) is not. See the [vision and goals](docs/vision.md) and
the [architecture](docs/architecture.md).

## Install

Download the archives and `SHA256SUMS` from a
[release](https://github.com/cschneider/session-completion-state/releases) and compare
`shasum -a 256 <archive>` with the matching line. Both harnesses share one local store, so a
consumer sees every session on the machine.

- **GitHub Copilot (CLI and Desktop):** extract `session-completion-state-copilot.zip` into your
  user extensions directory, `~/.copilot/extensions` by default, so that
  `~/.copilot/extensions/completion/extension.mjs` exists. Start a new session, or reload
  extensions. Ask Copilot to track a request with the Completion tools, then open the
  **Completion** canvas.
- **OpenChamber:** add `openchamber-extension.zip` in **Settings → Extensions** and approve its
  OpenCode plugin and panel service. The plugin gives OpenCode sessions the same tools; the
  **Completion** panel shows the current chat's record. Use OpenChamber 2.8.2 or later and OpenCode
  2.4.4 or later.
- **Standalone OpenCode:** extract the OpenChamber archive and add the absolute path of its
  `plugin` directory to `plugins` in `opencode.json(c)`.

No watcher, provider credentials, or Node package installation is required. The panel provides
user corrections, evidence, waivers, source scope, labels, deadlines, and change history.

Automatic continuation is experimental, Copilot-only, and off until enabled in the panel. It
relies on the host's stop hook, never grants permissions, and requests at most four continuations
per chain. OpenCode has no equivalent hook, so its panel does not offer it.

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
node ~/.copilot/extensions/completion/cli.mjs list --label board/queue=support
node ~/.copilot/extensions/completion/cli.mjs lookup --url https://example.test/issue/1
node ~/.copilot/extensions/completion/cli.mjs seed <session> --consumer board \
  --source-url https://example.test/issue/1 --source-kind work-item --source-ask "Fix the issue" \
  --label queue=support --writable owner --guidance skill:board-item
node ~/.copilot/extensions/completion/cli.mjs changes --follow
```

`view` and `export` print one record's view or a read-only snapshot with its history. The same
functions are available in process from `store.mjs` through `openStore(databasePath())`.

## Develop

With Node.js 22.13 or later:

```sh
npm ci
npm test          # tests, with a 90% branch-coverage gate on core.mjs and stop.mjs
npm run package   # dist/: Copilot extension, OpenChamber extension, zips and SHA256SUMS
```

Opening this checkout as a trusted Copilot Desktop project loads the extension from
`.github/extensions/completion` directly.

For a Desktop smoke test, create a synthetic criterion, open the panel, reload the extension in
the same session, and confirm the record remains. For continuation, enable it in a throwaway
session and let the agent naturally stop with an actionable synthetic criterion; then repeat
with only a criterion waiting for the user. The first should continue and the second should
pause. For OpenChamber, install the built `dist/openchamber-extension` folder, record a criterion
from a chat, and confirm the Completion panel follows the chat you select.

## Release

1. Bump `version` in `package.json` in a pull request and merge it.
2. On `main`, run `npm ci && npm test && npm run package`.
3. Tag `v<version>`, push the tag, and create the GitHub release with `dist/*.zip` and
   `dist/SHA256SUMS`.

## License

[Apache License 2.0](LICENSE)
