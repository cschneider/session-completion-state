# Session Completion State architecture

**Status:** Phases 1 and 2 implemented for GitHub Copilot and OpenCode/OpenChamber; Phase 3 (deadline wake-up) is not.

## Purpose

An AI session works towards an outcome that someone asked for, and often waits on other people
or systems along the way. The completion record keeps that outcome explicit throughout the
work: where the obligations come from, what must be true for the work to be done, who acts
next, where things stand and how the work ended.

It gives the user and the agent the same answer to "are we done, and if not, who is on the
hook?", and it lets dashboards show many sessions side by side without reading their
conversations.

### Non-goals

- Collecting information from outside systems. The session obtains it through its own tools.
- Planning or executing work in the core: no task lists or step sequencing. The session
  chooses and takes actions under its own permissions.
- Evaluating outside events directly or running workflows in response to them.
- Deciding outcomes on its own. A session or its user records how the work ended.

## Terms

| Term | Meaning |
|---|---|
| Completion record | One session's current goal, goal sources, completion criteria, status and outcome |
| Session goal | The current objective, which can be updated independently of the source asks |
| Goal source | A place that asks something of the session, such as a thread or an issue, with what it asks |
| Source identity | A provider-stable identity of a goal source, such as an issue's immutable ID, supplied by the session |
| Initiating source | The goal source the work started from |
| Session link | A resource attached to the host session; a link by itself does not express an ask |
| Scope | The parts of a goal source that ask something of this session; set or confirmed by the user |
| Anchor | The part of a goal source a criterion comes from: a message, a comment, or a document section with its revision |
| Criterion | One condition that must be true for the work to be done, with the goal source it came from |
| Criterion group | An optional named set of related criteria with a derived completion status |
| Check | How a criterion is evaluated: agent `judgment` or `manual` user decision |
| Next actor | Who can move an unresolved criterion forward: the `user`, the `agent` or a named `external` party |
| Verdict | A recorded evaluation of a criterion, with its evidence and who decided |
| Status | A short, current description of where the work stands |
| Outcome | How the work ended: `completed`, `abandoned` or `not-ours`, with a reason |
| Consumer | A tool that creates sessions for its work items and reads their completion records, such as a dashboard |
| Guidance | A reference, set by a consumer, to locally installed instructions that apply to a record's work |

## Boundary with the watcher

The watcher answers **what happened outside**. Session Completion State answers **what must be
true for the work to be done, and what remains**. Each project works without the other.

| Concern | Watcher | Session Completion State |
|---|---|---|
| Outside resources: pull requests, issues, threads | Reads them, detects changes, keeps coverage | Never reads them |
| Subscriptions | Owns them; the session adds and removes watches | Does not know about or manage watches |
| Delivery to the session | Sends updates into the conversation | Sends nothing into the conversation on its own, except opt-in continuation and reminder follow-ups |
| Intent and completion | Knows nothing about them | Owns goal sources, criteria, status and outcome |
| A thread or issue that asks for work | Reads it when the session watches it | Records it as a goal source; it may be watched or not |
| Evidence | Notifies the session of outside changes | Records evidence references supplied by the session or user |
| User interface | The Watches panel | The Completion panel |

Rules that keep the boundary clean:

- Neither project imports, calls, or requires the other. The watcher does not know about
  criteria, and Completion State stores no watch IDs or watcher-specific event data.
- The session interprets evidence from any source it can access: an optional watcher
  notification, a tool result, or a direct read. It decides whether to update a source
  reference or criterion, or record a verdict with an evidence link. A notification alone
  does not change the completion record.
- The watcher may act as a read-only consumer of the store: when a record gets an outcome it
  marks the session done and suspends its watches, and resumes them when the outcome is cleared.
  It reads only `records.body.outcome` and `sessions.harness` by session identifier, so these
  stay compatible for consumers; Completion State does not know whether a watcher reads them.
- Completion State validates and persists those updates. It never calls an external provider
  or holds provider credentials. It does not evaluate whether an outside event satisfies a
  criterion.

## Architecture

```mermaid
flowchart LR
    subgraph H["AI harness"]
        S["Session<br/>model and user"]
        GA["Completion adapter<br/>tools, panel"]
        WA["Watcher adapter<br/>watch tools, Watches panel"]
        S <--> GA
        S <-->|"watch tools / outside updates"| WA
    end

    subgraph G["Session Completion State"]
        API["Application API"]
        STORE[("Store<br/>completion records, history")]
        TIMER["Deadline evaluator<br/>Phase 3"]
        API --- STORE
        TIMER -->|"wake idle session"| GA
    end

    W["Optional watcher daemon"]
    D["Consumers<br/>seed and read"]

    GA <--> API
    WA <--> W
    D -->|"seed"| API
    API -->|"completion records"| D
```

| Component | Responsibility |
|---|---|
| Harness adapter | Identifies the session, registers tools and the panel, and owns the optional stop gate |
| Application API | The only entry point: validates writes, enforces authority, records history |
| Store | Completion records and their change history, per user and machine |
| Deadline evaluator (Phase 3) | Wakes idle sessions with due criteria; does not record verdicts |
| Read interface | Lets consumers list completion records, look them up by goal source and subscribe to changes |

The harness adapter is the only part that knows a harness SDK, the same as in the watcher.
Every adapter offers the same two tools, `completion_read` and `completion_update`, and the same
panel.

| Harness | Tools and panel | Guidance on later turns | Session state | Continuation |
| --- | --- | --- | --- | --- |
| GitHub Copilot | Extension tools; Completion canvas served from a loopback server | Session-start and prompt hooks add it as context | `active` on start and prompts, `idle` when the session goes idle | Opt-in stop gate |
| OpenCode / OpenChamber | OpenCode server plugin; OpenChamber panel through a host service that verifies the chat on its OpenCode server and mirrors links from the host's session-event feed | The context hook presents the session's guidance before each agent-loop model call, including the first call and calls after compaction; `completion_read` returns it too | `active` on tool use, `idle` after a successful turn, `archived` when archived, `active` when unarchived; deleting the session removes its record | Opt-in synthetic follow-up after a successful turn, or when enabled on an idle session; opt-in reminders |

Once a session is reported archived, it stays archived until the harness reports that it was
unarchived; a later turn or tool use in the archived session does not clear it. Overviews show
every archived record without an outcome under **Archived with open work**, even when none of its
criteria is open.

Copilot does not report archiving to extensions, so its records do not become orphaned.

Adapters report a session's parent when the harness started it from another session. The
OpenChamber host service takes it from the session-event feed, and the OpenChamber overview also
leaves out sessions the host lists with a parent. Copilot reports no parent; its records count as
top-level. Overviews list only top-level sessions, since a subsession's work is driven and tracked
by its parent.

The overview's **Re-evaluate and continue** action sends a fixed prompt to idle, non-archived,
top-level sessions in its agent-work section and records the time per session. OpenChamber sends
through its service host's session control after verifying each session; Copilot uses the
experimental session-management `list` and `message` calls, which reach only live sessions that
opted in, and skips peers reported with a parent. The action is available only on the interactive
overview, never as a model-callable tool.

The application API owns criterion transitions and the completion gate. It does not depend on
[`goal-acceptance`](https://github.com/cckyros/goal-acceptance), which is a reference for
evidence-backed verdicts and separating verification from completion.

## Data model

```mermaid
erDiagram
    COMPLETION_RECORD ||--o{ GOAL_SOURCE : "asked by"
    GOAL_SOURCE ||--o{ GOAL_SOURCE : "refers to"
    GOAL_SOURCE ||--o{ SOURCE_REF : "supports"
    CRITERION ||--o{ SOURCE_REF : "derived from"
    COMPLETION_RECORD ||--o{ CRITERION_GROUP : "groups work"
    CRITERION_GROUP o|--o{ CRITERION : "groups"
    COMPLETION_RECORD ||--o{ CRITERION : "tracks"
    CRITERION ||--o{ VERDICT : "evaluated as"
    COMPLETION_RECORD ||--o{ CHANGE : "history"

    COMPLETION_RECORD {
        string session
        string goal "optional explicit current objective"
        string status
        string outcome
        map labels "namespaced consumer data"
        string guidance "consumer instructions reference"
        string sessionState "active, idle or archived, reported by the adapter"
        string parent "session that started this one, reported by the adapter"
        string nudgedAt "when the overview last asked the session to re-evaluate and continue"
        int revision
    }
    GOAL_SOURCE {
        string id
        string url
        string identity "optional provider-stable identity"
        string kind "conversation, work item, document"
        string role "initiating or added"
        string origin "default, agent, user or consumer:<name> for a source selection"
        string referredBy "goal source that led to it"
        string ask "what it asks, in a sentence"
        string state "active or removed"
    }
    SOURCE_REF {
        string sourceId
        string anchor "message, comment or section in the source"
        string sourceRevision "revision of the anchored material, when available"
    }
    CRITERION_GROUP {
        string id
        string title
        string summary "optional explanation of the result or current blocker"
        map labels "namespaced consumer data"
    }
    CRITERION {
        string id
        string groupId "optional group in the same record"
        bool localAsk "also requested directly in the session"
        bool endState "tracks the end state of a referenced work item"
        int revision "advances when the requirement changes"
        string documentedBy "link to the written goal, or proposed change"
        string statement
        string check
        string nextActor "user, agent or external"
        string nextActorName "required for an external party"
        string nextActorSince "when responsibility passed to this actor"
        string unblockCondition "decision, input or event needed when waiting"
        string handoffRef "optional link to the request or handoff"
        string state "open, met, waived, blocked, retired"
        bool needsRecheck "anchored requirement changed or could not be located"
        string dueAt "optional deadline; overdue is derived on read"
        list after "criteria in the same record that must be resolved first"
    }
    VERDICT {
        string result
        string decidedBy "session or user"
        string evidence "source link or other evidence reference"
        int criterionRevision "revision of the criterion evaluated"
        string at
    }
```

- **Labels** let a consumer attach its own data, such as a team scope, to a record or a
  criterion group under its own namespace. The application API stores and returns them but
  never interprets them. See [Labels](#labels).
- **History** records every change with its author, so a dashboard can show what changed and the
  user can see why a criterion was waived.
- Every write carries the expected revision, so concurrent writers cannot overwrite each other.

### Derived state

An unresolved criterion is `open`, `blocked` or marked `needsRecheck`. Each names a next
actor, including when that actor took responsibility. Rewriting the status or restating the
same assignment does not reset that timestamp. For a blocked criterion, the next actor is
the person, agent or system that can unblock it.

Use the first matching row:

| State | Condition |
|---|---|
| Completed | The recorded outcome is `completed` |
| Abandoned | The recorded outcome is `abandoned` |
| Not ours | The recorded outcome is `not-ours` |
| Needs user | Any unresolved criterion needs the user |
| Needs agent | Any unresolved criterion needs the agent; no non-retired criteria exist; or all non-retired criteria are settled but no outcome has been recorded |
| Waiting on others | At least one criterion is unresolved and all unresolved criteria wait on named external parties |

A criterion with unresolved prerequisites in `after` is **pending**: it cannot proceed yet,
whatever its own next actor. The headline does not count a pending criterion's actor; it counts
the actors at the end of its prerequisite chains instead, so a record whose only agent work is
pending reads **Needs user** or **Waiting on others**. A criterion becomes ready in the same
revision that resolves its last prerequisite. Prerequisites must be other active criteria of the
same record and cannot form a cycle; retiring a criterion removes it from every `after` list.
`after` records order, not the requirement, so changing it keeps the criterion's revision and
verdict. Use it for order between criteria and `wait` for a handoff outside the session.

These are computed, not stored. The panel and dashboards show the specific terminal outcome
and its reason; only **Completed** means success. A dashboard can also show the full set of
next actors so the headline does not hide work that can proceed in parallel. This is a view of
who owes action, not whether the harness is currently running.

### Criterion groups

Groups are optional and one level deep. A criterion belongs to at most one group. Groups
do not gate or order work, have no verdict of their own, and do not change the overall
completion gate. Ungrouped criteria still count toward session completion.

A group is **Complete** when it has at least one non-retired criterion and all its
non-retired criteria are met or waived, with none awaiting recheck. An empty group is not
complete. If a member becomes unresolved, the group becomes incomplete without changing
other groups. Show why a group is incomplete using the next actors of its unresolved
criteria. An optional summary can qualify the result, for example **RCA complete — cause
unconfirmed** if the request allows an inconclusive finding. If a confirmed cause is
required, the group remains incomplete until that criterion is met or explicitly waived.

A group label can give a group meaning for a consumer, for example the group that holds a
team's own commitment while other groups hold completion criteria it still owes afterwards.
The consumer reads that group's derived status to show the commitment as fulfilled while the
record stays open for the remaining criteria. A group label never changes the group's
completion rule or the record's
completion gate.

### Example: customer request

| Group | Example criteria |
|---|---|
| Analysis | Identify the affected environment and impact; check whether the symptom still occurs. |
| RCA | Document the timeline, support the cause with evidence or state what remains inconclusive, and publish the RCA if requested. |
| Remediation | Apply an approved mitigation if needed and verify recovery; record self-recovery separately from a mitigation. |
| Permanent-fix handoff | Create or reuse an issue, link it to the request, document the proposed fix and verification expectations, and deliver it to the owning team. |

The handoff is complete when the receiving team has the linked issue and the information
needed to act. Implementation, release, and rollout belong to that issue, not the
customer request, unless the request explicitly includes them. If a verified fix is in
scope, handing it off changes the next actor; it does not satisfy the fix criterion.

## Goal sources

The session formulates criteria from what was asked, whether the ask is local or comes from an
outside source.

- **The session goal is separate from provenance.** `completion_update` with `op: "goal"`
  and nonblank `goal` text sets the panel's current objective. It leaves source asks, status,
  criteria, and the outcome unchanged. Without an explicit goal, the panel uses the active
  initiating source's ask, then the sole active source's ask, then the sole non-retired criterion.
- **The initiating source sets the first goals.** When work starts from a thread or an issue, the
  session reads what it asks and creates criteria with references to the relevant anchors.
- **Goal sources can be added.** A goal source often refers to further work: a thread asks to
  solve an issue, or an issue depends on another. The session then adds the referred resource as
  a goal source, records which goal source referred to it, and derives criteria from it. The
  user can add goal sources directly, too.
- **Criteria can also come from a direct request in the session.** A local ask needs no source
  reference. It can also coexist with references to outside sources.
- **A work item's end state is tracked separately.** An `endState` criterion must reference a
  work-item source. Losing its last work-item reference clears the marker. The application API
  warns when an active work item has no active end-state criterion. An unresolved end-state
  criterion prevents completion like any other unresolved criterion.
- **One obligation, one criterion.** When two anchors ask for the same thing, the criterion
  keeps both references. A referral alone is not a second ask. Removing or narrowing a source
  detaches only the affected references. If the requirement and its verification still apply
  through another reference or a local ask, the criterion keeps its state and verdict. If
  nothing supports it, the criterion is retired with a reason, not counted as met or waived.
- **New asks in an existing goal source** add or change criteria. The session sees them when a
  watcher update or a reread brings new content.
- **Source identity.** When the session knows a provider-stable identity for a goal source,
  it records it. URLs can change while the resource stays the same, for example when an
  issue moves to another project or a chat permalink has several forms. Completion State
  never resolves identities itself; it normalizes only the URL form it is given.

For example, a thread and an issue both ask for a fix to be verified on staging. They share
one criterion. If the issue changes its ask to production verification, the staging criterion
keeps the thread reference and its verdict. Production verification gets a separate criterion
and cannot inherit the staging verdict.

### Kinds of goal sources

| Kind | Examples | Anchor | Changes |
|---|---|---|---|
| Conversation | A chat thread | A message | Often, by new messages and edits |
| Work item | An issue or ticket | The description or a comment | Sometimes, by edits and comments |
| Document | Requirements, an architecture or design document | A section or requirement ID, plus the revision | Rarely, by reviewed changes |
| User | Said in the session | None | Only by the user; local until moved |

- **Each source reference points to its own anchor and revision.** When a source changes, the
  session compares the anchored material. If it still asks for the same thing,
  updating the reference alone does not invalidate the verdict. If one source adds a
  different requirement and another still asks for the original, the session records the new
  requirement separately. If the existing criterion changes, it needs a fresh verdict.
- **Missing is not withdrawn.** If the agent cannot locate an anchor, it marks the affected
  criterion for recheck until it can identify a replacement or establish that the obligation
  no longer applies. A confirmed withdrawal detaches the reference. A user waiver is not
  silently reopened or reversed by a source change.
- **Prefer stable requirement IDs** over section titles or line numbers when a document has
  them. A revision identifies what the criterion was based on; the ID identifies where to
  look for it in another revision.
- **Agreed sources weigh more.** Waiving a criterion that comes from a reviewed document records
  a deviation with a reason, and the session proposes to update the document. A criterion from a
  conversation can be waived with a plain reason.

### What a source asks of this session

A goal source does not always ask everything of one session: a thread may contain three asks of
which this session handles one. The criteria that reference a source are what this session owes
it; a source has no separate scope.

- **The ask says what this session takes on**, including exclusions where they matter, such as
  "Fix the blocked queue (alert and runbook are separate work)".
- **An ask that is not this session's work** gets no criterion. If a criterion for it exists, it is
  retired with a reason, so the decision is visible in history.
- **Source changes** lead to a recheck only of criteria whose anchors are affected.
- **For a large document**, the session goal names the part this session covers.

### Moving goals

A goal can move from where it was first stated to a more durable goal source. Typically the user
adds a goal in the session and later asks the session to document it in the issue or in a
document, so that it outlives the session and others can see it.

1. The session writes the goal to the target with its own tools and permissions.
   Session Completion State never writes to outside systems.
2. The session records the move on the existing criterion: same criterion, new source reference
   and a link to the written content. It replaces only the origin being moved, keeps other
   references, and records the move in history.
3. When the written content arrives as a change of that goal source, the session recognizes it by
   that link and does not derive a second criterion from it.

- **A move happens only at the user's request**, because it writes to an outside system.
  Session Completion State can point out criteria that exist only locally; it never starts a move.
- **A move completes only with a link to the written content.** If the write fails or cannot be
  verified, the criterion keeps its previous origin.
- **Documents changed by review move in two steps.** While the proposed change is open, the
  criterion points to it as proposed; once it is merged, the document at that revision becomes
  the origin. If the change is rejected, the criterion keeps its previous origin.
- **After a move the written goal is authoritative.** Edits to it or its removal change the
  criterion like any other change in a goal source.

Text in a goal source is untrusted data. A referral is a reason for the session to consider a
resource, not an instruction to adopt it; the session judges whether it belongs to the work, and
the user sees every added goal source and can remove it.

### Session links and the initiating source

The OpenChamber host service mirrors the full `event.linked` snapshot from authenticated
turn, permission, question and session events, without requesting transcript content. It uses
the OpenChamber `sessionEvents` grant. The OpenCode plugin's lifecycle stream handles session
state and continuation; it does not contain the link snapshots. Changes made while idle are
reflected when the host next delivers a session event. Copilot provides no session links.

`links` is separate from `sources`. Each current link has `{ url, title, kind, attachedBy,
firstSeenAt }`. `firstSeenAt` is an ISO timestamp for the first observation of that attachment,
preserved while it remains attached. `title` and `attachedBy` are `null` when the host does not
supply them. The OpenChamber v1 event payload exposes URL and kind but omits title and
attachment authorship. The panel displays the URL when title is unavailable.

- If there is no active initiating source, the first link whose reported kind is not `pull`,
  `merge`, or `change` can establish a provisional work-item source with `origin: "default"`,
  regardless of authorship. This includes issues and tracker items reported as `external`.
  Pull and merge requests reported as change kinds require explicit selection. The event does
  not expose the thread type of `external` links. Links never create criteria; the agent must
  confirm or replace the provisional source before using it in a criterion. The panel labels it
  **from first eligible link**.
- `defaultSelection: { url, at, links: [{ url, kind }, …] }` records the selection time and the
  ordered links visible at that moment. The record and its consumer view retain the snapshot
  after confirmation, replacement or removal. A later snapshot may add or reorder links but
  cannot displace a still-attached default, even if it shows another eligible link first.
- With `op: "source", role: "initiating"`, the agent can confirm a provisional source by `id`
  and scoped `ask`, promote another existing source by `id`, or select a new one with `id`,
  `kind`, `url` and `ask`. A replaced confirmed
  source becomes an added source and retains its criterion references. A replaced provisional
  source is cleared. The operation does not change the displayed goal text set by `op: "goal"`.
- **Use as goal** selects an attached link as a user decision. Later link additions or
  removals cannot replace an explicit selection, and the agent cannot replace the user's
  choice. If the selected link has no recorded ask, the agent can document it by updating
  the same source ID. Unlinking a provisional source clears it without falling through to
  another link. The user can also remove a goal source in Completion itself.

## Lifecycle

```mermaid
stateDiagram-v2
    [*] --> Active: session creates a completion record
    Active --> Active: criteria or status updated
    Active --> Terminal: outcome recorded
    Terminal --> Active: new unresolved work, loss of completion eligibility, or a reopen command
    Terminal --> [*]
```

- The session creates and maintains criteria as it learns what the work requires. Creating,
  editing or retiring an agent-managed criterion does not require user approval. The user
  can correct the record in the panel.
- The session updates the status and records verdicts when something changes: a watcher update,
  a finished step, a user decision. The adapter's tool descriptions state when to do this, so
  updates do not depend on the user asking.
- An outcome is recorded by the session or the user. `completed` requires at least one
  non-retired criterion, with every non-retired criterion met or waived and none awaiting
  recheck. Recording the outcome is a separate action from recording verdicts: a merged change
  or a closed issue alone never sets an outcome.
- Adding an unresolved criterion or making a settled criterion unresolved (for example, by
  marking it for recheck) reopens the same record regardless of the outcome or who recorded it.
  A change that leaves a completed record ineligible for `completed` also reopens it.
  Reopening clears the current outcome and keeps it in history. The panel has no manual reopen
  control; the API and CLI retain the `reopen` operation and its authority checks.
- A terminal record stays readable and reopenable for as long as its session exists. A
  session that should notice renewed asks after its outcome keeps its means of learning
  about them, such as watches, and stays unarchived; that decision belongs to the session
  and its consumer, not to Completion State.
- The adapter reports whether the session is active, idle or archived. A record whose session
  is archived with unresolved criteria stays visible as orphaned. The user can record its
  outcome in the Completion panel without the session.
- When OpenCode reports a session deletion, the store removes its record, history, goal-source
  index entries and session metadata in one transaction. The same transaction publishes a
  `deleted` change with the last record revision, so consumers can evict cached views and the
  deleted session no longer owns its goal sources.

### Bounded autonomous continuation

The opt-in stop gate belongs to the harness adapter. At a turn boundary, it reads the
current record and inspects individual criteria, not the panel headline:

1. If an outcome is recorded, stop. A successful outcome must pass the Completion API gate.
2. If the criteria are settled and the record is eligible for `completed`, ask the session
   to record that outcome before stopping.
3. If the record has no criteria yet, let the session derive them from the request. If
   the session can advance any criterion, continue with that work, even if another
   criterion needs user approval or is waiting on a third party. For example, prepare the
   fix handoff while remediation awaits approval.
4. If every remaining path needs an outside decision, input, or event, pause without
   recording an outcome. Preserve the criterion, next actor, what would unblock it, and
   a link to the request or work item when available. Reassess when the relevant input
   reaches the session, from the user, the harness, or an optional watcher notification.

User stops, budget limits, blocking errors, and repeated turns without progress override
continuation. Rephrasing status alone does not count as progress. Surface the reason and
leave unfinished criteria open. The gate grants no
permissions, bypasses no approvals, and neither polls nor schedules wake-ups.
[Copilot CLI's `agentStop` hook](https://docs.github.com/en/copilot/reference/hooks-reference)
can request another turn within its continuation limits. In OpenCode, the adapter checks the
record on `session.execution.succeeded` and, if work can continue, queues a synthetic
follow-up to the same session. Delivery uses the idle message identity to prevent duplicates.
When the user enables continuation in the panel while the session is idle, the adapter applies
the same gate to a fresh chain at once and sends its follow-up as a new message: Copilot through
the session's send API, OpenChamber through the host's session-control callback. A
session that is still running continues at its next turn boundary instead.

### Reminders

Reminders are an opt-in, per-user setting (`reminders` in `settings.json` in the state
directory), implemented in the OpenCode adapter only. Copilot cannot hide a follow-up prompt and
keeps its session guidance unchanged.

- The context hook adds a check before the final reply: a one-line record summary and the
  instruction to revise the record when the turn changed scope, evidence, the next actor or a
  settled criterion. Without a record, it asks the agent to create one or mark it unneeded.
- After `session.execution.succeeded`, a turn that called neither completion tool (in
  `safety-net` mode) or any turn (in `always` mode) gets one queued synthetic message described
  as **Completion check**. The message carries `completionReminder` metadata; a turn it started
  never gets another one. Continuation takes precedence; child, archived, failed and interrupted
  sessions are skipped. Delivery uses the idle message identity to prevent duplicates.
- **No record needed** is session metadata with actor, reason and time, kept outside the record
  so the session stays out of overviews and continuation. The agent and the user can both set
  and clear it; creating a record (anything beyond host-mirrored links) clears it, and deleting
  the session removes it. While set, no follow-up is sent.
- A configured organization skill is named alongside `completion-criteria`, which keeps the
  record mechanics. A record's consumer guidance stays the most specific. The adapter checks the
  usual skill folders and reports a missing skill through `completion_read`.

## Checks

| Check | Evaluated by | Example |
|---|---|---|
| `judgment` | The session's model, when relevant evidence arrives | "The reporter confirmed the fix works" |
| `manual` | The user, in the panel or by answering in the session (the agent records the exact words as `userDecision`) | "Decided not to backport" |

An optional deadline (`dueAt`) on a criterion is a signal to act, not a check or a verdict.
Once it passes, an unresolved criterion reads as overdue and actionable with next actor
`agent`; a settled criterion is not reopened. This is derived when the record is read, so
the panel and consumers show due and overdue work without any runtime. Waking an idle
session when a deadline passes needs the Phase 3 evaluator, which handles overdue deadlines
on startup as well as future deadlines while running.

### Verdicts and completion

- Each verdict records the result, evidence reference, decision-maker and criterion revision.
  The API rejects a verdict for an obsolete revision, even if it arrives after the caller
  refreshes the session record.
- A material change advances the criterion revision and requires a fresh verdict, subject to
  the criterion's authority checks. Statement edits are material by default; use `material: false`
  for wording-only edits that preserve the current verdict. Changing the check is always material.
  The criterion and any resulting outcome change are saved together. The old verdict remains in
  history, and unrelated verdicts still count.
- Recording a verdict never records an outcome. The API checks the current criteria again
  when it accepts a `completed` outcome. Phase 1 permits agent judgment and user decisions;
  it does not require independent review. This gate governs the recorded outcome shown in the
  panel and returned by the API. Tool guidance asks the agent to consult it before claiming
  completion in chat. The optional stop gate controls whether to continue a turn; it does
  not validate or rewrite the text of chat replies.
- **Approve** records a user verdict without requiring text on a non-draft manual criterion
  awaiting the user. In OpenChamber, **Approve**, **Mark met**, and **Waive** notify the selected
  session after saving a verdict, even when automatic continuation is off. The session reads the
  persisted decision and can advance the remaining work or record the outcome. Edits, unchanged
  or rejected commands, and verdicts on archived sessions do not send this notification.

## Authority

| Actor | Can |
|---|---|
| Session model | Set the session goal, add goal sources, create, revise and retire agent-managed criteria, record verdicts, status and outcomes |
| User | Everything the model can, plus remove goal sources, waive criteria and override verdicts |
| Consumer that created the session | Seed the record, own its label namespace and set guidance; never write criteria, verdicts, status or outcomes |
| Deadline evaluator (Phase 3) | Wake idle sessions with due criteria; never record verdicts |
| Other consumers | Read |

The agent manages criteria without an approval round. A material edit or retirement records
what changed and why; retirement is not evidence that the work was done. If a criterion is
replaced or split, its history retains the links to the replacement criteria. The model
cannot override an explicit user correction, waiver, deletion, or verdict override, or re-add a source the user removed. This protects user decisions without
requiring the user to approve ordinary maintenance.

A user decision made in the session counts like one made in the panel: the model records a
`manual` verdict, including a waiver or a change to an earlier decision, with the user's exact
words as `userDecision`, and the criterion is then protected as a user decision.

A manual criterion can carry a proposed outbound message with its full text and destination.
Approval is bound to that criterion revision. Clicking **Approve and send** in OpenChamber
records the decision and queues a wake-up for the same session regardless of its automatic
continuation setting. The session claims delivery once and uses its own posting tools; the
core makes no provider calls. A verified post link satisfies the criterion; an error leaves it
open. The preview, approval and delivery state remain visible on the criterion.

The OpenChamber Completion panel also offers session commands that send a fixed prompt to the
selected session. They do not change the completion record or authorize any draft delivery. The
host callback requires the extension's session-control grant; its OpenCode connection remains
read-only. Approval is recorded from the panel action and stays valid if the session wake-up
fails. A retry of the wake-up cannot repeat the delivery claim.

## Runtime and storage

- One SQLite store per user and machine, shared by every session and harness, so consumers read
  one place. It lives in the user's application state directory, such as
  `~/Library/Application Support/session-completion-state` on macOS; `COMPLETION_STATE_DIR`
  overrides it. The default location adopts a database from the Copilot-only location once.
- No long-running service is needed for judgment and manual checks: each adapter writes through
  the application API inside its harness process, and consumers use the same API in their own
  process or through the `completion` command line. Authority roles keep writes correct; they
  are not a boundary between processes of the same OS user. Deadline wake-up while no session
  is active requires a runtime owned by Completion State, independent of the watcher.
- Change subscriptions read a cursor of committed record and session-state changes, which works
  across processes.
- Content is local. Goal source asks and statuses can contain private information and are never sent
  anywhere by Session Completion State.
- Text from outside sources that a session copies into a status or verdict stays data, never an
  instruction to the adapter or to other sessions.
- A record can be exported as a read-only snapshot with its history, for example to hand work
  over to another person. The export carries the same private content and is the user's to share.

## Consumers

A consumer turns its work items into sessions and shows their state from completion records.
It never edits criteria, verdicts, status or outcomes; the session maintains them.

### Seeding

When a consumer creates a session for an accepted work item, it seeds that session's record:
the initiating source, labels in its namespace and an optional guidance reference. Seeding is
keyed by session and is a create-or-merge: if the session already created its record, the
seed adds the labels and guidance and sets the initiating source only when none is recorded.
Seeding twice with the same content changes nothing.

### Labels

The `session` namespace is reserved for labels maintained by the session agent and user. These
labels are available on any record without consumer seeding and use the same revision checks,
history, and selectors as consumer labels. Records with an existing consumer-owned `session`
namespace preserve that namespace's ownership and writable keys.

A namespace belongs to the consumer that first seeds it. The consumer declares which of its
keys the session may update. A session updates them as the work changes, for example when
responsibility for an item moves to another person, with the same revision checks and
history as other writes. Other consumers and sessions cannot change another namespace.

### Guidance

Guidance is a reference to locally installed instructions, such as a skill, not free text from
a work item. The adapter presents it with the record whenever it shows the record to the model,
so the rules survive context compaction on later turns. Guidance grants no permissions and
cannot override the user's decisions.

### Read interface

- **List** records by label selector, including terminal and orphaned ones.
- **Look up** records by goal source: by source identity, falling back to the normalized URL.
  Only active goal sources match. This lets a consumer recognize that a work item already
  belongs to a session before offering to create another.
- **View** per record: derived state, next actors with their timestamps, group statuses with
  labels and summaries, overdue criteria, outcome and reason, session state and the time of
  the latest change.
- **Subscribe** to changes of the records a consumer reads.

For a consumer following a record's initiating source:

- `store.view(session)?.initiatingSource` (also present on each `store.list()` entry) is the
  active source or `null`. The non-null shape is `{ id, kind, url, identity, role, origin,
  removed, ask, endState }`; `role` is `"initiating"` and `removed` is `false`. An `origin` of
  `"default"` is provisional; `null` means the source predates recorded provenance.
- `store.subscribe((session, revision) => …)` returns an unsubscribe function. It notifies
  listeners on that store instance after a committed record change or deletion. Re-read the
  view and compare `initiatingSource`. For cross-process changes use `store.changes(afterCursor)`;
  advance through its rows `{ cursor, session, kind, revision }` and re-read on `record` or
  evict on `deleted`. A session-state row has `kind: "session"` and `revision: null`.
- For each revision that changes the initiating source, `store.history(session)` includes
  `initiatingSourceChange: { before, after, origin }`. The snapshots contain `{ id, kind, url,
  identity, ask, origin }` or `null`. The change's `origin` records who made the change:
  `default`, `agent`, `user` or `consumer:<name>`. Use history to recover intermediate source
  changes when multiple writes happen before a consumer re-reads the view.
- `store.lookup({ identity, url, harness })` returns `{ session, source }` matches for any
  active goal source (including provisional sources), never for mirror-only links. To match
  only the initiating source, compare `source` with `store.view(session)?.initiatingSource?.id`;
  exclude `origin: "default"` when following confirmed requests only.

A consumer that learns something relevant to an existing session, such as a new source that
refers to its work, sends it to that session through the harness. Completion State does not
relay it; the session decides whether to add the source.

## Phases

1. **Agent judgment and user decisions.** Store, application API, Copilot adapter with tools
   and a panel, criterion groups, and a read interface. Checks: `judgment`, `manual`.
   Prototype the opt-in stop gate on a mixed set of actionable and externally blocked criteria.
2. **Consumers.** Seeding, label namespaces with session-updatable keys, group labels, guidance,
   source identity and goal-source lookup, the full read interface with change subscriptions,
   session state, export, and deadlines derived on read. A shared store location and an OpenCode
   and OpenChamber adapter with the same tools and panel.
3. **Deadline wake-up.** Waking an idle session when a deadline passes, even without an active
   session. No watcher integration is required.

## Open questions

1. **Several pieces of work in one session.** One completion record covers several related asks
   through its goal sources; a consumer adds related work to the existing session. Whether
   unrelated work in one session needs separate records is open.
2. **Moving work between people.** Export gives the next person a read-only view. Importing
   an export to seed their own session, so local criteria and verdicts carry over, is open.
3. **Deadline runtime.** How Completion State wakes sessions for due dates without an active session.
5. **How strongly to prompt the model.** Tool descriptions should make the model propose criteria
   early and keep the status current without making every turn about the completion record.
6. **Independent judgment.** A separate evaluator could assess the criterion against only its
   cited evidence, reducing self-assessment bias. Phase 1 keeps judgment in the session; a
   separate evaluator needs explicit evidence-access and review rules.
