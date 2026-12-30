---

description: "Task list for 015-correct-document-title"
---

# Tasks: Correct a document's title

**Input**: Design documents from `specs/015-correct-document-title/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/tools.md](contracts/tools.md), [quickstart.md](quickstart.md)

**Tests**: Required (Principle VII, TDD). Each failing test is written and seen red before the code that makes it pass. User Story 3 is the exception: its tests should pass at once, and T022 proves they can fail.

**Organization**: Tasks are grouped by user story, in the spec's priority order. Ticket: Linear ENG-212. Nothing is written to Linear without the owner's approval.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: Which user story this task belongs to (US1 to US3)

## Facts every task relies on

- **Commands**: `pnpm vitest run --config vitest.unit.config.ts <path>` for `tests/unit/`; `pnpm vitest run --config vitest.integration.config.ts <path>` for `tests/integration/` and `tests/parity/`; `pnpm typecheck`; `pnpm lint`; `pnpm check` for everything.
- **Never stop or restart a DevOS server that is already running.** Tests start their own.
- **The model to copy** is `task_changed` and `change_task`, file by file.
- **IDs**: `doc_<sequence>` of the `document_added` event.
- **Made-up data only** in tests and docs. The repository is going public.
- **Rejection shape**: `{ status: 'rejected', reason: 'invalid', field, rule }`. Tools name the input field (`documentId`); `append_events` names `events[n].data.documentId`.
- **Text checks run before `checkWork`**: the core trims and normalizes, then gives `empty` or `too_long: 120`. `checkWork` needs no text check.
- **Coverage rules**: `tests/unit/rules/` requires a parity step for every rule in `crmRules`, and accepted, retry, stale, invalid and limit steps for every intent tool. So the full check passes only after User Story 2.

---

## Phase 1: Setup

**Purpose**: a known-good starting point.

- [X] T001 Run `pnpm check` on branch `015-correct-document-title`, before any change to `src/` or `tests/`, and confirm it passes, so a later failure is this feature's.

---

## Phase 2: Foundational (the event type)

**Purpose**: `document_changed` exists, is a term, and has its limit. Every story needs it.

**⚠️ CRITICAL**: no user story can start until this phase is complete.

- [X] T002 In `GLOSSARY.md`, under **Document**, add after the sentence on `document_added` and before "DevOS holds the path and never the content.": "`document_changed` corrects its title; the path and the ID never change. A correction can be voided, a registration cannot." (FR-012)
- [X] T003 [P] In `tests/unit/rules/text-limits.test.ts`, add `document_changed` to `workTypes`, `documentId` to `idFields` and `'document_changed.title': 120` to `fr024`, and rename "the 10 work types are registered" to 11. See it fail.
- [X] T004 [P] In `tests/unit/rules/record-diff-006.test.ts`, add `document_changed` to `newTypes` and name spec 015 in the describe title. It stays green now, and T008 needs it.
- [X] T005 [P] In `tests/integration/work/limits.test.ts`, add `documentId` to `Setup`. In `setUp`, append `{ type: 'document_added', data: { path: 'proposal.md', title: 'Proposal' } }` as the last event of the `k-limits-link` write and return `doc_<its sequence>`. In the `data` map of `write`, add `document_changed: { documentId: setup.documentId, title: value }`. The cases come from `textLimits`, so the new one appears with T007.
- [X] T006 In `src/core/work/event-types.ts`, add after `document_added`: `{ name: 'document_changed', subjectKinds: onEngagement, fields: { documentId: text, title: text } }`. Both fields are required. Do not add it to `notVoidableTypes` in `src/core/crm/event-types.ts` (R5).
- [X] T007 In `src/core/work/limits.ts`, add `document_changed: { title: 120 }` after `document_added` ("trimmed; not empty; at most 120 characters").
- [X] T008 Run `node tooling/record-event-types.ts` to regenerate `src/core/events/shipped-event-types.json`. Confirm with `git diff` that it only adds `document_changed`. Never edit the file by hand.
- [X] T009 Run all of `tests/unit/rules/` and `tests/integration/work/limits.test.ts`, and see them pass, including `document_changed title at 120`.

**Checkpoint**: `append_events` accepts the event, but no read shows it and an unknown document is not rejected yet.

---

## Phase 3: User Story 1 - Correct the title of a registered document (Priority: P1) 🎯 MVP

**Goal**: one call to `change_document`, and the next brief shows the document once with the new title.

**Independent Test**: register a document, correct its title, read the brief: one entry, same ID and path, new title.

### Tests first

- [X] T010 [P] [US1] In `tests/unit/work/state.test.ts`, under "notes, documents and log entries", add a test: with two documents, two `document_changed` on the first leave it in first position with its ID, path and the latest title, and the second document unchanged. See it fail.
- [X] T011 [P] [US1] In `tests/unit/work/intents.test.ts`, add two tests and see them fail:
  - `buildChangeDocument({ ...base, documentId: 'doc_6', title: 'Proposal, sent' })` gives one `document_changed` with exactly `{ documentId: 'doc_6', title: 'Proposal, sent' }`.
  - `mapRejectedField('change_document', …)` maps `events[0].data.documentId` to `documentId` and `events[0].data.title` to `title`.
- [X] T012 [P] [US1] In `tests/integration/work/documents.test.ts`, extend `setUp` with a `correct(input)` helper that calls `change_document` with the current version and a new key, as `call` does for `add_document`. Add a describe "correct a document's title (spec 015)" and see its tests fail:
  - **US1-1**: the correction is accepted, `version` goes up by one, the result has the one `document_changed` and no `documentId` key.
  - **US1-2**: `readState` shows the document once with the same ID and path and the new title, and the `document` row still holds the registered title.
  - **US1-3**: after two corrections, the latest title shows.
  - **US1-4**: with two documents, correcting one leaves the other and the order unchanged.
- [X] T013 [P] [US1] In `tests/integration/daily/brief.test.ts`, add two tests and see them fail:
  - A corrected document appears exactly once in `documents`, with its ID, path and new title (SC-002).
  - With 25 documents, set up as in US7-3, correct the 1st and the 10th. The brief still lists 20 with `documentsLeftOut: 5`, the 1st is not in the list, and the 10th keeps its place with its new title.

### Implementation

- [X] T014 [US1] In `src/core/work/state.ts` `stepWork`, add the case `document_changed`: map over `work.documents` and replace `title` on the one whose `documentId` matches, in place. Never touch the `document` row (R2).
- [X] T015 [US1] In `src/core/work/intents.ts`, add `change_document: [...common, 'documentId', 'title']` to `intentInputs`, `change_document: ['']` to `fieldMaps`, an exported `buildChangeDocument` that builds one `document_changed` with `given(record, ['documentId', 'title'])`, and its entry in `builders`, each after `add_document`. Leave `createdBy` as it is.
- [X] T016 [US1] In `src/server/operations.ts`, add `intent('change_document', …)` right after `add_document`, with the description from [contracts/tools.md](contracts/tools.md) word for word and `intentSchema({ documentId: { type: 'string', pattern: idPattern }, title: { type: 'string' } }, ['documentId', 'title'])`.
- [X] T017 [US1] Update the lists the new tool and type change:
  - `tests/integration/server/counts.test.ts`: 24 tools (both places, and both test titles), 44 event types (both places, and the title), and "after spec 015" in the describe title.
  - `tests/unit/crm/input-schema.test.ts`: 44 event types.
  - `tests/integration/migrate-no-agent.test.ts`: `document_changed` in `shippedAfter0005`.
  - `tests/integration/crm/immutable-rows.test.ts`: `change_document` after `add_document` in the ordered list, and "the ten intent tools" in the test title.
- [X] T018 [US1] Run the files of T010 to T013 and T017, and see them pass.

**Checkpoint**: the ticket's need works end to end. Do not merge yet: an unknown document is still accepted with no effect.

---

## Phase 4: User Story 2 - A wrong correction changes nothing (Priority: P2)

**Goal**: every invalid correction is rejected with its field and rule, and nothing stored changes.

**Independent Test**: send each invalid correction and compare the store before and after.

### Tests first

- [X] T019 [US2] Write the rejection tests and see the `document_not_found` and `no_change` ones fail:
  - `tests/support/intent-cases.ts`: add `documentId` to `CaseIds`. In `setUpCase`, append a `document_added` (`proposal.md`, "Proposal") as the last event of the `-set` write and return its ID. After `add_document`, add `engagementCase('change_document', …)`: valid title "Proposal, sent"; other title "Something else"; limit title `long(121)`; and these invalid inputs:
    - `doc_404` with a title: `documentId`, `document_not_found`.
    - Title "Proposal", and "  Proposal  ": `title`, `no_change`.
    - Title "  ": `title`, `empty`.
    - No title: `title`, `missing`.
    - No document ID: `documentId`, `missing`.
    - An added `path`: `path`, `not_defined` (FR-007).
  - `tests/parity/intent-equivalence.test.ts`: add `change_document` to the list in "every intent operation has a case".
  - `tests/integration/crm/rejections-untouched.test.ts`: add the case `document_not_found`, a `document_changed` on `w.engagement` with `doc_404`.
  - `tests/integration/work/documents.test.ts`: a document of another engagement is `documentId`, `document_not_found`, with `crmStore.snapshot()` unchanged. The same write through `append_events` names `events[0].data.documentId`.
  - `tests/parity/work-scenarios.ts`, in `documentScenarios`: add "change_document keeps the write guarantees on both doors", with `folder: true` and key `k-wg-chdoc`. After `setUp`, `add_document` at version 5 gives `doc_6`. Then `guaranteeSteps` at version 6: valid "Proposal, sent", accepted `{ status: 'accepted', version: 7 }`, invalid `doc_999` as `document_not_found`, limit `long(121)` as `too_long: 120`. End with a `read` that shows `doc_6` with the new title.

### Implementation

- [X] T020 [US2] Add the rule. In `src/core/work/rules.ts`, add `'document_not_found'` to `WorkRule` and a `document_changed` case to `checkWork`: find the document in `view.documents` by `documentId`; if there is none, reject `documentId` with `document_not_found`; if its title equals `data.title`, reject `title` with `no_change`. Check neither the file nor the folder (FR-008). In `src/core/crm/rules.ts`, add `'document_not_found'` to `crmRules` after `'already_retired'`.
- [X] T021 [US2] Run the files of T019, `tests/integration/work/guarantees.test.ts`, `tests/unit/rules/` and all of `tests/parity/`, and see them pass. `guarantees.test.ts` covers stale, retry, key conflict, the closed engagement and the engagement created in error (FR-009).

**Checkpoint**: the correction is as safe as every other write. US1 and US2 can merge together.

---

## Phase 5: User Story 3 - The history keeps every title (Priority: P3)

**Goal**: every title can be read in the events, and voiding a correction brings back the title before it.

**Independent Test**: correct a title, read the events, void the correction, read the state again.

- [X] T022 [US3] In `tests/integration/work/documents.test.ts`, add these tests. They should pass with no new code (R5); if one fails, fix the fold and not the test.
  - **US3-1**: the engagement's events hold `document_added` with the first title, unchanged, and a later `document_changed`.
  - **US3-2**: voiding the correction shows the registered title, and the voided event is still read, with its `voidedBy`.
  - **US3-3**: with a correction in place, voiding `document_added` is still `events[0].voids`, `creation_not_voidable`.
  - **Two corrections**: voiding the older one keeps the newer title; voiding the newer one instead shows the older one's title.
  - Then prove they bite: add `document_changed` to `notVoidableTypes` in `src/core/crm/event-types.ts`, see the void tests fail, and undo that edit.

**Checkpoint**: all three stories work.

---

## Phase 6: Polish & Cross-Cutting Concerns

- [X] T023 In `tests/integration/work/documents.test.ts`, add the remaining edge cases of the spec: the title is corrected after the file is deleted, and after the folder changes; two documents with the same path are corrected each by its own ID, and may end with equal titles.
- [X] T024 [P] In `docs/decisions.md`, set the counts line to 24 MCP tools, and add under "Work model" that a document's title can be corrected and its path cannot, with the reason.
- [X] T025 [P] In `docs/roadmap.md`, move 015 from "Now" to "Shipped", and 016 too, which is merged.
- [X] T026 Run `pnpm check` and see it pass. Run `git diff --stat main` and confirm there is no change under the migrations and none to the `document` table.
- [X] T027 Do the by-hand steps 1 to 7 of [quickstart.md](quickstart.md) on a development server started for this, with a new data folder and a free port. Stop only that server afterwards.
- [X] T028 Mark the done tasks `[X]` in `specs/015-correct-document-title/tasks.md`. When the owner asks for the pull request, its body starts with "Closes ENG-212."

---

## Phase 7: After the merge (each step waits for the owner's approval)

These follow "After the merge" in [quickstart.md](quickstart.md). They are outside `/speckit-implement`.

- [X] T029 Read `/status` in production and confirm its commit is on `main` (research R7). If it is not, stop: the release would remove code that production runs. Otherwise ask the owner, then run `pnpm release` (`tooling/release.ts`) from a clean `main`. It takes the backup.
- [X] T030 Read the brief of `eng_177` and propose a title for `doc_2305`. Once the owner approves the text, call `change_document` with the version just read, then read the brief and confirm `doc_2305` appears once with that title (SC-005). Record the result in `specs/015-correct-document-title/tasks.md` by marking this task, with no client data.

---

## Dependencies & Execution Order

- **Phase 1 → Phase 2 → US1 → US2 → US3 → Polish → After the merge.**
- **Phase 2**: T002 before T006 (a type must be a GLOSSARY term). T003 to T005 before T006 and T007. T008 after T006.
- **US1** needs the event type. T014 to T016 come after their failing tests.
- **US2** needs the tool from US1, because its tests call `change_document`.
- **US3** needs US1 only. It edits `documents.test.ts`, as T012, T019 and T023 do, so those four run in order.
- **T024 and T025** can be written any time after Phase 2.

## Parallel Opportunities

- T003, T004 and T005: three test files.
- T010, T011, T012 and T013: the four failing tests of US1, in four files.
- T024 and T025: two docs.

### Parallel example for User Story 1

```text
Task: "T010 [P] [US1] The fold test in tests/unit/work/state.test.ts"
Task: "T011 [P] [US1] The builder tests in tests/unit/work/intents.test.ts"
Task: "T012 [P] [US1] The correction tests in tests/integration/work/documents.test.ts"
Task: "T013 [P] [US1] The brief tests in tests/integration/daily/brief.test.ts"
```

US2 and US3 have no parallel tasks: each is one set of tests and at most one change.

## Implementation Strategy

### MVP first

1. T001 to T009: the baseline and the event type.
2. T010 to T018: the correction works and the brief shows it.
3. **Stop and validate** with US1's independent test.

US1 is the smallest thing to demonstrate, not to release. The smallest safe merge is US1 with US2, because the unknown-document rule and the coverage the check demands arrive in US2.

### Incremental delivery

1. US1: the correction.
2. US2: the rejections and the guarantees on both doors.
3. US3: proof of the history and the voids.
4. Polish, one pull request, then the release and `doc_2305`.
