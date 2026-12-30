# Tasks: English is the default language of DevOS

**Input**: Design documents from `specs/020-serve-english/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md)

**Tests**: Required for behavior (constitution, VII): write them first and see them fail. The feature touches none of the five non-negotiable tests.

**Organization**: Tasks are grouped by user story. `pnpm check --fast` passes at the end of each phase.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: The user story the task belongs to (US1, US2, US3)

---

## Phase 1: Shared work

- [X] T001 Run `pnpm check` on the branch before any change. If it fails, stop and tell the owner.
- [X] T002 In `.specify/memory/constitution.md`, replace the end of Principle II, "Names are in English. The owner's notes are in Spanish and client-facing text in English.", with "Names, the owner's records and client-facing text are in English. A record stored in Spanish stays as it is." Set the version to 6.0.0 and "Last Amended" to the day of the edit. The owner approved this wording and version on 2026-12-27. Change nothing else.

**Checkpoint**: The rule is in force before the text that follows it

---

## Phase 2: User Story 1 - the owner is answered in English from any host (Priority: P1) 🎯 MVP

**Goal**: The server instructions tell every host to talk to the owner in English.

**Independent Test**: Say "standup" and "status" in a host without the owner's global rule, and read the language of the answers.

- [X] T003 [US1] In `tests/unit/rules/served-process.test.ts`, write failing tests for the "Language" section of `skills/server-instructions.md`: it says to talk to the owner in English even when he writes in Spanish, to use Spanish only when he asks and only in that session, and to write client-facing text in English. No file in `skills/` has "Talk to the owner in Spanish". Prove that the rule bites with a seeded copy that has the old line. Remove `Spanish` from `instructionPhrases`, because the new test is stricter.
- [X] T004 [US1] In `skills/server-instructions.md`, replace "Talk to the owner in Spanish." with the first line of the plan's Language section, and keep the client-facing line. Change no trigger and no guard.

**Checkpoint**: The conversation rule is served

---

## Phase 3: User Story 2 - New records are in English (Priority: P1)

**Goal**: Every new record is in English, and what is stored is shown and reused as it is.

**Independent Test**: On a development server with made-up data, give the host news in Spanish, close a task and add a note, then read the records back.

- [X] T005 [US2] In `tests/unit/rules/served-process.test.ts`, write failing tests that the "Language" section says to write every record in English whatever the language of the conversation or the source, to keep names and quotes in their language, to show stored text without translating it, and to reuse a service line, source or channel name exactly as it is stored.
- [X] T006 [US2] Add the second and third lines of the plan's Language section to `skills/server-instructions.md`.
- [X] T007 [P] [US2] In `GLOSSARY.md`, change the example of a source from `referido de X` to `referral from X`.

**Checkpoint**: The served text is complete. US1 and US2 could be released on their own

---

## Phase 4: User Story 3 - The commands and the sign-in pages are in English (Priority: P2)

**Goal**: Every message the owner reads outside a host is in English, and none can go back to Spanish unnoticed.

**Independent Test**: Run each command through its success and failure cases, open each sign-in page, and find no Spanish.

- [X] T008 [US3] Create `tests/unit/rules/english-messages.test.ts`. It parses each `.ts` file of `src/` and `tooling/` with `typescript`, and reports the file and text of each string or template part that has a Spanish letter (`áéíóúñ¿¡`) or a word from a short Spanish list. Leave `con` out of the list, because it is the prefix of a contact ID. The exceptions are listed by file and exact text: the import's log entry in `src/cli/manifest.ts`, the frozen line and its pattern in `src/cli/freeze.ts`, the title `Seguimiento a ` in `src/cli/check.ts`, and the prompt description with `bitácoras` in `src/server/mcp-door.ts`. An exception that no longer matches any text fails too. Prove that the rule bites with a made-up Spanish message, with and without accents. See the scan of the real files fail.
- [X] T009 [P] [US3] Change the messages expected by the tests to English, and see them fail: `tests/unit/cli/{check,http-client}.test.ts`, `tests/unit/tooling/release-checkout.test.ts`, `tests/integration/shell-isolation.test.ts`, `tests/integration/cli/{check-paths,drill-remote,pull-backup}.test.ts`, `tests/integration/import/{archive,drill,freeze,replay}.test.ts` and `tests/integration/server/auth/rejections.test.ts`, and any other that expects one. Test names that say "in Spanish" change too. Keep every assertion on exit codes and stored data. Do not touch the made-up data, or the tests that Spanish text comes back exactly.
- [X] T010 [US3] Translate the messages, the usage text and the errors of `src/cli/{main,restore,drill,pull-backup,check-paths,history,receipt}.ts`. The drill prints `same` where it printed `igual`. Command names, flags, exit codes and rule names such as `not_found` do not change.
- [X] T011 [US3] Translate the messages of `src/cli/{import,freeze,check}.ts`, with the whole report of `import --check`. Do not touch `originText` in `src/cli/manifest.ts` or the frozen line in `src/cli/freeze.ts`. In `src/cli/check.ts`, mark a follow-up task as `[follow-up]` when its title starts with "Follow up with " or "Seguimiento a ", with a test for each in `tests/unit/cli/check.test.ts`.
- [X] T012 [P] [US3] Translate the messages of `tooling/release.ts`, with the rollback text it prints when it cannot read `docs/production.md`. The six steps and the `[n/6]` format do not change.
- [X] T013 [P] [US3] In `src/server/auth/oauth-routes.ts`, translate the pages, set `lang="en"`, and name a client without a name "unnamed client". In `tests/integration/server/auth/`, test that the connect, invalid-request and access-denied pages are in English.
- [X] T014 [US3] In `tests/unit/rules/served-process.test.ts`, write a failing test that `skills/cutover.md` does not ask for Spanish, titles a follow-up "Follow up with <contact>", and waits for the drill to print `same`. Then change those three places in `skills/cutover.md`, within its cap of 3,500 characters. The names of the ficha's fields stay.
- [X] T015 [US3] Read every text that `git diff main -- src tooling` changes, and every string the scan does not flag in `src/cli/`, `tooling/release.ts` and `src/server/auth/oauth-routes.ts`. Correct any Spanish left, and add its word to the list in `tests/unit/rules/english-messages.test.ts`.

**Checkpoint**: No command and no page has a Spanish message

---

## Phase 5: Final checks

- [X] T016 [P] In "The served process" of `docs/decisions.md`, record that English is the default language of the platform and why; that Spanish in a session is a request and not a setting; that stored text, sources and service lines are not translated, and why; that the core does not check the language; and the two texts that stay in Spanish. The counts line does not change.
- [X] T017 [P] In `docs/production.md`, quote the new messages of `pull-backup` and `pnpm release`, from the code.
- [X] T018 [P] In `docs/roadmap.md`, add 020 to "Shipped".
- [X] T019 Run `pnpm check` and see it pass. Confirm that `git diff --stat main` shows no change to `migrations/`, `skills/standup.md` or `src/core/`.
- [X] T020 Start a server of this branch on a free port, with a temporary database and made-up data that has one task with a Spanish title and one Spanish source. From a session without the global rule, try "standup", "status", a message in Spanish, a record from news in Spanish, and a request for Spanish. Compare with US1 and US2. Stop only that server, and never the owner's.

---

## Phase 6: Release (each step waits for the owner's yes)

Outside `/speckit-implement`.

- [ ] T021 Merge the pull request, then run `pnpm release` from a clean `main`. It needs no `--reads-changed`.
- [ ] T022 the owner reconnects DevOS in each host. Confirm that a new session is served the new Language section and has `add_engagement`, which older instructions lacked.
- [ ] T023 In the Claude app, confirm that "standup" and "status" are answered in English (SC-001) and that the next real record is in English (SC-002). Then close ENG-224.

---

## Dependencies

- T001 and T002 come first. T002 needs no more approval.
- US2 follows US1, because both edit the same section and the same test file. US3 is independent of both, except T014, which edits that test file too.
- T008 and T009 fail before T010 to T013 start. T010 and T011 share the messages of `src/cli/`, so they run in order. T015 comes after T010 to T014.
- T017 comes after T010 and T012, because it quotes their messages.

**In parallel**: T007 with T005 and T006; T009 with T008; T012 and T013 with T010 and T011; and T016, T017 and T018.

## Implementation strategy

US1 is the MVP, and US1 with US2 is the smallest merge worth a release: without US2, a host could translate the owner's sources. The plan is one pull request with the three stories.

## Notes

- Commit after each task or logical group, only when the owner has asked for commits.
- Stop at any checkpoint to check the story on its own.
