# Goal state architecture

**Status:** Proposed. Nothing is implemented yet.

## Purpose

An AI session works towards an outcome that someone asked for, and often waits on other people
or systems along the way. The goal state keeps that outcome explicit for the whole life of the
work: what was asked, what must be true for the work to be done, who acts next, where things
stand and how the work ended.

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
| Request | What was asked, by whom, with a link to where it was asked |
| Criterion | One condition that must be true for the work to be done |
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
| Intent and completion | Knows nothing about them | Owns request, criteria, status and outcome |
| Typed evidence (`issue`, `change`, `thread`) | Produces it | Consumes it for rule checks only |
| Lifetime of a watch | Its own policy: expiry, terminal state, user removal | May tell the session that no open criterion needs a watch any more |
| User interface | The Watches panel | A goal panel; links to watches instead of repeating them |

Rules that keep the boundary clean:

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
    GOAL_STATE ||--|| REQUEST : "has"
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
    CRITERION {
        string id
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

## Lifecycle

```mermaid
stateDiagram-v2
    [*] --> Drafted: session proposes request and criteria
    Drafted --> Active: user accepts, or first update
    Active --> Active: criteria met, added, waived; status updated
    Active --> Done: outcome recorded
    Done --> Active: reopened by a new request or the user
    Done --> [*]
```

- The session proposes the request and criteria when the work becomes clear, usually in its
  first turns. The user can edit or accept them in the panel.
- The session updates the status and records verdicts when something changes: a watcher update,
  a finished step, a user decision. The adapter's tool descriptions state when to do this, so
  updates do not depend on the user asking.
- An outcome is recorded by the session or the user. When every criterion is a rule or timer
  check and all are met, the session can record `completed` without further judgment; otherwise
  it confirms explicitly. A merged change or a closed issue alone never sets an outcome.
- A new request in the same work reopens the goal state and adds criteria; it does not start a
  second one.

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
| Session model | Propose and edit the request and criteria, record verdicts and status, propose and record outcomes |
| User | Everything the model can, plus waive criteria and override verdicts |
| Rule and timer evaluators | Record verdicts for their own criteria only |
| Dashboards | Read |

A user decision wins: the model cannot silently revert a waiver, a deletion or an overridden
verdict made by the user. It can propose a change, which the user accepts. This mirrors the
watcher's rule that user-removed watches are never re-added automatically.

## Runtime and storage

- One store per user and machine, shared by every session, so dashboards read one place.
- No long-running service is needed for judgment and manual checks: the adapter writes through
  the application API inside the harness process. Timer and rule evaluation need a process that
  runs while no session is active; whether that is a small daemon or the watcher's daemon
  calling out is an open question.
- Content is local. Request text and statuses can contain private information and are never sent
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

1. **Several pieces of work in one session.** Either a session has several goal states, or one
   goal state has several requests with their own criteria.
2. **Archived sessions with open criteria.** They should stay visible to dashboards until an
   outcome is recorded; who records it when the session is gone?
3. **Moving work between people.** Goal states are local. A portable export that seeds a goal
   state in another person's session would let open work change hands.
4. **Timer and rule runtime.** A separate small daemon, or an extension point in the watcher
   daemon.
5. **How strongly to prompt the model.** Tool descriptions should make the model propose criteria
   early and keep the status current without making every turn about the goal state.
