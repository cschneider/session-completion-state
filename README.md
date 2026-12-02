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
tells a session what happened outside; the completion record shows what the session is trying to
achieve and how far it is. Criteria can refer to the session's watches, but each project works
without the other.

**Status:** design only. See the [vision and goals](docs/vision.md) and the
[architecture](docs/architecture.md).

## License

[Apache License 2.0](LICENSE)
