# Tasks: Block time in the calendar for tasks

**Input**: Design documents from `specs/021-block-task-time/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [contracts/work-blocks.md](contracts/work-blocks.md), [quickstart.md](quickstart.md)

**Tests**: Required for behavior (constitution, VII): write them first and see them fail. Of the five non-negotiable tests, this touches the standup budget, and it checks that a rejected write and a retry serve the right text.

**Organization**: Tasks are grouped by user story. `pnpm check --fast` passes at the end of each phase.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: The user story the task belongs to (US1, US2, US3)

"The contract" below is `contracts/work-blocks.md`. Its draft texts are the starting point; the wording can change, not what they ask for.

---

## Phase 1: Shared work

- [X] T001 Run `pnpm check` on the branch before any change. If it fails, stop and tell the owner.
- [X] T002 In `GLOSSARY.md`, under "Daily flow", define **Work block**: a calendar event that reserves time for one task, created by the host and never stored in DevOS, with the task ID and its last given time as its description. In **Standup**, add that it carries the rules for work blocks.

**Checkpoint**: The term exists before the text that uses it

---

## Phase 2: User Story 1 - The standup plans the week (Priority: P1) 🎯 MVP

**Goal**: The standup serves the planning rules within its budget, and "replan" is a trigger.

**Independent Test**: Call `standup` on both doors and compare `workBlocks` with the file. Then cases 1, 2, 3, 5 and 9 of the quickstart.

- [X] T003 [US1] In `tests/unit/rules/served-process.test.ts`, write failing tests for the text: `work-blocks.md` is in the list of files, with a cap of 2,400 characters, and the cap of `standup.md` goes from 1,800 to 1,900 (the "rule bites" tests change with it). `work-blocks.md` holds the event (title, private, busy, no guests, reminders or notifications, `America/Bogota`, the description line), which tasks, the placing (6 work days, Monday to Saturday, 9:00 to 17:00, order, 5 and 30 minutes) and the standup, replan and calendar failure cases, with `otherTasks` and `engagement_brief`. `standup.md` has 9 steps in order: step 2 reads the next 6 work days, step 6 does not count work blocks as busy, step 8 names `workBlocks`, step 9 waits for the owner. `server-instructions.md` has the replan trigger, and its "status" line is the same as today.
- [X] T004 [P] [US1] In `tests/unit/server/process.test.ts`, expect `loadProcess` to return `workBlocks`, and a missing `work-blocks.md` to stop the start. In `tests/unit/daily/shorten.test.ts`, expect `workBlocks` to stay whole in a shortened standup. See the first two fail; the third may pass already.
- [X] T005 [P] [US1] In `tests/integration/daily/served-process.test.ts`, write a failing test that `standup` returns `workBlocks` equal to `skills/work-blocks.md` on both doors. In `tests/integration/daily/budget.test.ts`, expect the worst case to carry `placeholderProcedures.workBlocks` whole.
- [X] T006 [US1] Create `skills/work-blocks.md` from the contract, without the safety rules of US3 (a block that has started, a block the owner moved) and without the line on a task added or changed of US2. Change `skills/standup.md` and `skills/server-instructions.md` as the contract says.
- [X] T007 [US1] Load the file in `src/server/process.ts` as `workBlocks`, pass it in `src/server/owner.ts`, and add it to `Procedures` in `src/server/operations.ts`. Set the placeholders to the caps: 1,900 for `standup` and 2,400 for `workBlocks`. In `src/core/daily/standup.ts`, return it next to `procedure`.
- [X] T008 [US1] Run `tests/integration/daily/budget.test.ts` and write the two sizes in the plan's budget paragraph. The worst case is within 30,000 characters and the realistic one is not shortened. If it is, cut the text, never the fixture.

**Checkpoint**: The standup serves the plan. Do not try it on a calendar before US3

---

## Phase 3: User Story 2 - Blocks follow the tasks during the day (Priority: P2)

**Goal**: Each tool that changes a task serves what to do with its blocks.

**Independent Test**: Call the four tools on both doors and compare `workBlocks` with the contract's table. Then cases 6 and 7 of the quickstart.

- [X] T009 [US2] In `tests/unit/rules/served-process.test.ts`, write failing tests: `end-blocks.md` is in the list of files, with a cap of 450 characters, and says to delete the blocks that have not started, to recognize them by their description, to change no other event, and what to do when the calendar fails. `work-blocks.md` says that a task added or changed touches only its own blocks, and that it waits for the planning step during a standup. Add `endBlocks` to `tests/unit/server/process.test.ts`.
- [X] T010 [P] [US2] In `tests/integration/daily/served-process.test.ts`, write failing tests, one per row of the contract's table: `add_task` and `change_task` return `work-blocks.md`; `drop_task` and `close_task` return `end-blocks.md`; `close_task` with `nextTask` returns both, joined by a blank line. `close_task` keeps its `procedure`, and the other three have none. A rejected write has no `workBlocks`, a retry returns the same one, and `add_note`, `append_events` and `mark_channel_checked` have none.
- [X] T011 [P] [US2] In `tests/parity/daily-scenarios.ts`, add `workBlocks` to the `close_task` scenario, and add one that adds, changes and drops a task. Both doors return the same.
- [X] T012 [US2] Create `skills/end-blocks.md` from the contract, without "even one the owner moved" (US3), and add the line on a task added or changed to `skills/work-blocks.md`.
- [X] T013 [US2] Load `endBlocks` in `src/server/process.ts` and pass it in `src/server/owner.ts`. In `src/server/operations.ts`, add it to `Procedures` with a placeholder of 450, and return `workBlocks` from the four intents when the write is accepted, as the contract's table says. Add the field to `IntentAccepted` in `src/core/work/intents.ts`. Fix any test that compares a whole result of these tools.

**Checkpoint**: Every change to a task serves its rule

---

## Phase 4: User Story 3 - the owner keeps control of his calendar (Priority: P2)

**Goal**: The served rules protect past blocks, blocks the owner moved and every other event.

**Independent Test**: Cases 4, 7 and 8 of the quickstart.

- [X] T014 [US3] In `tests/unit/rules/served-process.test.ts`, write failing tests. `work-blocks.md` says that an event without the exact description is never changed, that a block that has started is never changed, that a time different from the description means the owner moved it, that such a block stays and counts toward its estimate, and that it is deleted only when its task is closed or dropped. `end-blocks.md` deletes a moved block too. Both say that the owner approved the changes in advance. Prove that the rule bites with a seeded copy that lacks one of them.
- [X] T015 [US3] Add those rules to `skills/work-blocks.md` and `skills/end-blocks.md`, within their caps. Then compare both files with FR-001 to FR-010 of the spec, one by one, and correct what is missing.

**Checkpoint**: The served text is complete and can be tried on a test calendar

---

## Phase 5: Final checks

- [X] T016 [P] In `docs/decisions.md`, add the four decisions of the plan, with their reasons: under "The day list", that the host plans work blocks and DevOS never stores them or connects to the calendar, and that Saturday counts only for blocks; under "The served process", that the rules come with each result that needs them, and that the owner approved the changes to his calendar in advance, so the guard on live systems does not stop them. The counts line does not change.
- [X] T017 [P] In `docs/roadmap.md`, add 021 to "Shipped".
- [X] T018 Run `pnpm check` and see it pass. Confirm that `git diff --stat main` shows no change to `migrations/`, and that the tool count is still 20.
- [X] T019 Ask the owner for a test calendar and a session connected to a development server of this branch. Run the nine cases of `specs/021-block-task-time/quickstart.md` with made-up data, never on his primary calendar. Correct the wording in `skills/` and repeat until all pass, then run `pnpm check` again. Write down the calendar calls of case 1. Stop only the server started for this, and never the owner's.
  - Result: the nine cases passed on a test calendar. New sessions with only the served text repeated the first and second standup, the replan with a moved and a leftover block, "status", and a close with no calendar tools. The first standup needed 8 calendar calls: 1 read, 3 searches and 4 new blocks. The calendar failure was tried by leaving out the calendar tools, not by a real disconnection.

---

## Phase 6: Release (each step waits for the owner's yes)

Outside `/speckit-implement`.

- [ ] T020 Merge the pull request, then run `pnpm release` from a clean `main`. A restore drill between the two needs `--reads-changed`.
- [ ] T021 the owner reconnects DevOS in each host. Confirm that a new session has the replan trigger and that `standup` returns `workBlocks`.
- [ ] T022 Run the first real standup with the owner watching. Save the list of events first, then check SC-001 to SC-003 with a second standup. Then close ENG-211.

---

## Dependencies

- T001 and T002 come first.
- The stories run in order, because all three edit `skills/work-blocks.md` and `tests/unit/rules/served-process.test.ts`.
- In a story, the tests fail before the text and the code. T007 needs T006, and T013 needs T012, because a missing file stops the server.
- T019 needs all three stories: without US3, a host could move a block that the owner placed.

**In parallel**: T004 and T005 with T003; T010 and T011 with T009; T016 with T017.

## Implementation strategy

US1 is the MVP to build and test, but not to release alone: without US3 nothing protects the blocks the owner moves. The plan is one pull request with the three stories.

## Notes

- Commit after each task or logical group, only when the owner has asked for commits.
- Stop at any checkpoint to check the story on its own.

## Phase 7: Convergence

- [X] T023 Before T019 and the release: in `skills/work-blocks.md`, make the rule for a task that no longer qualifies (delete its blocks, but keep a block the owner moved, and tell him) apply also when a task is changed, not only at the standup or a replan, within the cap of 2,400 characters. Write the failing test first in `tests/unit/rules/served-process.test.ts` per spec edge case "The owner moved a block and its task then stops qualifying" and FR-009 (partial)

## Phase 8: Convergence

- [X] T024 Before T019 and the release: in `skills/work-blocks.md`, limit the rule that keeps a block the owner moved when its task no longer qualifies to a task that is still open, so that a plan deletes the future blocks of a closed or dropped task, moved ones too, when they were left behind by a calendar failure or an `append_events` write. Stay within the cap of 2,400 characters, and change the test in `tests/unit/rules/served-process.test.ts` first per FR-009, US3/AC2 and edge case "The calendar fails halfway" (partial)

## Phase 9: Convergence

- [X] T025 Before T019 and the release: in `skills/work-blocks.md`, make the rule on a shortened standup read the `engagement_brief` when the `nextAction` of `otherTasks` is overdue or due in the horizon, not only due in it. An overdue task that waits on a contact can be the `nextAction` and hide another task due in the horizon. Stay within the cap of 2,400 characters, and write the failing test first in `tests/unit/rules/served-process.test.ts` per edge case "The standup is `shortened`" and SC-001 (partial)

## Phase 10: Found in the calendar test

- [X] T026 In `skills/work-blocks.md`, say what to do when only part of a task fits in the horizon: block the part that fits and tell the owner the minutes that do not. Failing test first in `tests/unit/rules/served-process.test.ts`, within the cap of 2,400 characters, per SC-001
