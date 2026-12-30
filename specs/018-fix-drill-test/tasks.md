# Tasks: The restore drill test no longer fails at random

**Input**: Design documents from `specs/018-fix-drill-test/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: Required for behavior (constitution, VII): write them first and see them fail. None of the five non-negotiable tests is touched.

**Organization**: Tasks are grouped by user story. There is no setup phase, because nothing is shared or installed first.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: The user story the task belongs to (US1, US2)

To run the file alone: `pnpm exec vitest run --config vitest.integration.config.ts tests/integration/import/drill.test.ts`

---

## Phase 1: User Story 1 - The check fails only for a real reason (Priority: P1) 🎯 MVP

**Goal**: Drills of other tests do not change the result of this file.

**Independent Test**: Drill folders appear and disappear in the shared temporary folder during a drill, and the file passes.

- [X] T001 [US1] In `tests/integration/import/drill.test.ts`, write the interference test with today's `drillFolders()` before and after. Put one `devos-drill-*` folder in `tmpdir()` and list the folders. Start a drill with a broken backup and, before awaiting it, create a second `devos-drill-*` folder and remove the first. Then await the drill, expect code 1, and compare the folders. Remove both folders in a `finally`. See it fail on that comparison. If it passes, stop and tell the owner: the cause is another one.
- [X] T002 [US1] In the same file, add a local helper that takes a backup and the live server's environment. It creates a folder with `tempFolder()` from `tests/support/import-setup.ts`, runs the drill through `runCli` with `TMPDIR` set to that folder, expects `readdirSync` of the folder to equal `[]`, and returns the run. Use it for every drill in the file, the interference test included, and delete `drillFolders()` and each `leftBefore`. Keep every other assertion word for word, with no retry or longer wait. See T001 pass.

**Checkpoint**: The file passes, whatever other drills do

---

## Phase 2: User Story 2 - A drill that leaves its folder behind is still caught (Priority: P1)

**Goal**: The new way of looking for leftovers proves as much as the old one.

**Independent Test**: Turn off the drill's cleanup and see the file fail.

- [X] T003 [US2] In `tests/integration/import/drill.test.ts`, add the test that proves the drill uses the folder it is given: with a broken backup and a `TMPDIR` that does not exist inside a `tempFolder()`, called through `runCli` directly, it exits 1 and its error names that path. It passes at once, because the drill already honors `TMPDIR`. To see that it can fail, run it once with a `TMPDIR` that exists.
- [X] T004 [US2] Check SC-002 by hand: comment out `rmSync(dir, …)` in the `finally` of `src/cli/drill.ts`, run the file, and see both the good backup test and the broken backup test fail on the empty folder. Restore the line, and confirm that `git diff src/` is empty.

**Checkpoint**: A leftover folder is caught, after a good backup and after a broken one

---

## Phase 3: Final checks

- [X] T005 Check SC-001 by hand: run `tests/integration/import/drill.test.ts` 20 times while a shell loop creates and removes its own `devos-drill-noise-*` folders in the shared temporary folder. It must pass 20 times. Stop the loop and remove its folders.
- [X] T006 [P] In `docs/roadmap.md`, add 018 to "Shipped": "A restore drill test that other tests cannot make fail".
- [X] T007 Run `pnpm check` and see it pass. Confirm that `git diff --stat main` shows no change under `src/`, `tests/support/` or the Vitest configuration, so the test files still run in parallel.

---

## Dependencies

- T001 comes before T002: it must fail for the right reason first.
- T003 and T004 need the helper of T002.
- T005 and T007 come last. T006 is the only task in another file, so it can run at any time.

## Implementation strategy

US1 alone stops the random failure, but it is merged with US2, which proves that the test still catches a leftover folder. It is one pull request. No release is needed, because only tests and documents change.

## Notes

- Commit only when the owner has asked for it.
- Push, pull request and merge wait for the owner's yes.
