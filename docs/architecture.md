# Goal state architecture

**Status:** Proposed. Nothing is implemented yet.

## Purpose

An AI session works towards an outcome that someone asked for, and often waits on other people
or systems along the way. The goal state keeps that outcome explicit for the whole life of the
work: where the obligations come from, what must be true for the work to be done, who acts next,
where things stand and how the work ended.

It gives the user and the agent the same answer to "are we done, and if not, who is on the
hook?", and it lets dashboards show many sessions side by side without reading their
conversations.

### Non-goals

- Collecting information from outside systems. That is the
  [session source watcher](https://github.com/cschneider/session-source-watcher)'s job.
- Planning or executing work: no task lists, step sequencing or autonomous actions.
- A general rule or workflow language. Rule checks are simple predicates on typed evidence.
- Deciding outcomes on its own. A session or its user records how the work ended.

## Terms

| Term | Meaning |
|---|---|
| Goal state | Everything one session holds about the intent and progress of its work |
| Goal source | A place that asks something of the session, such as a thread or an issue, with what it asks |
| Initiating source | The goal source the work started from |
| Scope | The parts of a goal source that ask something of this session; set or confirmed by the user |
| Anchor | The part of a goal source a criterion comes from, always inside its scope: a message, a comment, or a document section with its revision |
| Criterion | One condition that must be true for the work to be done, with the goal source it came from |
| Check | How a criterion is evaluated: `judgment`, `manual`, `timer` or `rule` |
| Next actor | Who has to act for an open criterion to progress: `us` or a named other party |
| Verdict | A recorded evaluation of a criterion, with its evidence and who decided |
| Status | A short, current description of where the work stands |
| Outcome | How the work ended: `completed`, `abandoned` or `not-ours`, with a reason |

## Boundary with the watcher

The watcher answers **what happened outside**. The goal state answers **what we want and how far
we are**. Each project works without the other.

| Concern | Watcher | Goal state |
|---|---|---|
| Outside resources: pull requests, issues, threads | Reads them, detects changes, keeps coverage | Never reads them |
| Subscriptions | Owns them; the session adds and removes watches | References watches; never adds or removes them |
| Delivery to the session | Sends updates into the conversation | Sends nothing into the conversation on its own |
| Intent and completion | Knows nothing about them | Owns goal sources, criteria, status and outcome |
| A thread or issue that asks for work | Reads it when the session watches it | Records it as a goal source; it may be watched or not |
| Typed evidence (`issue`, `change`, `thread`) | Produces it | Consumes it for rule checks only |
| Lifetime of a watch | Its own policy: expiry, terminal state, user removal | May tell the session that no open criterion needs a watch any more |
| User interface | The Watches panel | A goal panel; links to watches instead of repeating them |

Rules that keep the boundary clean:

- A goal source and a watch on the same resource are separate: the goal source records that the
  resource asks something of the session, the watch delivers its changes. The session usually
  watches its goal sources, but the goal state neither requires nor creates that watch.
- A criterion refers to a watch by its watch ID and source URL. It holds no copy of the source's
  content, only the evidence reference of its verdict.
- The goal state never calls a provider and never holds provider credentials.
- The watcher never stores criteria, statuses or outcomes, and its packets do not mention them.
- Judgment happens in the session. A watcher update arrives in the conversation; the session's
  model decides whether it settles a criterion and records the verdict through goal state tools.
- Only rule checks consume watcher evidence directly, through the watcher's public interface (see
  [Rule checks](#rule-checks)).

## Architecture

```mermaid
flowchart LR
    subgraph H["AI harness"]
        S["Session<br/>model and user"]
        GA["Goal state adapter<br/>tools, panel"]
        WA["Watcher adapter<br/>watch tools, Watches panel"]
        S <--> GA
        S <--> WA
    end

    subgraph G["Goal state"]
        API["Application API"]
        STORE[("Store<br/>goal states, history")]
        EVAL["Evaluators<br/>timer, rule"]
        API --- STORE
        EVAL --> API
    end

    W["Watcher daemon"]
    D["Dashboards<br/>read-only consumers"]

    GA <--> API
    WA <--> W
    W -->|"typed evidence<br/>(rule checks)"| EVAL
    API -->|"goal states"| D
```

| Component | Responsibility |
|---|---|
| Harness adapter | Registers goal state tools in the session, shows the goal panel, identifies the session |
| Application API | The only entry point: validates writes, enforces authority, records history |
| Store | Goal states and their change history, per user and machine |
| Evaluators | Timer checks; rule checks against watcher evidence |
| Read interface | Lets dashboards list goal states and subscribe to changes |

The harness adapter is the only part that knows a harness SDK, the same as in the watcher. The
first adapter targets GitHub Copilot.

## Data model

```mermaid
erDiagram
    GOAL_STATE ||--|{ GOAL_SOURCE : "asked by"
    GOAL_SOURCE ||--o{ GOAL_SOURCE : "refers to"
    GOAL_SOURCE ||--o{ CRITERION : "origin of"
    GOAL_STATE ||--o{ CRITERION : "done when all met or waived"
    CRITERION ||--o{ VERDICT : "evaluated as"
    CRITERION }o--o{ WATCH_REF : "evidence from"
    GOAL_STATE ||--o{ CHANGE : "history"

    GOAL_STATE {
        string session
        string status
        string outcome
        map labels "namespaced consumer data"
        int revision
    }
    GOAL_SOURCE {
        string url
        string kind "conversation, work item, document"
        string role "initiating or added"
        string referredBy "goal source that led to it"
        string ask "what it asks, in a sentence"
        list scope "included and excluded anchors"
        string scopeNote "one sentence on what is in scope"
        string state "active or removed"
    }
    CRITERION {
        string id
        string origin "goal source, or user"
        string anchor "message, comment or section in the origin"
        string revision "document revision it was derived from"
        string documentedBy "link to the written goal, or proposed change"
        string statement
        string check
        string nextActor
        string state "open, met, waived, blocked"
        string dueAt "timer checks"
    }
    VERDICT {
        string result
        string decidedBy "session, user, timer, rule"
        string evidence "link or watcher event reference"
        string at
    }
    WATCH_REF {
        string watchId
        string sourceUrl
    }
```

- **Labels** let a consumer attach its own data, such as a team scope, under its own namespace.
  The goal state stores and returns them but never interprets them.
- **History** records every change with its author, so a dashboard can show what changed and the
  user can see why a criterion was waived.
- Every write carries the expected revision, so concurrent writers cannot overwrite each other.

### Derived state

| State | Condition |
|---|---|
| Needs us | An open criterion has next actor `us`, or no criteria exist yet |
| Waiting | Every open criterion waits on another party |
| Done | An outcome is recorded |

These are computed, not stored, so they cannot disagree with the criteria.

## Goal sources

Criteria are not invented by the session; they come from the places that ask something of it.

- **The initiating source sets the first goals.** When work starts from a thread or an issue, the
  session reads what it asks and proposes criteria from it, each recording that source as its
  origin.
- **Goal sources can be added.** A goal source often refers to further work: a thread asks to
  solve an issue, or an issue depends on another. The session then adds the referred resource as
  a goal source, records which goal source referred to it, and derives criteria from it. The
  user can add goal sources directly, too.
- **Criteria can also come from the user**, with the user as origin, for work nobody wrote down.
- **Removing a goal source** waives the criteria that came only from it, with the removal as the
  reason. Criteria that another goal source also asks for stay open.
- **New asks in an existing goal source** add or change criteria. The session sees them when a
  watcher update or a reread brings new content.

### Kinds of goal sources

| Kind | Examples | Anchor | Changes |
|---|---|---|---|
| Conversation | A chat thread | A message | Often, by new messages and edits |
| Work item | An issue or ticket | The description or a comment | Sometimes, by edits and comments |
| Document | Requirements, an architecture or design document | A section or requirement ID, plus the revision | Rarely, by reviewed changes |
| User | Said in the session | None | Only by the user; local until moved |

- **A criterion points to its anchor**, not just to its goal source. A document can hold many
  requirements of which a session implements only a few; the anchors record which ones.
- **Criteria from documents record the revision** they were derived from. When the document
  changes, the session compares only the anchored sections and updates the affected criteria.
  The watcher reports that a document changed; the goal state records which revision each
  criterion is based on.
- **Agreed sources weigh more.** Waiving a criterion that comes from a reviewed document records
  a deviation with a reason, and the session proposes to update the document. A criterion from a
  conversation can be waived with a plain reason.

### Scope

A goal source does not always ask everything of one session. A requirements document may cover
several pieces of work, a thread may contain three asks of which this session handles one, and an
issue may list acceptance criteria split across sessions. The **scope** of a goal source records
which parts belong to this session.

- **Form.** A list of anchors to include, optionally with anchors to exclude, and one sentence
  describing the scope, such as "only the storage part; the user interface is separate work".
  The sentence carries the intent when the scope does not follow section boundaries.
- **Default.** Conversations and work items default to the whole source. For a large document the
  session proposes a scope and the user confirms or edits it, instead of every requirement in it
  becoming a goal.
- **Criteria stay inside the scope.** The session derives criteria only from anchors inside the
  scope; content outside it is not a goal of this session, whatever it asks for.
- **Changes outside the scope are ignored.** When a goal source changes, the session considers only
  changes inside the scope, and reads only the scoped parts.
- **Changing the scope.** Narrowing it waives the criteria that fall outside, with "out of scope"
  as the reason. Widening it lets the session derive criteria from the newly included parts.
- **Scope survives revisions or is flagged.** If a scoped section is renamed or removed in a new
  revision, the session flags the scope for the user instead of silently dropping or guessing it.
- **The user decides scope.** The session proposes and the user confirms; the session does not
  narrow a scope on its own to make work look finished.

### Moving goals

A goal can move from where it was first stated to a more durable goal source. Typically the user
adds a goal in the session and later asks the session to document it in the issue or in a
document, so that it outlives the session and others can see it.

1. The session writes the goal to the target with its own tools and permissions. The goal state
   never writes to outside systems.
2. The session records the move on the existing criterion: same criterion, new origin and anchor,
   and a link to the written content. History shows where it moved from.
3. When the written content arrives as a change of that goal source, the session recognizes it by
   that link and does not derive a second criterion from it.

- **A move happens only at the user's request**, because it writes to an outside system. The goal
  state can point out criteria that exist only locally; it never starts a move.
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

## Lifecycle

```mermaid
stateDiagram-v2
    [*] --> Drafted: session reads the initiating source and proposes criteria
    Drafted --> Active: user accepts, or first update
    Active --> Active: criteria met, added, waived; status updated
    Active --> Done: outcome recorded
    Done --> Active: reopened by a new ask or the user
    Done --> [*]
```

- The session proposes criteria from the initiating source when the work starts, usually in its
  first turns. The user can edit or accept them in the panel.
- The session updates the status and records verdicts when something changes: a watcher update,
  a finished step, a user decision. The adapter's tool descriptions state when to do this, so
  updates do not depend on the user asking.
- An outcome is recorded by the session or the user. When every criterion is a rule or timer
  check and all are met, the session can record `completed` without further judgment; otherwise
  it confirms explicitly. A merged change or a closed issue alone never sets an outcome.
- A new ask in a goal source, or a newly added goal source, reopens the goal state and adds
  criteria; it does not start a second one.

## Checks

| Check | Evaluated by | Example |
|---|---|---|
| `judgment` | The session's model, when relevant evidence arrives | "The reporter confirmed the fix works" |
| `manual` | The user, in the panel | "Decided not to backport" |
| `timer` | The goal state, at `dueAt` | "Remove the temporary flag after 14 days" |
| `rule` | The goal state, on watcher evidence | "The change is merged" |

A timer reaching its due time changes the criterion to `open` with next actor `us`; it does not
mark it met. Timers are evaluated while the goal state runs and on start-up, so a missed due time
is applied late rather than lost.

### Rule checks

A rule is a single predicate on a field of a watcher evidence kind, such as
`change.state = merged` or `issue.state = closed`, bound to one watch. There are no expressions,
conjunctions or custom functions; anything more complex is a judgment check.

A rule is evaluated only on evidence whose coverage is `complete` for the field. Unknown or
unavailable evidence leaves the criterion unchanged. The verdict records the evidence revision
it was based on.

Rule checks require watcher capabilities that do not exist today:

- **Evidence alongside chat.** A watch delivers either chat updates or structured packets, not
  both, and a session's source cannot be enrolled in both modes. A session that wants to read
  updates and have a rule check on the same source needs the latest typed snapshot of a chat
  watch, readable by watch ID.
- **A read-only evidence consumer.** Each session allows one structured receiver, which then
  acknowledges delivery. Rule checks only read evidence and must not take over delivery
  receipts for another consumer.

Until the watcher offers these, every criterion is a judgment, manual or timer check.

## Authority

| Actor | Can |
|---|---|
| Session model | Add goal sources, propose scopes, propose and edit criteria, record verdicts and status, propose and record outcomes |
| User | Everything the model can, plus set scopes, remove goal sources, waive criteria and override verdicts |
| Rule and timer evaluators | Record verdicts for their own criteria only |
| Dashboards | Read |

A user decision wins: the model cannot silently revert a waiver, a deletion or an overridden
verdict made by the user, nor re-add a goal source the user removed. It can propose a change, which the user accepts. This mirrors the
watcher's rule that user-removed watches are never re-added automatically.

## Runtime and storage

- One store per user and machine, shared by every session, so dashboards read one place.
- No long-running service is needed for judgment and manual checks: the adapter writes through
  the application API inside the harness process. Timer and rule evaluation need a process that
  runs while no session is active; whether that is a small daemon or the watcher's daemon
  calling out is an open question.
- Content is local. Goal source asks and statuses can contain private information and are never sent
  anywhere by the goal state.
- Text from outside sources that a session copies into a status or verdict stays data, never an
  instruction to the goal state or to other sessions.

## Consumers

A dashboard reads goal states through the read interface and filters them by labels. A dashboard
that creates sessions can set labels at creation, for example its own scope, and the session
fills in the rest. Dashboards never edit criteria or outcomes.

## Phases

1. **Judgment-only goal state.** Store, application API, Copilot adapter with tools and a panel,
   read interface. Checks: `judgment`, `manual`.
2. **Timers.** `timer` checks and a process that evaluates them without an active session.
3. **Rule checks.** After the watcher offers evidence alongside chat and a read-only evidence
   consumer.

## Open questions

1. **Several pieces of work in one session.** Goal sources already let one goal state cover
   several asks. Whether unrelated work in one session needs separate goal states is open.
2. **Archived sessions with open criteria.** They should stay visible to dashboards until an
   outcome is recorded; who records it when the session is gone?
3. **Moving work between people.** Goal states are local. Criteria that come from shared goal
   sources can be derived again by another person's session from those sources; local criteria
   and verdicts need an export that seeds the other session.
4. **Timer and rule runtime.** A separate small daemon, or an extension point in the watcher
   daemon.
5. **How strongly to prompt the model.** Tool descriptions should make the model propose criteria
   early and keep the status current without making every turn about the goal state.
