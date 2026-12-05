# Bundled completion skill

**Status:** Implemented. Phases 1 and 2 in [architecture.md](../architecture.md) are implemented;
this design adds a skill that ships with every adapter.

## Problem

The adapters store a record correctly but cannot judge whether its criteria are useful. With only
the built-in tool guidance, a session can:

- put several independently verifiable findings into one criterion, so one unknown hides the
  findings that are already established;
- record a criterion as waiting on someone when no request has been sent;
- fail to link the goal source because the accepted source kinds and check values are not visible
  until a write is rejected.

## Design

Each release ships three things built from one source tree and one version:

| Part | Owns | Source |
| --- | --- | --- |
| Completion skill | How to derive criteria, link sources, attach evidence, record verdicts, and distinguish missing evidence from a handoff | `skills/completion-criteria/SKILL.md` |
| Record contract | The fields, enumerations and transitions the skill relies on | `api.mjs` tool specifications and [architecture.md](../architecture.md) |
| Harness adapters | Persistence, validation, the panel, and per-turn context | `.github/extensions/completion/`, `opencode/`, `openchamber/` |

Each harness installs the adapter and the skill from one artifact; see [Packaging](#packaging).

The skill is generic. It names no organization, provider, or harness tool. Domain skills add
their own checks, such as what evidence proves a deployment landed, by stating them as criteria;
they do not define another record format.

### Skill content

The skill states these rules, with one neutral worked example:

1. Create one criterion per independently verifiable finding or deliverable. Group related
   criteria instead of merging them.
2. Link the goal source before the first criterion. Use the kind the request came from:
   `conversation`, `work-item`, or `document`.
3. Use `judgment` when evidence in the session can decide the criterion and `manual` only when the
   user must decide.
4. Record a verdict as soon as evidence establishes it, citing the evidence. An unverified result
   stays open with the missing evidence named; it is not a negative verdict.
5. Set `next` to `external` or `user` only after the request has been sent or the question asked.
   Missing evidence that the session can still pursue keeps the agent as the next actor.
6. Record an outcome only when the criteria support it.

### Adapter changes

- **Tool specifications** list the enumerated values for `kind`, `check`, and `next.kind`, so a
  first write succeeds without trial and error.
- **Errors** for an invalid enumeration name the accepted values.
- **Per-turn context** names the bundled skill: "Follow the `completion-criteria` skill when you
  create or update criteria." A consumer's guidance reference is shown in addition, not instead.
- **Version check:** each adapter reads `version.json` beside the skill. If the skill is missing or
  its version differs from the adapter's, `completion_read` returns a setup warning and the
  adapter keeps working with its built-in guidance.
- **Optional warnings** (non-blocking) in `completion_read`: a record with criteria but no source.
  A criterion waiting on someone already requires an `unblock` condition when it is written.

### Packaging

`npm run package` copies `skills/completion-criteria/` byte-for-byte into each artifact and writes
the same `version.json`. Each harness gets one artifact that installs the extension and the skill
together:

```text
dist/
├── openchamber-extension/          # OpenChamber: extension, OpenCode plugin, skill
│   ├── package.json                # openchamber.contributes.skills = "skills"
│   ├── plugin/  panel/  service/
│   └── skills/completion-criteria/
└── copilot-plugin/                 # Copilot: extension and skill
    ├── plugin.json                 # "extensions": "extensions/", "skills": "skills/"
    ├── extensions/session-completion-state/
    └── skills/completion-criteria/
```

OpenChamber and Copilot are the primary targets; each installs extension and skill together from
one artifact. OpenChamber does so through `contributes.skills`: after the one install approval, it
lists the extension's `plugin/` and `skills/` folders in the OpenCode configuration it manages, and
disabling or removing the extension withdraws both without restarting OpenCode.

Standalone OpenCode, without OpenChamber, uses the same archive with no installer: add the absolute
paths of its `plugin` folder to `plugins` and of its `skills` folder to `skills` in
`opencode.json(c)`. Copilot installs
both from the plugin: a plugin whose `plugin.json` declares `"extensions": "extensions/"` and
`"skills": "skills/"` loads its extension and registers its skill in one install, in Copilot CLI
and Desktop. The separate extension archive is no longer published.

The repository is also a plugin marketplace (`.github/plugin/marketplace.json`), so Copilot
installs it as `session-completion-state@session-completion-state` after
`copilot plugin marketplace add cschneider/session-completion-state`. Direct installs from a path
or repository still work, but Copilot reports them as deprecated. The marketplace entry points at
`copilot-plugin/`, the committed build of the current release, not at the source tree. Release
commits refresh it with `npm run package`, and CI fails if it differs from the build.

**Migrating from the standalone extension.** Copilot identifies an extension by its folder name,
and an extension in the user extensions directory silently hides a plugin extension with the same
name. The plugin's extension folder is therefore `session-completion-state`, not `completion`, so
both load side by side, and both would register `completion_read` and `completion_update`. The plugin's extension therefore checks at startup for
`~/.copilot/extensions/completion` (or `$COPILOT_HOME/extensions/completion`). If it finds a
standalone copy of this project, identified by its `version.json`, it registers no tools or
canvas and logs a session warning naming the directory to remove; the standalone copy keeps
serving the tools until then. The release notes give the removal command. The store is shared, so no records move.

`SHA256SUMS` covers every archive. A test asserts that every packaged copy of the skill is
identical to `skills/completion-criteria/`.

### Verification

`test/fixtures/parity/` holds a neutral, multi-finding request and the expected criteria shape:
which findings must be separate criteria, which have verdicts, and which remain open with a named
missing piece of evidence. A release candidate is smoke-tested in Copilot and OpenChamber with that
fixture; both records must have the same criteria, checks, verdict states and next actors. The
Copilot smoke test installs the plugin through the marketplace in a clean profile and confirms
that the tools, the canvas and the skill are available after one install, and that a standalone
copy suppresses the plugin's tools and logs the warning.

## Out of scope

- Organization-specific checks; they belong in the consumers' own skills.
- Deciding domain questions in the adapter, such as whether a job status proves the work ran.
- Waking idle sessions (Phase 3).
