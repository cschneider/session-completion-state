# Criterion dependencies

**Status:** Proposed.

## Problem

The panel puts every unresolved agent criterion in **Needs action**. Some of them cannot start
until another criterion in the same record is resolved: a fix cannot be verified before the
user approves the change, a rollout cannot be checked before the release is cut. Those rows look
the same as work the agent can do now, so the panel overstates what is actionable, and the reader
has to open each row to find out why nothing happens.

The existing `blocked` state does not cover this. It names a next actor who can unblock the
criterion, which fits a person or system outside the session. A criterion that waits on another
criterion has no such actor of its own: it becomes actionable by itself once its prerequisite is
resolved.

## Design

### Data model

A criterion gets an optional list of prerequisites:

```
CRITERION {
    list after "ids of criteria in the same record that must be resolved first"
}
```

- `after` is set with `op: "criterion"` and changed the same way; an empty list removes it.
- Every id must name a non-retired criterion in the same record. A write that would create a
  cycle is rejected, and the error names the cycle.
- Changing `after` does not change the criterion's revision or verdict: it records order, not
  the requirement.
- When a prerequisite is retired, it is removed from every `after` list in the same write, and
  the history records the removal.

`after` stays separate from `wait`. `wait` records a handoff to the user or an external party
with an unblock condition; `after` records order between criteria of the same record.

### Derived state

A criterion is **pending** while at least one of its prerequisites is unresolved: open, blocked,
or marked for recheck. Met and waived prerequisites are resolved. Pending is computed on read and
never stored, so a criterion becomes actionable in the same revision that resolves its last
prerequisite, without another write.

A pending criterion keeps its own next actor and state. It is excluded when the record's headline
is computed; in its place, the chain is followed to the actors of its unresolved prerequisites.
A record whose only agent work is pending therefore reads **Needs user** or **Waiting on others**,
not **Needs agent**. Each pending criterion also reports the first non-pending prerequisite
actors in its chain, so the panel can say who unblocks it.

Pending does not change verdict rules. A pending criterion can still be met or waived if
evidence settles it; it then simply stops being pending.

### Panel

The unresolved criteria are shown in four sections, ordered by how soon someone can act:

| Section | Contents | Row shows |
|---|---|---|
| Needs action | Non-pending criteria for the user or the agent | Unchanged; a criterion others wait on adds **unblocks N** |
| Waiting on others | Non-pending criteria for external parties | Unchanged; adds **unblocks N** where it applies |
| Pending | Pending criteria, whatever their own actor | An **after: _title_** chip per unresolved prerequisite, with the actor at the end of the chain, for example **after: Approve draft · You** |
| Resolved | Met and waived criteria | Unchanged |

- Every criterion appears in exactly one section. Prerequisites are shown as references, never by
  nesting rows, so a criterion with several prerequisites has one place and rows do not move
  between parents.
- Selecting an **after** chip or an **unblocks N** badge scrolls to and highlights the related
  rows.
- **Pending** is collapsed by default when it holds more than three criteria; its heading shows
  the count.
- The header counters split agent work into ready and pending, for example **3 ready · 2 pending**.
- Criterion groups keep working as today inside each section.

### Tools and skill

- The `criterion` tool specification documents `after`, the cycle rule and the retire rule.
- `completion_read` returns `pending` and the unblocking actors for each criterion, so a session
  can tell ready work from pending work without recomputing it.
- The `completion-criteria` skill adds one rule: when a criterion cannot be checked before another
  criterion is resolved, record that with `after` instead of `wait`, and do not set the next actor
  to the prerequisite's actor.

## Non-goals

- Ordering between records or sessions.
- Ordering within a group, or groups that wait on groups.
- Automatic continuation when a criterion becomes ready; this design only changes what is shown
  and what the headline reports.

## Testing

- Core: pending derivation through chains and multiple prerequisites, cycle rejection, retire
  cleanup, and headline computation when all agent work is pending.
- Panel: section placement, chips and badges, and the collapsed **Pending** section, using the
  parity fixture in both harnesses.
