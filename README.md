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

**Status:** Phase 1 implementation. See the [vision and goals](docs/vision.md) and the
[architecture](docs/architecture.md).

## Run locally

Open this checkout as a trusted Copilot Desktop project with extensions enabled. In a
session, ask Copilot to track a request with the Completion tools, then open the
**Completion** canvas. Data stays in a local SQLite database under
`$COPILOT_HOME/extensions/completion/artifacts/` (`~/.copilot` by default).
No watcher, provider credentials, or Node package installation is required.

The panel provides user corrections, evidence, waivers, source scope, and change history.
Automatic continuation is experimental and off until enabled in the panel. It relies on
the host's stop hook, never grants permissions, and requests at most four continuations
per chain. The loopback panel is intended for use on the same trusted machine; it is not
a security boundary against other processes running as your OS user.

Local consumers can use the store's `list()` and `changes(cursor)` read interface.
`changes` returns committed revisions across extension processes; advance the cursor
to the last returned entry. The panel receives live commit notifications from its
own extension process.

## Validate

With Node.js 24:

```sh
node --test --experimental-test-coverage \
  --test-coverage-include='.github/extensions/completion/core.mjs' \
  --test-coverage-include='.github/extensions/completion/stop.mjs' \
  --test-coverage-branches=90
```

For a Desktop smoke test, create a synthetic criterion, open the panel, reload the
extension in the same session, and confirm the record remains. For continuation, enable
it in a throwaway session and let the agent naturally stop with an actionable synthetic
criterion; then repeat with only a criterion waiting for the user. The first should
continue and the second should pause. The hook test does not require the watcher.

## License

[Apache License 2.0](LICENSE)
