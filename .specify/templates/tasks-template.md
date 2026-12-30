---

description: "Task list template for feature implementation"
---

# Tasks: [FEATURE NAME]

**Input**: Design documents from `/specs/[###-feature-name]/`

**Prerequisites**: plan.md and spec.md (required); research.md, data-model.md and contracts/ only if the plan asked for them

**Tests**: Required for behavior (constitution, VII): write them first and see them fail. When the feature touches one, include its non-negotiable test: stale write rejected, idempotent retry, invalid input stores nothing, text over its limit rejected, standup within its budget. Keep the list short: one task per meaningful step, not per file.

**Organization**: Tasks are grouped by user story, so each story can be built and tested on its own.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: The user story the task belongs to (US1, US2, US3)
- Include exact file paths in descriptions

<!--
  The tasks below are SAMPLES. /speckit-tasks MUST replace them with real tasks
  from spec.md and plan.md, and remove any phase that the feature does not need.
-->

## Phase 1: Setup and shared work

**Purpose**: What every story needs first: migration, glossary terms, decisions

- [ ] T001 Add the new terms to `GLOSSARY.md` and the decision to `docs/decisions.md`
- [ ] T002 Add the migration in `migrations/[NNNN_name].sql`, with its test

**Checkpoint**: The stories can start

---

## Phase 2: User Story 1 - [Title] (Priority: P1) 🎯 MVP

**Goal**: [What this story delivers]

**Independent Test**: [How to prove it works on its own]

- [ ] T003 [P] [US1] Failing test for [behavior] in `tests/integration/[area]/[name].test.ts`
- [ ] T004 [P] [US1] Failing test for [rule] in `tests/unit/[area]/[name].test.ts`
- [ ] T005 [US1] Implement [behavior] in `src/core/[area]/[file].ts`
- [ ] T006 [US1] Expose it as an operation in `src/server/operations.ts`, with its parity scenario

**Checkpoint**: Story 1 works and is tested on its own

---

[One phase per further story, in the same shape]

---

## Phase N: Final checks

- [ ] TXXX Update the counts in `docs/decisions.md`, if a table, enum or MCP tool was added
- [ ] TXXX Update `docs/roadmap.md` in this same branch, before opening the pull request. Never leave it for after the merge
- [ ] TXXX Run the full `pnpm check` on a clean, committed tree

---

## Dependencies

- Phase 1 blocks every story. Stories then run in priority order, or in parallel when they touch different files.
- In a story, the tests come first and must fail before the code.
- [Only the dependencies that are not obvious]

## Notes

- Commit after each task or logical group.
- Stop at any checkpoint to check the story on its own.
