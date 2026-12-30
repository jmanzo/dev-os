# Tasks: Publish DevOS as a new public repository

**Input**: Design documents from `specs/022-publish-public-repo/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [quickstart.md](quickstart.md)

**Tests**: Required for behavior (constitution, VII): write them first and see them fail. Of the five non-negotiable tests, this touches only the standup budget, which is measured again because the new wording is longer. The scans and the GitHub steps are checked by hand with the quickstart.

**Organization**: Tasks are grouped by user story. Stories 2 and 3 happen on GitHub and on the Mac, and every step that changes either waits for the owner's yes.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: The user story the task belongs to (US1 to US4)

"The scratch folder" is a folder outside the repository. Nothing in it, and no scan output, is written to the repository, a commit, a pull request or Linear.

---

## Phase 1: Setup and shared work

- [X] T001 Run `pnpm check` on the branch before any change. If it fails, stop and tell the owner.
- [X] T002 Install the secret scanner with `brew install gitleaks`.
- [X] T003 In the scratch folder, write the private-data scan of plan.md "Scans": it opens the latest local backup read-only, builds the terms, searches the files `git ls-files` lists, and prints file, line and kind, never the text. Add a second mode that searches any folder, for the fresh clone of T024.
- [X] T004 Prove both scans with quickstart section 1: a planted token for `gitleaks dir --redact`, a planted name for the private-data scan. Delete the planted files.

**Checkpoint**: Each scan finds a planted match and prints no private text

---

## Phase 2: User Story 1 - The files to publish hold nothing private (Priority: P1) 🎯 MVP

**Goal**: Every file to publish is free of client data, real amounts, secrets, local paths and the owner's name, and the owner has the results.

**Independent Test**: Quickstart section 2: `pnpm check`, both scans and the owner's review.

- [X] T005 [US1] Run both scans on the tracked files and save the results in the scratch folder. Review each match by hand: a common word, a public product or a made-up value is listed for the owner, and a real finding is fixed in the task that fits it below.
- [X] T006 [US1] Write the failing test `tests/unit/rules/owner-name.test.ts`: it builds the owner's name from parts, lists the files `git ls-files` returns, and fails on any file that holds the name in any case, except the copyright line of `LICENSE`. Add a case that proves the rule bites on a seeded folder.
- [X] T007 [P] [US1] Change the failing assertions on the served text and the caller label first: `tests/unit/rules/served-process.test.ts`, `tests/integration/daily/served-process.test.ts`, `tests/unit/work/intents.test.ts`, `tests/unit/server/guards.test.ts`, `tests/integration/server/auth/sign-in.test.ts`, `tests/integration/server/status-route.test.ts`, `tests/integration/server/backup-routes.test.ts` and `tests/integration/daily/day-parts.test.ts`. The name becomes "the owner", with the grammar fixed, and the session's caller label becomes `owner`.
- [X] T008 [US1] Replace the name in the served text and the code: `skills/*.md`, `src/server/operations.ts`, `src/server/mcp-door.ts`, and the caller label in `src/server/auth/bearer.ts`. Read every changed sentence. Run the tests of T007 and see them pass.
- [X] T009 [P] [US1] Replace the name in the docs: `AGENTS.md`, `GLOSSARY.md`, `.specify/memory/constitution.md`, `.specify/templates/*.md`, `docs/decisions.md`, `docs/production.md` and `docs/roadmap.md`. `CLAUDE.md` only imports `AGENTS.md`.
- [X] T010 [P] [US1] Replace the name in `specs/**`, `fixtures/import_manifest/**` and the comments and titles of `tests/**`. The finished specs keep their meaning.
- [X] T011 [US1] Replace each made-up amount that T005 found equal to a real amount or total, in `fixtures/`, `tests/`, `specs/` and `docs/`, with another made-up amount. Keep the relations the tests rely on, such as a gross above its net. Run the scan again: no amount matches.
- [X] T012 [US1] Review `AGENTS.md`, `CLAUDE.md` and `.specify/` for anything personal or meant only for private use, and list each finding for the owner. Remove `.claude/settings.local.json` from the repository and add it to `.gitignore`.
- [X] T013 [US1] Run `tests/integration/daily/budget.test.ts`. The standup stays within 30,000 characters with the longer wording. If it does not, shorten the served text, never the fixture.
- [X] T014 [US1] Run both scans again. Give the owner the results, the matches left for review and the findings of T012.

**Checkpoint**: Both scans find nothing the owner has not accepted, and `pnpm check --fast` passes

---

## Phase 3: User Story 4 - A potential client understands DevOS (Priority: P3)

**Goal**: The repository has a front page and a license. It comes before publication, because both are files to publish.

**Independent Test**: Quickstart section 4, step 1, once the repository is public.

- [X] T015 [P] [US4] Write `README.md` with the parts of FR-011 in order, using "The owner", with no setup guide longer than five steps and no client data.
- [X] T016 [P] [US4] Add `LICENSE` with the MIT text and the copyright line naming the owner, the only place the name stays.
- [X] T017 [US4] Run the test of T006, both scans and `pnpm check` with the two new files.

**Checkpoint**: The files to publish are complete and clean

---

## Phase 4: User Story 2 - The owner publishes a repository with a fresh history (Priority: P2)

**Goal**: The new `dev-os` is public with one commit, the archive is private, and `main` requires the project check.

**Independent Test**: Quickstart sections 3 and 4.

- [X] T018 [US2] Review production without changing it: confirm that only the allowed GitHub account can sign in, list what answers without a sign-in, and note the limits on repeated requests. Give the owner each finding. A finding that exposes data or lets someone in stops the publication.
- [X] T019 [US2] Update `docs/roadmap.md`: move this feature to "Now". Then, with the owner's yes for each, commit, push the branch, open the pull request to the archive, and merge it after `pnpm check` passes on the clean tree.
- [X] T020 [US2] With the owner's yes, rename the archive to `dev-os-archive` and confirm that it is still private.
- [X] T021 [US2] With the owner's yes, create `jmanzo/dev-os` as private, with issues and wiki off. In a new empty folder, make one commit with the tree of the archive's `main`, and check that the two trees are equal. Push it as `main`.
- [X] T022 [US2] Make a fresh clone of the new repository and run quickstart section 3: one commit, both scans clean. Give the owner the results.
- [X] T023 [US2] The owner makes the repository public. Then check quickstart section 4, steps 1 and 2: the public page opens signed out, and the archive answers 404.
- [X] T024 [US2] With the owner's yes, add a ruleset on `main` of `dev-os` that requires a pull request and the status check `project check`, and blocks force pushes and deletion, with the owner allowed to bypass it. Prove it with quickstart section 4, step 3.
- [X] T025 [US2] In `.github/workflows/check.yml`, change the comment to say that the check is required on the public repository. This goes in the first pull request of the new repository.

**Checkpoint**: The repository is public, its history starts at the cleaned files, and the archive is private

---

## Phase 5: User Story 3 - Daily work continues in the public repository (Priority: P2)

**Goal**: The owner's folder, releases and the daily backup work from the new repository.

**Independent Test**: Quickstart section 5.

- [X] T026 [US3] With the owner's yes, in the owner's folder rename the remote `origin` to `archive` and run `git remote set-url --push archive DISABLED`. Add `origin` for `jmanzo/dev-os`, fetch it, and move the local `main` to `origin/main`. The local branches `014-autonomous-dispatch` and `backup/main-2026-12-23`, and the tag `docs-before-cleanup`, stay and are never pushed.
- [X] T027 [US3] Run `pnpm check` on the new `main`. Confirm that `git push archive` is refused.
- [ ] T028 [US3] Reconnect the GitHub integration of the Linear project DevOS to `jmanzo/dev-os`, with the owner's yes.
- [ ] T029 [US3] After the next daily pull, confirm that the latest backup is on the Mac and that the standup shows no backup alert.
- [ ] T030 [US3] The first release from the new repository follows `docs/production.md`, with the owner's yes. Afterwards `/status` reports a commit of the new repository.

**Checkpoint**: The full check, the backup and a release work from the public repository

---

## Phase 6: Final checks

- [X] T031 In `docs/decisions.md`, add the decisions of plan.md: the public repository starts from one commit, the archive stays private, the owner's name is written "The owner", and `main` requires the project check. The counts do not change.
- [X] T032 [P] In `docs/production.md`, update "What protects `main`": the check is required on the public repository, and the archive is named.
- [X] T033 [P] In `.specify/memory/constitution.md`, change "The owner" to "The owner" and raise the version to 6.0.1. Only the owner approves it.
- [X] T034 Update `docs/roadmap.md`: the feature is shipped once T030 is done.
- [X] T035 Run the full `pnpm check` on a clean, committed tree.

T026 was done differently: the owner chose a private backup of the earlier branches and one remote, `origin`, instead of an `archive` remote (`docs/decisions.md`). T028 to T030 can only be proven after the pull request that closes this list: Linear links it, the next daily pull runs, and the release follows.

T031 to T033 are done on the branch before T019, because they are files to publish.

---

## Dependencies

- Phase 1 blocks every story. T005 needs T003 and T004.
- US1: T006 and T007 come before T008 to T010. T011 needs T005. T013 and T014 come last.
- US4 needs US1, and T017 needs T015 and T016.
- The final checks T031 to T033 come before T019. US2 needs US1, US4 and those checks. Inside US2, each task follows the one before.
- US3 needs T023: the move of the Mac happens after publication.
- T034 and T035 close the work after T030.

## Parallel example: User Story 1

After T007, T009 and T010 change different files and can run together. T008 runs on its own, because the served text is read sentence by sentence.

## Implementation strategy

US1 with US4 and the final docs is the MVP: a clean set of files, proven by the scans and the check. Nothing is published until the owner has read the results. US2 and US3 then go one step at a time, each with the owner's yes.

## Notes

- Commit only when the owner asks.
- Stop at any checkpoint to check the story on its own.
