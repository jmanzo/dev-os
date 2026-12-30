# Tasks: DevOS serves the day list format and "status"

**Input**: Design documents from `specs/019-serve-day-list-format/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [contracts/standup.md](contracts/standup.md)

**Tests**: Required for behavior (constitution, VII): write them first and see them fail.

**Organization**: Tasks are grouped by user story. `pnpm check --fast` passes at the end of each phase.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: The user story the task belongs to (US1, US2, US3)

---

## Phase 1: Shared work

- [X] T001 Run `pnpm check` on the branch before any change. If it fails, stop and tell the owner.
- [X] T002 In `GLOSSARY.md`, add "Next due" to "Daily flow": the 5 open tasks with the nearest due date after today that are not on the day list, of every open engagement except `identified` and `paused`, computed on each read and never stored. Update Standup (it also returns the tasks closed today, Next due and the tasks that wait on a contact) and Alert (the host shows only the backup and budget ones).

**Checkpoint**: The term exists before the code uses it

---

## Phase 2: User Story 1 - The standup ends in the owner's format, from any session (Priority: P1) 🎯 MVP

**Goal**: The standup returns Next due and the waiting summary, whole in every case, and serves the format to show them.

**Independent Test**: With made-up data, run the standup from a session outside the DEV folder that has no memory of the format, and compare the answer with FR-003 to FR-007.

- [X] T003 [P] [US1] In the new `tests/unit/daily/day-parts.test.ts`, write failing tests for two functions. `nextDue`: only open tasks due after today; none that is on the day list, such as a deadline due the next business day; ordered by due date, then deadlines first, then the order added; at most 5; a waiting task included with its contact. `waitingTasks`: counts the open tasks that wait on a contact and are not on the day list, with or without a due date, and names each engagement once in alphabetical order. Both leave out engagements in `identified` and `paused`, and keep `contacted`, `conversation`, `proposal`, `active` and `waiting`.
- [X] T004 [P] [US1] In `tests/unit/daily/shorten.test.ts`, write failing tests for the two new steps, which run after the latest log entries are left out, from the last block up, and stop as soon as the result fits: first, recurring notes over 140 characters are cut to 140 with `cut: true`; then a block's `recurring` is replaced by `recurringLeftOut` with their number. `dayList`, `doneToday`, `nextDue` and `waitingTasks` are equal before and after, and `overBudget` is set only when all the steps are not enough.
- [X] T005 [P] [US1] In the new `tests/integration/daily/day-parts.test.ts`, write failing tests through the operations: `standup` returns both parts in the shape of the contract and leaves out an empty one; a task whose follow-up is due is on the day list with its contact and is not in `waitingTasks`; a task added after the standup is in the parts that `mark_channel_checked` returns; and a channel has `checkedToday` when it was checked today in Bogotá, including at 20:00, and does not have it the next morning, when the UTC date of the check is still today's.
- [X] T006 [P] [US1] In `tests/parity/daily-scenarios.ts`, add a scenario for both doors with one task due later and one that waits on a contact, and expect `nextDue` and `waitingTasks` from `standup` and from `mark_channel_checked`.
- [X] T007 [US1] Implement `nextDue` and `waitingTasks` in the new `src/core/daily/day-parts.ts`, from the same inputs as the day list plus the engagement's stage. Reuse `isOneLine` from `src/core/daily/blocks.ts` for the stages left out.
- [X] T008 [US1] In `src/core/daily/standup.ts`, compute the parts in `assemble`, and return them from `standup` and `dayListNow`. In `src/server/operations.ts`, add them to the result of `mark_channel_checked`, and to its description and the one of `standup`.
- [X] T009 [US1] Add `checkedToday` to the channel lines in `src/core/daily/blocks.ts`, from the date of `lastChecked` in the owner's time zone, and make `uncheckedOf` in `src/core/daily/standup.ts` use it, so there is one rule.
- [X] T010 [US1] Implement the two steps of T004 in `src/core/daily/shorten.ts`.
- [X] T011 [US1] In `tests/support/daily-fixtures.ts`, give each engagement of the worst standup one more task, with a 120-character title and no due date, that waits on its contact. In `tests/integration/daily/budget.test.ts`, expect the worst case within 30,000 characters with the 24 tasks of the day list, 5 in `nextDue`, 12 in `waitingTasks` and no alert, and the realistic case not shortened. Do not loosen any assertion.
- [X] T012 [US1] In `tests/unit/rules/served-process.test.ts` and `tests/integration/daily/served-process.test.ts`, write failing tests for the served format: `standup.md` has an "Answer" section after the 8 steps that names `dayList`, `nextDue`, `waitingTasks`, `waitingOn` and `checkedToday`, says to show no other alert, and ends with the next task. The cap stays at 1,800 characters. Then write that section in `skills/standup.md`, from the draft in the contract.

**Checkpoint**: The standup gives everything the format needs, except what was done today

---

## Phase 3: User Story 2 - "Status" shows the day so far (Priority: P1)

**Goal**: "Status" gives the same two parts from any session, with what was finished today at the top.

**Independent Test**: Close a task in one session, say "status" in a new one, and see the task struck through at the top.

- [X] T013 [P] [US2] In `tests/unit/work/state.test.ts`, write failing tests for `closedAt`: null on an open or dropped task, the time of `task_closed` on a closed one, and null again when the close is voided. Add `closedAt: null` to the task literals of `tests/unit/daily/{blocks,day-list,follow-up}.test.ts`.
- [X] T014 [P] [US2] In `tests/unit/daily/day-parts.test.ts` and `tests/integration/daily/day-parts.test.ts`, write failing tests for `doneToday`: tasks closed today in Bogotá, in the order they were closed; not those closed yesterday at 20:00, nor dropped ones, nor one whose close was voided, which is open again; those of an engagement closed today are included, and those of one marked `created_in_error` are not. Check that `read_subject` and `engagement_brief` do not show `closedAt`.
- [X] T015 [US2] Add `closedAt` to `TaskState` in `src/core/work/state.ts`, and leave it out of `OpenTask` in `src/core/crm/read.ts`.
- [X] T016 [US2] Implement `doneToday` in `src/core/daily/day-parts.ts`, and return it from `standup` and `mark_channel_checked`. It reads every engagement that was not created in error, closed ones included, without reading any state twice.
- [X] T017 [US2] In `tests/support/daily-fixtures.ts`, close 10 tasks with 120-character titles today in the worst standup, and expect the 10 in `tests/integration/daily/budget.test.ts`, still within 30,000 characters. Print the size and compare it with the plan's estimate.
- [X] T018 [US2] In the two served-process tests, write failing tests: `server-instructions.md` has a "status" trigger that names `standup` and says not to check the calendar or the channels again, and `standup.md` sends "status" straight to Answer and names `doneToday`. Then change `skills/server-instructions.md` and `skills/standup.md`, and add "status" to the description of `standup` in `src/server/operations.ts`.

**Checkpoint**: Both words work from any session. This could be merged on its own

---

## Phase 4: User Story 3 - Each rule lives in one place (Priority: P2)

**Goal**: The rule for new ideas is written once, and the agents find it.

**Independent Test**: Start from `AGENTS.md` with a new idea and reach one destination.

- [X] T019 [US3] In the "Scope" section of `docs/decisions.md`, add where a new idea goes, from ENG-216: the questions in order, where the first yes wins; ask the owner when nothing fits; and a yes says where the idea goes, not that it is approved. Name each place in words, with no path of the owner's Mac and no client data.
- [X] T020 [US3] In `AGENTS.md`, point to that rule in one line under "Read first".

The DEV instructions are the other half of this story. They change after the release, in T027.

**Checkpoint**: The rule is in one place

---

## Phase 5: Final checks

- [X] T021 [P] In "The day list" of `docs/decisions.md`, record the three parts and why the core computes them, why "status" has no tool of its own, that Next due replaces the list of alerts, and that recurring notes are the last thing shortened. The counts line does not change.
- [X] T022 [P] In `docs/roadmap.md`, add 019 to "Shipped".
- [X] T023 Run `pnpm check` and see it pass. Confirm that `git diff --stat main` shows no change under `migrations/` or to `src/core/events/shipped-event-types.json`.
- [X] T024 Try both words before the release: start a server of this branch on a free port with a temporary database and made-up data, connect a new session outside the DEV folder with no memory of the format, and compare its answers with FR-003 to FR-007. Include a task closed in another session. Stop only that server, and never the owner's.

---

## Phase 6: Release (each step waits for the owner's yes)

Outside `/speckit-implement`.

- [X] T025 Merge the pull request, then run `pnpm release` from a clean `main` soon after. A restore drill between the two needs `--reads-changed`.
- [X] T026 the owner reconnects DevOS in his host. Confirm that production lists 20 tools, `add_engagement` among them, and that "standup" and "status" give both parts from a session outside the DEV folder (SC-001, SC-002).
- [X] T027 [US3] Show the owner the reduced `CLAUDE.md` and `AGENTS.md` of the DEV folder, and apply it only with his yes. Remove the day list section and the guards that DevOS serves. Keep what the plan lists as not served. Compare the old text with the served one, line by line, so that no rule is lost (SC-004).

---

## Dependencies

- Phase 1 blocks the stories. US2 builds on US1: the same new files, the same Answer section and the same budget fixture. US3 is independent of both, except T027.
- T003 to T006 fail before T007 to T010 start. T011 comes after T010, because the worst case does not fit without the new steps.
- T007 to T009 run in order: T008 and T009 both edit `standup.ts`.
- T013 to T017 run in order, except the two marked [P].

**In parallel**: T003 to T006 (four test files), T013 and T014, T019 with any of US1 or US2, and T021 and T022. T019 and T021 edit the same file, so not those two.

## Implementation strategy

US1 is the MVP: the format from any session. US1 with US2 is the smallest merge worth a release, because the confirmed format has the done tasks at the top. The plan is one pull request with the three stories, and ENG-219 closes with T027.

## Notes

- Commit after each task or logical group, only when the owner has asked for commits.
- Stop at any checkpoint to check the story on its own.

## Phase 7: Convergence

- [X] T028 Before T025, in `tests/unit/rules/served-process.test.ts`, write a failing test that the "Next due" item of the Answer in `skills/standup.md` says what to show when `nextDue` is missing, then add it to that item: one line that says nothing is due later. The file stays within 1,800 characters. Per FR-005 and the edge case "With none, one line says so" (partial)

## Phase 8: Convergence

- [X] T029 Before T025, in `tests/unit/rules/served-process.test.ts`, write a failing test that step 5 of `skills/standup.md` also covers a standup in which no channel was marked, then change that step: if something was recorded and no `mark_channel_checked` call was made, call `standup` again before the Answer, so that both parts include it. The file stays within 1,800 characters. Per FR-009 (partial)

## Phase 9: Convergence

- [X] T030 Before T025, in `tests/unit/rules/served-process.test.ts`, write a failing test that the last paragraph of `skills/standup.md` says to clear `waitingOn` when a reply unblocks a task, then add it to that paragraph, next to the proposal of today as its due date. Without it, the core keeps a task that waits on a contact off the day list, even when it is due today. The file stays within 1,800 characters. Per the edge case "a client's reply unblocks one" (partial)
