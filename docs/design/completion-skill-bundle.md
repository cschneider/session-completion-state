# Bundled completion skill

**Status:** Proposed. Phases 1 and 2 in [architecture.md](../architecture.md) are implemented;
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
- **Optional warnings** (non-blocking) in `completion_read`: a record with criteria but no source;
  a criterion waiting on someone without an `unblock` condition.

### Packaging

`npm run package` copies `skills/completion-criteria/` byte-for-byte into each artifact and writes
the same `version.json`:

```text
dist/
├── openchamber-extension/          # one ZIP: extension, OpenCode plugin, skill
│   ├── package.json                # openchamber.contributes.skills = "skills"
│   ├── plugin/  panel/  service/
│   └── skills/completion-criteria/
├── copilot/completion/             # Copilot extension (tools, canvas, hooks)
└── copilot-plugin/                 # Copilot Agent Plugin carrying the skill
    ├── plugin.json
    └── skills/completion-criteria/
```

OpenChamber installs extension and skill together through `contributes.skills`. Copilot loads
extensions and skills through different mechanisms, so the release ships the extension and an
Agent Plugin with the skill as two artifacts of one release; installers must install both from the
same release. If Copilot can load an extension from inside a plugin, the two artifacts merge into
`copilot-plugin/com.github.copilot/extensions/completion/`; verify this in Copilot CLI and
Desktop before relying on it.

`SHA256SUMS` covers every archive. A test asserts that every packaged copy of the skill is
identical to `skills/completion-criteria/`.

### Verification

`test/fixtures/parity/` holds a neutral, multi-finding request and the expected criteria shape:
which findings must be separate criteria, which have verdicts, and which remain open with a named
missing piece of evidence. A release candidate is smoke-tested in Copilot and OpenChamber with that
fixture; both records must have the same criteria, checks, verdict states and next actors.

## Out of scope

- Organization-specific checks; they belong in the consumers' own skills.
- Deciding domain questions in the adapter, such as whether a job status proves the work ran.
- Waking idle sessions (Phase 3).
