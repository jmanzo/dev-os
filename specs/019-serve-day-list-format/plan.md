# Implementation Plan: DevOS serves the day list format and "status"

**Branch**: `019-serve-day-list-format` | **Date**: 2026-12-27 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/019-serve-day-list-format/spec.md` (Linear ENG-219)

## Summary

- The core computes three new parts of the day: `doneToday`, `nextDue` and `waitingTasks`. `standup` and `mark_channel_checked` both return them, next to the day list.
- The format goes in `skills/standup.md`, as an "Answer" section after the steps. "Status" is a new trigger that calls `standup` and goes straight to that section.
- The worst-case standup has no room left, so shortening gets a new last step: the recurring notes.
- `docs/decisions.md` gets the rule for new ideas. The DEV instructions are reduced after the release.
- No migration, table, enum, event type or MCP tool.

## Technical Context

**Stack**: TypeScript on Node 26 with no build step, better-sqlite3, the MCP SDK, Vitest. Nothing is added.

**New dependencies**: None

**Storage**: N/A. Everything is computed on each read from stored events.

**Unknowns**: None

## Design

**The new parts** are computed where the day list is, so both reads agree. Their shape is in [contracts/standup.md](contracts/standup.md).

- `doneToday`: the tasks whose close is in force and was stored today in the owner's time zone, in the order they were closed. It includes engagements closed today. The task's folded state gains `closedAt`, from the `task_closed` event. It is internal: `read_subject` and the brief do not show it.
- `nextDue`: open tasks due after today and not on the day list, by due date, then deadlines first, then the order added. The first 5.
- `waitingTasks`: how many open tasks wait on a contact and are not on the day list, and the names of their engagements.
- The last two leave out engagements in `identified` or `paused`, the stages that already get one line in the standup.

**Channels not checked today.** `lastChecked` is in UTC, so a check made at 8 pm in Bogotá carries tomorrow's date and a host would read it wrong. The core adds `checkedToday` to each channel checked today.

**The budget.** Measured on the worst-case fixture: 29,932 characters now, and 29,338 with everything shortened that can be. The new parts need about 4,000. After the steps that exist, `shortenStandup` goes over the blocks from the last one and:

1. cuts each recurring note to 140 characters, marked `cut`;
2. if that is not enough, replaces a block's recurring notes with their number, `recurringLeftOut`. The engagement brief has them whole.

The day list and the three new parts are never shortened. If the result is still over, the `budget_exceeded` alert says so, as today.

**The served text.** `standup.md` keeps its cap of 1,800 characters, and the draft in the contract fits. A second file for "status" was rejected: the same format would be in two places.

**What leaves the DEV instructions**: the day list section, and the guards DevOS serves. What stays, because DevOS does not serve it: the style rules (ENG-221), the client's own approval for a live change, where its backup is saved, passwords kept out of files, the frozen bitácoras, and asking for DevOS when it is not connected.

## Constitution Check

1. **Client work only (I)**: pass.
2. **One language (II)**: pass. "Next due" enters `GLOSSARY.md`, and Standup and Day list are updated. No new table, enum, event type or tool noun.
3. **Append-only (III)**: pass. Nothing new is stored.
4. **One owner process, and privacy (IV)**: pass. Both doors return the same parts, and the served text names no host. The rule for new ideas names places without paths or client data.
5. **Complexity (V)**: pass. Tables 10 → 10, enums 6 → 6, event types 44 → 44, MCP tools 20 → 20.
6. **Writes and reads (VI)**: pass. The core computes order and content, and the budget keeps its test. No write changes.
7. **Tests (VII)**: pass. Written first. Of the five non-negotiable tests, this touches the standup budget: its worst case gains done and waiting tasks, so it is harder than today.

Checked again after the design: no change.

## Extra design documents

- [contracts/standup.md](contracts/standup.md): every host depends on the new fields and on the served text.

## Project Structure

```text
src/core/
├── work/state.ts            # closedAt on a closed task
├── crm/read.ts              # OpenTask leaves closedAt out
└── daily/
    ├── day-parts.ts         # new: doneToday, nextDue, waitingTasks
    ├── standup.ts           # the parts in the standup and in dayListNow
    ├── blocks.ts            # checkedToday
    └── shorten.ts           # the recurring notes step
src/server/operations.ts     # mark_channel_checked result, two descriptions
skills/{standup,server-instructions}.md
docs/{decisions,roadmap}.md, GLOSSARY.md, AGENTS.md

tests/
├── support/daily-fixtures.ts                       # done and waiting tasks in the worst case
├── unit/daily/{day-parts,blocks,shorten}.test.ts
├── unit/work/state.test.ts, unit/rules/served-process.test.ts
├── integration/daily/{day-parts,budget,served-process}.test.ts
└── parity/                                         # both doors return the same parts
```

## Order of work

1. **User Story 1**: failing tests, then `nextDue`, `waitingTasks` and `checkedToday`, the budget step, and the Answer section.
2. **User Story 2**: failing tests, then `closedAt` and `doneToday`, and the "status" trigger.
3. **User Story 3**: the rule for new ideas, its pointer in `AGENTS.md`, the glossary, the decisions and the roadmap.
4. `pnpm check`, then a try of both words against the development server with made-up data, from a session outside the DEV folder.
5. With the owner's yes for each: merge, release, reconnect the host, check SC-001 on production, then the DEV instructions.

**Decisions to change in `docs/decisions.md`**: Scope gets the rule for new ideas. "The day list" gets the three parts, why "status" has no tool of its own, and that recurring notes are the last thing shortened.

## Risks

- **A host does not follow the format.** Tests prove what is served, not what a host shows. Step 4 checks it before the release.
- **Branch 014 changes the same files** (`work/state.ts`, `operations.ts`, the budget test). It is paused, so it takes these changes when it resumes.
- **The restore drill compares production with this checkout.** Between the merge and the release their standups differ, so a drill in that window needs `--reads-changed`. Release soon after the merge.
- **Rollback is safe.** Nothing new is stored.
