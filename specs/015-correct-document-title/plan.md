# Implementation Plan: Correct a document's title

**Branch**: `015-correct-document-title` | **Date**: 2026-12-23 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/015-correct-document-title/spec.md` (Linear ENG-212)

## Summary

A new engagement event, `document_changed`, carries a document's ID and its new title (R1). The fold replaces the title in the engagement's computed state, so the brief and `read_subject` show it with no change to either read (R2). The `document` row keeps the registered title, as a `task` row does (R2). A new intent tool, `change_document`, writes the event through the one validated write path (R3). One new rule, `document_not_found`, covers an unknown document (R4). Voiding a correction already works through the fold, and `document_added` stays not voidable (R5).

No migration, table or enum.

## Technical Context

**Language/Version**: TypeScript 6 on Node ≥ 26 (type stripping, `.ts` imports)

**Primary Dependencies**: none new. Existing: better-sqlite3, `@modelcontextprotocol/server`, vitest

**Storage**: SQLite, one file, owner process only. No migration: `event.event_type` is free text, and the types are a registry in code

**Testing**: vitest: unit tests for the fold and the intent builder; integration tests for the rules, reads, voids and guarantees; parity on both doors; `pnpm check` for the whole project

**Target Platform**: Fly.io Machine in production; the Mac for development. MCP and HTTP doors

**Project Type**: single project: core library, server, CLI

**Performance Goals**: no new read. The existing latency tests for reads and the standup pass unchanged

**Constraints**: append-only; one write path; exact IDs; title at most 120 characters; the brief stays within its 15,000 characters

**Scale/Scope**: tens of documents per engagement and a few corrections a month. 8 files in `src/` (one is the generated record), GLOSSARY, 2 docs, and tests

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| # | Gate | Result |
|---|---|---|
| 1 | Scope (I) | **Pass.** A document belongs to an engagement, and the engagement brief is part of the daily flow. |
| 2 | Language (II) | **Pass.** `document_changed` enters `GLOSSARY.md` under Document in the same change. The tool's noun, `document`, is already a term. |
| 3 | Append-only (III) | **Pass.** One new event type. The `document` row and `document_added` never change. A mistaken correction is voided by reference. No update or delete path. |
| 4 | Locality (IV) | **Pass.** The operation goes through the owner process, on both doors, from the one operation list. No new data at rest and no change to authentication. |
| 5 | Complexity (V) | **Pass, justified in R3.** Tables 10 → 10. Enums 6 → 6. MCP tools 23 → 24 (`change_document`). Event types 43 → 44 (`document_changed`). Migrations 9 → 9. |
| 6 | Writes and reads (VI) | **Pass.** The correction cites the engagement's version, uses exact IDs, and is limited to 120 characters by the core. No read grows. |
| 7 | Tests (VII) | **Pass.** Written first: stale write, idempotency, invalid input leaves the store untouched, title over its limit. The standup budget test runs unchanged. |

**Re-check after Phase 1**: all gates still pass. The design added nothing to the counts.

## Project Structure

### Documentation (this feature)

```text
specs/015-correct-document-title/
├── spec.md
├── plan.md              # this file
├── research.md          # R1–R7
├── data-model.md        # event, rules, computed state
├── quickstart.md        # validation guide and the release step for doc_2305
├── contracts/
│   └── tools.md         # change_document and document_changed
├── checklists/
│   └── requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
GLOSSARY.md                          # Document: document_changed
docs/decisions.md, docs/roadmap.md   # the counts line and the decision; the shipped list

src/core/work/
├── event-types.ts                   # document_changed
├── limits.ts                        # document_changed.title: 120
├── rules.ts                         # document_not_found, no_change
├── state.ts                         # the fold replaces the title
└── intents.ts                       # buildChangeDocument, its inputs and field map
src/core/crm/rules.ts                # document_not_found in crmRules
src/core/events/shipped-event-types.json   # regenerated with tooling/record-event-types.ts
src/server/operations.ts             # the change_document operation

tests/unit/work/                     # state.test.ts, intents.test.ts
tests/unit/rules/                    # text-limits and record-diff-006 lists
tests/integration/work/documents.test.ts           # corrections, voids, edge cases
tests/integration/work/limits.test.ts              # the title at and over 120
tests/integration/daily/brief.test.ts              # the brief shows the title once
tests/integration/crm/rejections-untouched.test.ts # document_not_found
tests/integration/crm/immutable-rows.test.ts       # the ordered list of operations
tests/integration/server/counts.test.ts            # 24 tools, 44 event types
tests/support/intent-cases.ts                      # a document in the setup; the change_document case
tests/parity/                                      # work-scenarios.ts, intent-equivalence.test.ts
```

**Structure Decision**: the existing single-project layout. The change follows `task_changed` and `change_task` file by file, in `src/core/work/`.

## Order of work (for /speckit-tasks)

1. GLOSSARY: `document_changed` under Document.
2. Red: the `change_document` case in `intent-cases.ts`, which drives the stale, idempotency, invalid-input and limit tests; the User Story 1 test in `documents.test.ts`.
3. The event type, its limit and the regenerated record; the test lists that name types, ID fields and limits.
4. The rule and the fold. Then the intent builder and the operation. Green for step 2.
5. User Story 2: each rejection, with the store untouched.
6. User Story 3: void a correction, void the older of two, and the void of `document_added` still rejected. These should pass without new code; if one fails, the fold is wrong.
7. Edge cases: missing file, changed folder, closed engagement, engagement created in error, two documents with one path, a document older than the brief's 20.
8. Parity scenario, counts, `docs/decisions.md` and `docs/roadmap.md`.
9. `pnpm check`. The PR body starts with "Closes ENG-212."
10. After the merge: the release, then `doc_2305` with a title the owner approves ([quickstart.md](quickstart.md)).

## Complexity Tracking

No gate fails.
