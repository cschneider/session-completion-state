# Vision and goals

## Vision

**Every AI session knows what it is for, and everyone can see it.**

Each session carries a completion record that the agent and the user maintain together. The
agent uses it to stay oriented and to know when it is done. The user sees at a glance which
sessions need them. Tools that work across many sessions build on it instead of reading
conversations.

## Problem

AI sessions increasingly run for hours or days and wait on reviewers, colleagues and other
systems. Their intent lives only in the conversation:

- **"Done" is implicit.** The agent decides on its own when the work is finished, so it stops
  early, keeps going after the goal is met, or loses track of a follow-up promised several turns
  ago.
- **Nobody knows who acts next.** After a pause it is unclear whether the session waits on the
  user, the agent or someone outside.
- **Many sessions do not scale.** A user running ten sessions has to reopen each one to find out
  which need attention.
- **Overviews scrape conversations.** Dashboards and reports reconstruct the state of work from
  transcripts, which is slow, costly and unreliable.

## Goals

1. **A shared definition of done.** Completion criteria come from the sources that ask for the
   work: the thread or issue the work started from, and the sources it leads to. The agent
   formulates and maintains them; the user can correct them without approving each change.
   Related criteria can show their own completion status, even while the session remains open.
2. **Always clear who acts next.** Every unresolved criterion names who has to act, so each session
   can show "needs me," "needs the agent," "waiting on others," or the specific terminal
   outcome without reading its history.
3. **Agents stay oriented.** The completion record is part of the agent's view whenever it
   decides what to do next or whether it is finished. The panel and API only show
   **Completed** when the criteria support it. With bounded autonomous continuation enabled,
   the adapter keeps the session working while it can make progress and pauses when outside
   input is needed. It does not enforce the wording of chat replies.
4. **Little effort for the user.** The agent proposes and maintains the completion record; the user
   only corrects it. Keeping it current costs few tool calls and tokens.
5. **Overview across sessions.** Dashboards read structured completion records, never conversations.
6. **Trustworthy.** Verdicts point to the evidence they are based on, every change is recorded
   with its author, and the user's decisions take precedence over the agent's.
7. **Independent of the watcher.** The session can use updates from the
   [session source watcher](https://github.com/cschneider/session-source-watcher) or evidence
   from any other source it can access. Neither project depends on the other.

## Non-goals

- **Planning or executing the work.** The completion record says what must be true, not how to get
  there: no task lists or step sequences.
- **Collecting outside information.** The session obtains evidence through its own tools.
- **A system of record.** Issue trackers and pull requests stay authoritative for their own
  state. The completion record is the session's working view of its intent and progress.
- **Workflow automation.** It never executes work. A timer may make a criterion actionable
  but cannot mark it met.

## Principles

- **The user is in control.** The agent proposes; the user can change anything, and the agent
  does not silently undo the user's decisions.
- **Evidence over assertion.** A criterion is met because something shows it, not because the
  agent says so.
- **Explicit over inferred.** "Who acts next" and "done" are recorded, not guessed from the
  conversation.
- **Small and stable.** A few concepts (goal sources, criteria, status, outcome) that fit any kind of
  work, from a pull request to an incident follow-up.

## Signs of success

- For every session, the user can tell within seconds whether it needs them.
- Agents rarely declare work finished while a criterion is open, and the user rarely has to
  remind an agent of a forgotten follow-up.
- A dashboard across sessions is built only from completion records.
- Users keep the Completion panel open because it saves them effort, not because they are asked to.
