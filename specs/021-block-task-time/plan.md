# Implementation Plan: Block time in the calendar for tasks

**Branch**: `021-block-task-time` | **Date**: 2026-12-27 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/021-block-task-time/spec.md` (Linear ENG-211)

## Summary

- The rules live in one new file, `skills/work-blocks.md`, and a second short one, `skills/end-blocks.md`, says what to delete when a task ends.
- They are served in a new result field, `workBlocks`, on `standup` and on the four tools that change a task.
- The host finds its own blocks by the exact line in their description. DevOS stores nothing about them.
- `standup.md` gains a planning step, and the instructions gain a "replan" trigger.
- No migration, table, enum, event type or MCP tool.

## Technical Context

**Stack**: TypeScript on Node 26 with no build step, better-sqlite3, the MCP SDK, Vitest. Nothing is added.

**New dependencies**: None

**Storage**: N/A

**Unknowns**: None. The calendar connection the owner uses can set privacy, busy, reminders, notifications and the time zone, can search descriptions, and can work on a calendar other than the primary one.

## Design

**Where the rules are served.** The full table is in [contracts/work-blocks.md](contracts/work-blocks.md).

- Each result carries what its action needs, so a session that never ran a standup still has the rules. Closing or dropping a task only deletes, so it gets the short text.
- The text exists once in the repository. A host does receive it again on each `add_task` or `change_task`, about 600 tokens. That is accepted: the server keeps no sessions, so it cannot know what a host has already read.
- Rejected: the server instructions, because every session would pay for the rules and a host may cut long instructions. Also rejected: a pointer to `standup`, because one new task would then cost a read of up to 30,000 characters.

**A second standup changes nothing** because the placing has one answer: a fixed order with ties resolved, the earliest free time, and starts on multiples of 5 minutes. The host compares that plan with the blocks there are and writes only the differences. The same comparison repairs a plan that failed halfway.

**A shortened standup** replaces an engagement's tasks with `otherTasks`, whose `nextAction` has the earliest due date. The host reads the `engagement_brief` only when that date is in the horizon. The brief never shortens its tasks.

**The budget.** Measured today: 29,734 characters in the worst case and 27,241 in the realistic one. With 4,200 characters of served text the realistic case has 29,641 and is still not shortened; with 4,800 it is shortened. The caps are 1,900 for `standup.md` and 2,400 for `work-blocks.md`, 4,300 together. The test placeholders take the size of the caps. Measured with them: 29,751 in the worst case and 29,757 in the realistic one, which is not shortened.

**The guard on live systems.** The calendar is the owner's own, and the host changes only events it created. The served text and the decision say that he approved it in advance, so the constitution and the guard keep their wording.

**"No notification"** includes reminders: a block does not alert the owner when it starts.

## Constitution Check

1. **Client work only (I)**: pass. Only tasks of engagements are blocked.
2. **One language (II)**: pass. **Work block** enters `GLOSSARY.md`. No new table, enum, event type or tool noun.
3. **Append-only (III)**: pass. Nothing new is stored.
4. **One owner process, and privacy (IV)**: pass. Both doors return the same field, the text names no host or product, and DevOS has no calendar connection or credential. An engagement's name and a task's title go to the owner's calendar, in a private event.
5. **Complexity (V)**: pass. Tables 10 → 10, enums 6 → 6, event types 44 → 44, MCP tools 20 → 20.
6. **Writes and reads (VI)**: pass. Task order still comes from the core, and the standup keeps its budget. The host computes the free time, because only it sees the calendar. The guard is covered above.
7. **Tests (VII)**: pass. Written first. Of the five non-negotiable tests, this touches the standup budget. A rejected write must carry no `workBlocks`, and a retry returns the same one.

Checked again after the design: no change.

## Extra design documents

- [contracts/work-blocks.md](contracts/work-blocks.md): every host depends on the served text, and the blocks already in the calendar depend on the format.
- [quickstart.md](quickstart.md): the calendar cases are tried by hand, and tests cannot show them.

## Project Structure

```text
skills/{work-blocks,end-blocks}.md               # new
skills/{standup,server-instructions}.md
src/server/process.ts                            # loads the two files
src/server/owner.ts                              # passes them to the core
src/server/operations.ts                         # workBlocks on four intents, placeholders
src/core/daily/standup.ts                        # workBlocks in the result
src/core/work/intents.ts                         # the result type
GLOSSARY.md, docs/{decisions,roadmap}.md

tests/
├── unit/rules/served-process.test.ts            # eight files, caps, rules, 9 steps, trigger
├── unit/server/process.test.ts
├── unit/daily/shorten.test.ts                   # workBlocks is never shortened
├── integration/daily/{served-process,budget}.test.ts
└── parity/daily-scenarios.ts                    # both doors, accepted and rejected
```

## Order of work

1. **User Story 1**: failing tests, then `work-blocks.md`, its field in the standup, the planning step, the trigger and the budget.
2. **User Story 2**: failing tests, then `end-blocks.md` and the field on the four tools.
3. **User Story 3**: failing tests for the safety rules in both texts, and any wording they need.
4. The glossary, the decisions and the roadmap, then `pnpm check`.
5. The cases in the quickstart, on a test calendar. Fix the wording and repeat until all pass.
6. With the owner's yes for each: merge, release, reconnect the host, then a first real standup that he watches.

**Decisions to add in `docs/decisions.md`**: work blocks are planned by the host and never stored; the owner approved the changes to his calendar in advance; the rules are served with each result that needs them; Saturday counts only for blocks.

## Risks

- **A host places blocks wrong.** Tests prove what is served, not the arithmetic of a host. Step 5 checks it before the merge. If it keeps failing, a tool that computes the plan is a separate issue.
- **Many calendar calls.** Past blocks are searched one task at a time. The quickstart counts the calls.
- **Little room is left in the standup.** The realistic case ends about 250 characters under the limit, so a longer text or a bigger day shortens it more often. It still works, with more reads of the brief.
- **Branch 014 changes the same files.** It is paused, so it takes these changes when it resumes.
- **A restore drill between the merge and the release** needs `--reads-changed`, because the standups differ.
- **Rollback is safe for the data.** Blocks already in the calendar stay until the owner deletes them.
