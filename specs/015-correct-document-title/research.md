# Research: Correct a document's title

Facts checked in the code of this branch on 2026-12-23.

## R1. A correction event, not a retirement

- **Decision**: one event type on the engagement, `document_changed`, with `documentId` and `title`, both required.
- **Rationale**: the file has not changed, only what the owner says about it. The document keeps its ID, path and position, and one write is enough. `task_changed` already works this way.
- **Alternatives considered**: `document_retired` plus a new `document_added` takes two events, gives the document a new ID, moves it to the top of the brief, and is needed only to remove a document, which nobody asked for. Making `document_added` voidable reverses spec 005 FR-030 and loses the document between two writes.

## R2. The title in force comes from the fold

- **Decision**: `stepWork` replaces the title of the matching document. The `document` row stays as registered.
- **Rationale**: Entity rows are immutable (`docs/decisions.md`). The brief and `read_subject` read documents from the computed state, and no source file selects from the `document` table, so no read changes. Replacing in place keeps the order, which the brief uses for its 20 newest.
- **Alternatives considered**: updating the row breaks Principle III. A `title` lookup at read time duplicates the fold.

## R3. One new tool, `change_document`

- **Decision**: an intent tool that takes `engagementId`, `version`, `idempotencyKey`, `documentId` and `title`.
- **Problem it solves**: today a host has no way to correct a title. ENG-212 records that it looked through the tools and found none.
- **Why existing ones are not enough**: `append_events` will accept the new event, but every other write on an engagement's work has a tool named for its intent (`docs/decisions.md`, "The write tools are named for an intent"), and a host picks a tool by its name and description. `add_document` cannot take on this job without two meanings for one call.
- **Alternatives considered**: `append_events` only, with a line in its description. It saves one tool, but it leaves documents as the only work record a host corrects by hand.

## R4. Rules and their names

- **Decision**: a new rule, `document_not_found`, for a document that is not on the engagement, whether it is unknown or belongs to another one. `no_change` is reused, on the `title` field.
- **Rationale**: it matches `task_not_found` and `note_not_found`. The core trims and normalizes text before the rules run, so a title that differs only in outer spaces is `no_change`. `empty`, `too_long: 120`, `missing` and `not_defined` (for a `path`) come from checks that already exist.
- **Alternatives considered**: telling "exists on another engagement" apart gives the host nothing to act on.

## R5. Voids need no new code

- **Decision**: `document_changed` is not added to `notVoidableTypes`.
- **Rationale**: the store folds only events in effect, so voiding a correction returns the title before it, and voiding the older of two leaves the newer one. `document_added` stays in the list. Tests cover the three cases.

## R6. No migration, and a simple rollback

- **Decision**: no migration. The shipped-type record is regenerated with `tooling/record-event-types.ts`.
- **Rationale**: `event_type` has no list of values in the schema. An older image ignores the new event in its fold and shows the registered title, so a rollback is only deploying the previous image. The release does not change what existing data reads as, so `pnpm release` needs no `--reads-changed`.

## R7. The base of this branch

- **Fact**: `main` was reset to `5a67ba7` on 2026-12-23. The merged specs 015 (leads per person) and 016 (touch types) are on the local branch `backup/main-2026-12-23` only, and they also use the number 015.
- **Fact**: the connected DevOS server offers the 23 tools of `main`, and its `add_touch` has the `warmUp` input that 016 replaced. So production appears to run the code of `main`, without 016's migration 0010.
- **Update, 2026-12-24**: the branch was rebased on `main` at `6cfcc06`. That adds spec 016 (short docs), another use of the number, and changes nothing in `src/`.
- **Decision**: build on `main` as it is. Check `/status` for the running commit before the release.
- **If 015 and 016 return**: the overlap is in the counts, the record, `limits.ts` and `operations.ts`. The features do not touch each other.
