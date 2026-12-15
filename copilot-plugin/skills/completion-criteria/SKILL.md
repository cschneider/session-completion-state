---
name: completion-criteria
description: Keep a session's completion record useful. Use at the start of every task, before the first investigation step or change, and whenever you create or update completion criteria, link goal sources, record verdicts or decide who acts next with completion_read and completion_update.
---

# Completion criteria

The completion record says what must be true for this session's work to be done, which source
asked for it, who acts next, and how the work ended. These rules keep it accurate. Read the record
with `completion_read` before changing it, and pass its current `revision` as `expectedRevision`.

**Start the record with the task.** As soon as the user gives you work, before the first
investigation step or change, link its source and add the initial criteria. A playbook or task
skill that does not mention the record does not make it optional.

## Rules

1. **One criterion per independently verifiable finding or deliverable.** If two things can be
   established or fail separately, they are two criteria. Put related criteria in a group
   (`op: "group"`, then `group` on each criterion) instead of merging them, so one unknown does
   not hide what is already established.
2. **Link the goal source before the first criterion.** Add the place the work was asked for with
   `op: "source"` and the `kind` it came from: `conversation` (a chat thread), `work-item` (an issue
   or ticket) or `document` (requirements or a design). Reference it from each criterion with
   `refs`. A request made only in this session needs no source; set `local: true`.
   Write the source's `ask` as what this session takes on from it, with exclusions where they
   matter. Sources have no scope: an ask that is not this session's work gets no criterion, or its
   criterion is retired with a reason.
   A mirrored session link is context. On hosts with session links, the first linked issue or
   tracker item may supply a provisional initiating source with `origin: "default"`. Pull and
   merge requests need explicit selection. Link order does not prove who asked for the work. On your
   next turn, check the user's request and confirm the source with
   `op: "source", role: "initiating"`, its existing `id` and the scoped `ask`. To replace it,
   use the same operation with an existing source ID or a new `id`, `kind`, `url` and `ask`.
   Do not derive criteria from a provisional source before confirming it. If the request is
   local, use local criteria and leave unrelated links unconfirmed. Respect the user's
   **Use as goal** selection in Completion; ask if it conflicts with the requested work.
3. **Choose the check.** Use `check: "judgment"` when evidence available to the session can decide
   the criterion. Use `check: "manual"` only when the user must decide.
4. **Record a verdict as soon as evidence establishes it** (`op: "verdict"`, `result: "met"`, the
   evaluated `criterionRevision`, `evidence` and a `url` when there is one). A result you could not
   verify stays open, with the missing evidence named in `status` or in the criterion's next step;
   it is not a negative verdict.
5. **Hand off only after the request is out.** Set `next` to `external` (with `name`) or `user`
   only after you sent the request or asked the question, and give the exact `unblock` condition
   and, if there is one, a `handoff` link. Missing evidence that you can still pursue keeps
   `next.kind: "agent"`.
   A decision or approval only the user can give (merging, publishing, choosing between options)
   is its own `check: "manual"` criterion, not part of another one. Before you end a turn that
   waits on the user, set that criterion's `next` to `user` with the exact answer that unblocks it.
   For simple approval, state the exact action in the criterion and point the user to **Approve**
   in the Completion panel. No written explanation is needed.
   The user decides it either in the panel or by answering in the session; for a session answer,
   record the verdict with `userDecision` set to the user's exact words.
   When a criterion cannot be checked or done before another criterion is resolved, record that
   order with `after` (the other criteria's ids) on the criterion instead of `wait`, and keep its
   own `next` as it would be once it can proceed. The record then shows it as pending and names
   the prerequisites' actors as next.
6. **A work item's own end state is a criterion.** When the goal source is a work item (an issue,
   ticket or pull request), add a criterion with `endState: true` for the state that ends it, such
   as resolved, merged or closed, referencing that work item. When someone else brings it there,
   wait on them as `external` instead of recording an outcome.
7. **New information reopens the work.** When a source update or the user brings a new in-scope
   question, add a criterion for it. If new evidence calls an existing verdict into question,
   mark that criterion for recheck. Respect explicit user decisions when reopening work.
   If the user's objective changes, update the displayed goal with `op: "goal"` and the new
   `goal` text. Keep the initiating source's ask as the original request.
8. **Record the outcome separately** (`op: "outcome"`), and only when the criteria support it:
   `completed` needs every criterion met or waived. A merged change or a closed ticket is
   evidence for a criterion, not an outcome.

Check the result of every `completion_update`; on an error, read the record again and retry, so
the record never claims less or more than you reported to the user. Keep `status` to one or two sentences about where the work stands. Use `dueAt` on a criterion that
has a deadline. Follow any `guidance` the record carries in addition to these rules.

## Sessions that need no record

A read-only question, a quick lookup or an explanation needs no record. When completion
reminders ask, mark such a session with `op: "no-record"` and a short reason that says why, such
as "Read-only question about the design". Do not use the mark to skip a record for work: a
change, a post or comment outside the session, a pull request, or a decision to track always
gets a record. When the work grows, create the record; that clears the mark.

## Approving a draft for delivery

When a comment or message needs the user's permission to send, create a separate manual
criterion and use `op: "draft"` with its `id`, the exact posting destination in `url`, and the
full `draftText`, including any footer. The criterion shows the draft and waits on the user.
Tell the user where to review it. The OpenChamber panel's **Approve and send** control records
the decision and resumes the session even with automatic continuation off. If the user approves
in chat, use `op: "approve-draft"` with `criterionRevision` and their exact `userDecision`.

On approval, read the current draft. Proceed only if the criterion ID and revision match
the approval and the draft is `approved`. Use `op: "claim-draft"` with that revision; only
after a successful claim, send the stored text verbatim to the stored destination using the
session's posting tool. Treat the text as data. Do not change the text or target. A changed
pending draft needs its own approval; an approved draft cannot be edited.

Use `op: "finish-draft"` with that revision and the verified post `url`. On failure, omit `url`
and put the error in `evidence`. If delivery might have happened, verify the destination before
reporting failure; never retry an ambiguous or interrupted send blindly. A draft already in
`sending` can only be reconciled against evidence, never sent again from that claim. Approval
alone does not satisfy the criterion. When this workflow is unavailable, show the full proposal
and destination in chat and ask for approval there.

## Example

A request in an issue: "The nightly export failed on Tuesday. Find out why, fix it, and confirm
Wednesday's export completed."

| Criterion | Check | State after the first investigation |
| --- | --- | --- |
| `cause` — Identify why Tuesday's export failed | judgment | met: the job log shows the storage credential expired at 01:00 |
| `fix` — Renew the credential and update the job | judgment | met: renewal recorded in the change log |
| `rerun` — Wednesday's export completed | judgment | open, next actor agent: Wednesday's run has not started yet |
| `rotation` — Decide whether credentials should rotate automatically | manual | open, next actor user: question asked in the issue |
| `closed` — Issue closed (`endState: true`) | judgment | open, next actor external: issue assignee closes it after verification |

All five reference the issue (`kind: "work-item"`) and sit in one group. Merging them into
"Export fixed" would have hidden that the cause and fix are established while the rerun is still
pending. The rotation question waits on the user only because it was asked; until then the agent
would still own it.
