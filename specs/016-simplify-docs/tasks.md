# Tasks: Simplify the Docs and Make Spec Kit Light

**Input**: [plan.md](plan.md) and [spec.md](spec.md)

**Tests**: No behavior changes, so no new test is written. The private-data search and the final checks prove the result, and the existing tests must keep passing.

**Format**: `[ID] [P?] [Story] Description`. **[P]** means that the task can run at the same time as the others in its phase. **[Story]** is the user story it serves.

**Rules for every task**

- Never change `src/`, `migrations/` or `skills/`. If private data turns up there, stop and ask the owner.
- Never write a real name or amount in a file, a commit message or a reply. Say the file and the line.
- Move what is still in force first, delete after.
- Commit after each task or group of [P] tasks. Do not push without the owner's yes.

---

## Phase 1: Setup

- [X] T001 Tag the current `main` on the Mac: `git tag docs-before-cleanup main`. Confirm with `git ls-remote --tags origin` that the tag is not on GitHub
- [X] T002 Write the private-data search in the session's scratch folder, outside the repository. It opens the latest file in `~/DevOS-backups` read-only and takes from it the organization, contact and engagement names, the parts of names of 4 letters or more, and the amounts and totals of spends and payments. It searches the tracked files for them, for `/Users/` followed by the owner's user name, and prints only file, line and kind of match. It must finish in under a minute
- [X] T003 Prove the search before trusting it: its first run must find the example in the "Engagement type" entry of `GLOSSARY.md`, the totals in `tests/unit/money/amounts.test.ts` and in `specs/009-acquisition-cost-roi/`, and the path of the Mac in the `tasks.md` of specs 001 to 007

---

## Phase 2: Foundational

**Purpose**: the decisions need a home before any old file goes. Blocks phases 3 and 4.

- [X] T004 Rewrite `docs/decisions.md` by topic, with one or two lines per decision: what was decided and why. Read each ADR in force in full: 0001, 0002, 0004, 0005, 0008, 0009, 0011, 0012, 0013, 0015 to 0022. Where one was superseded in part, keep only the part in force. Keep the numbers of 0017 and 0020 and drop the others. Add the rule that orders the day list, from `docs/roadmap.md`, and the current counts, once: 10 tables, 6 enums, 23 MCP tools (check them against the code). Keep it under 2,000 words
- [X] T005 Check `docs/decisions.md` against the 17 ADRs, one by one: every decision in force is there, and nothing superseded is stated as current

**Checkpoint**: the ADRs can go without losing a decision.

---

## Phase 3: User Story 1 - No client data in the current files (P1) 🎯 MVP

**Goal**: the current files can be made public.

**Independent Test**: the private-data search finds nothing in the tracked files, or only matches that the owner has reviewed.

- [X] T006 [P] [US1] Replace the real client in the "Engagement type" entry of `GLOSSARY.md` with a neutral example. Change nothing else in the entry
- [X] T007 [P] [US1] Replace the real totals in `tests/unit/money/amounts.test.ts`, and the results computed from them, with made-up values. Keep what each case proves: a large value, rounding to cents, and one decimal in the ROI. Run `node_modules/.bin/vitest run --config vitest.unit.config.ts tests/unit/money/amounts.test.ts`

**For each old spec, T008 to T020**: read the whole folder. Move any decision still in force to `docs/decisions.md`. Rewrite `spec.md` with this shape: a status line ("History: shipped, may be out of date"), what was built, why, the main rules, and what changed it later. Keep the original FR or SC number of each rule that stays. Check the facts against `GLOSSARY.md`, `migrations/` and the code. Then remove every other file in the folder. Up to 1,000 words, with no private data and no link to a removed file. One commit per spec.

- [X] T008 [US1] Summarize `specs/001-foundation-harness/`
- [X] T009 [US1] Summarize `specs/002-event-store/`
- [X] T010 [US1] Summarize `specs/003-http-mcp-doors/`. Keep its FR-011 if it is the one that `src/server/mcp-door.ts` cites
- [X] T011 [US1] Summarize `specs/004-crm-entities/`
- [X] T012 [US1] Summarize `specs/005-work-model/`
- [X] T013 [US1] Summarize `specs/006-reads-served-process/`
- [X] T014 [US1] Summarize `specs/007-import-backup-cutover/`. Include the result of the trial week from `docs/roadmap.md` in one line, and review the partial name match found there
- [X] T015 [US1] Summarize `specs/008-import-check-channels/`
- [X] T016 [US1] Summarize `specs/009-acquisition-cost-roi/`. Its real totals must not survive in any form, including the ROI computed from them
- [X] T017 [US1] Summarize `specs/010-leads-touches/`
- [X] T018 [US1] Summarize `specs/011-production-on-fly/`. Include the finished move to Fly in one line
- [X] T019 [US1] Summarize `specs/012-ci-pull-requests/`
- [X] T020 [US1] Summarize `specs/013-isolate-test-server/`
- [X] T021 [US1] Run the private-data search on all tracked files. Fix each real match. Show the owner, by file and line, any match that looks like a coincidence, and wait for his answer

**Checkpoint**: the current files hold no private data. The git history still does (ENG-142).

---

## Phase 4: User Story 2 - A short set of docs, each with one job (P2)

**Goal**: rules, decisions, production steps and plan are in one place each, and the work is in Linear.

**Independent Test**: start from `AGENTS.md` and reach the rules, the decisions, the production steps, the roadmap and the tracker, with no broken link.

- [X] T022 [P] [US2] Rewrite `.specify/memory/constitution.md` as version 5.0.0 on one page, about 600 words. Keep the seven principles, the non-negotiable tests, the length limits, the three guards, the privacy limits and the NDA rule. New decisions go in `docs/decisions.md`, with no ADRs. The seven gates become one line per principle in each plan. Drop the Sync Impact Report. Compare it with 4.0.0 rule by rule
- [X] T023 [P] [US2] Edit `docs/production.md`: remove "Move" and the links to ADRs and to spec 011. Add a short section with what still applies from `docs/development.md`: what protects `main`, the check on GitHub and what to do when it fails only there. Leave the text of "## Rollback" exactly as it is
- [X] T024 [P] [US2] Rewrite `docs/roadmap.md` in under 500 words: the goal in two lines, a table of shipped specs (001 to 013) with one line each, what is being built now (016, with 014 and 015 paused), and what is later
- [X] T025 [US2] Rewrite `AGENTS.md` on one page: what DevOS is, what to read first, that the work is in the Linear project DevOS (team ENG), how work is done with light Spec Kit, that a finished spec is history and not a current rule, and that no client data enters the repository. Make `CLAUDE.md` the single line `@AGENTS.md`
- [X] T026 [US2] Remove `docs/adr/`, `docs/agents/` and `docs/development.md`
- [X] T027 [US2] Fix the citations of removed files: the 2 comments in `.github/workflows/check.yml`, and the 25 lines in 22 files that `git grep -nE 'contracts/[a-z-]+\.md|data-model\.md|quickstart|research R[0-9]+|plan\.md|tasks\.md' -- tests` finds. Change only titles and comments, never an assertion or test data
- [X] T028 [US2] Check every link and path in the docs that remain. `git grep -nE 'docs/(adr|agents|development)' -- ':!specs/016-simplify-docs'` finds nothing, every relative Markdown link opens a file, and every ADR number cited in `src/` or `tests/` is in `docs/decisions.md`

**Checkpoint**: a new session finds everything from `AGENTS.md`.

---

## Phase 5: User Story 3 - The next feature starts light (P3)

**Goal**: Spec Kit gives short templates.

**Independent Test**: resolve each template and confirm that it is the light one.

- [X] T029 [P] [US3] Replace `.specify/templates/spec-template.md` with Vale's. Adapt "Why now" and the examples to DevOS: The owner's daily client work, no stores and no selling
- [X] T030 [P] [US3] Replace `.specify/templates/plan-template.md` with Vale's. Adapt the stack, the seven principles (I to VII) and the counts of tables, enums and MCP tools before and after
- [X] T031 [P] [US3] Replace `.specify/templates/tasks-template.md` with Vale's. Change the undo test to DevOS's non-negotiable tests, and keep the task that updates `docs/roadmap.md` before the pull request
- [X] T032 [US3] Run `.specify/scripts/bash/resolve-template.sh` for `spec-template`, `plan-template` and `tasks-template`. Each one returns the light version, and `git grep -niE 'vale|shopify|store' -- .specify/templates` finds nothing about Vale

---

## Phase 6: Final checks

- [X] T033 Measure the size. The Markdown outside `specs/`, `.specify/` and `.claude/skills/speckit-*` is under 10,000 words. Specs 001 to 013 are under 13,000 in total, and none is over 1,000
- [X] T034 Confirm what must not change: `git diff --stat main -- src migrations skills` is empty, and the "## Rollback" section of `docs/production.md` is the same, byte for byte, as in `docs-before-cleanup`
- [X] T035 Run the private-data search again on the final files
- [X] T036 Run the full `pnpm check` on a clean, committed tree. It must pass before `main` can take the merge
- [X] T037 Confirm again with `git ls-remote --tags origin` that `docs-before-cleanup` is not on GitHub. Report the results to the owner and ask before pushing the branch or opening the pull request

---

## Dependencies

- **Phase 1** comes first. T003 needs T002.
- **Phase 2** needs T001, and blocks phases 3 and 4, because summaries add to `docs/decisions.md` and the ADRs go only after T005.
- **US1 (phase 3)**: T006 and T007 can run at any time after T003. T008 to T020 run one after another, because each may edit `docs/decisions.md`. T021 closes the phase.
- **US2 (phase 4)**: T022 to T024 can run together. T025 needs them. T026 needs T005, T022 and T023. T027 and T028 come last.
- **US3 (phase 5)**: depends only on phase 1. T030 reads better after T022.
- **Phase 6** needs everything.

## Parallel example

T006 and T007 touch different files, so they can run together. The same is true for T022, T023 and T024, and for T029, T030 and T031.

## Implementation strategy

1. **MVP**: phases 1 to 3. The current files are clean, and most of the text is gone.
2. Then phase 4, and then phase 5. Each one leaves the repository working.
3. The owner can stop and review at any checkpoint. The 13 summaries are the part that most needs his eyes.
