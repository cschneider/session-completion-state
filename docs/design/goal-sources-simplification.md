# Goal sources: no per-source scope, chips only in the panel

**Status:** Proposed.

## Problem

Goal sources carry a per-source **scope**: anchors to include and exclude plus a scope note. It
restates what the criteria already express. A source's in-session obligations are the criteria
that reference it; recheck already starts only from referenced anchors; and an ask the session
does not take on is recorded by not deriving a criterion from it or by retiring one with a
reason. Most sources are a work item or a thread with one ask, where scope is never set.

The panel shows sources twice: as chips under the headline and again in a collapsible
**Goal sources** section listing each source's link, ask, scope note and identity, with
**Set scope** and **Remove** actions. When there are no sources, the section still renders,
open and empty.

## Design

### Record

- Remove `scope` and `scopeNote` from the goal source, and the `scope` op from
  `completion_update`.
- The source's `ask` states what this session takes on from the source, including exclusions
  where they matter, for example "Fix the blocked queue (alert and runbook are separate work)".
- What belongs to the session is defined by its criteria and their references. An ask in a
  source that is not this session's work gets no criterion; if a criterion for it already exists,
  it is retired with a reason, which records the decision in history.
- Recheck is unchanged: a source change leads to a recheck only of criteria whose anchors are
  affected.
- For a large document whose relevant part spans many anchors, the session goal names that part.

Existing records keep reading: stored scope data is ignored and dropped on the next write to the
source. History entries that recorded scope changes stay as they are.

### Panel

Sources get their own group, built like **Quick Actions**: a `section` with `role="group"`, an
`h2` heading **Sources** and one row of chips. It sits between the overview and **Quick Actions**
and replaces both the chip row inside the overview and the collapsible **Goal sources** section.

```
Session goal
Fix the blocked queue and verify recovery
Needs agent

SOURCES
[JIRA SKYOPS-1234 ⋯]  [PR org/repo#412 ✓ ⋯]  [SLACK #thread ⋯]

QUICK ACTIONS
[…]  […]
```

Like **Quick Actions**, the group is hidden when there is nothing to show.

- **Chip:** type tag, name, ✓ when the source's end-state criterion is met. The initiating source
  comes first and is outlined. Extra sources collapse behind **+N**, as today.
- **Hover or focus:** a read-only popover with the link, the ask and the identity.
- **⋯ menu:** the same popover with a **Remove…** action, which asks for a reason as today.
  Changing a source needs this explicit step, so hovering cannot change it.

The session goal heading stays the only place the objective is shown. Its fallback order (explicit
goal, initiating source's ask, sole source's ask, sole criterion) is unchanged; the initiating
chip shows where it came from.

### Tools and skill

- The `completion_update` specification drops `scope`; a write with it is rejected with an error
  that explains how to express the ask and exclusions instead.
- The `completion-criteria` skill replaces its scope guidance with: write the ask as what this
  session takes on, and record an ask that is not ours by retiring its criterion with a reason.

### Documentation

[architecture.md](../architecture.md) drops the **Scope** subsection and the scope fields from the
data model, and states the rules above under **Goal sources**.

## Testing

- Core: scope writes are rejected; records with stored scope load and drop it on write.
- Panel: the Sources group, chip popover content, the ⋯ menu's **Remove…**, the group hidden without sources,
  in both harnesses with the parity fixture.
