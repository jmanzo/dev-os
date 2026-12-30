# Feature Specification: Simplify the Docs and Make Spec Kit Light

**Feature Branch**: `016-simplify-docs`

**Created**: 2026-12-23

**Status**: Draft

**Input**: Linear issue ENG-198, "Simplify the docs and make Spec Kit light"

**Why now**: Most of the repository's text is old specs, the docs repeat each other, and the agent instructions point to the wrong issue tracker. The repository will soon be public (ENG-142), so its files must hold no client data.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - No client data in the current files (Priority: P1)

The owner can publish the repository's current files without exposing a client, a contact or his own finances. The old text stays available to him on his Mac.

**Why this priority**: A leak cannot be undone once the repository is public.

**Independent Test**: Search the tracked files for every organization and contact name in DevOS, for real amounts and for paths of the owner's Mac. Nothing is found.

**Acceptance Scenarios**:

1. **Given** the names taken from a local production backup, **When** the tracked files are searched for each one, **Then** there are no matches.
2. **Given** the tests that used real spend and income totals, **When** they are read, **Then** every amount is made up and the tests still prove the same behavior.
3. **Given** the cleanup is done, **When** the owner needs the full text of an old spec or an ADR, **Then** he opens it from the `docs-before-cleanup` tag on his Mac, and the tag does not exist on GitHub.

---

### User Story 2 - A short set of docs, each with one job (Priority: P2)

The owner, or an agent starting a session, finds the rules, the decisions, the production steps and the plan in one place each, and is sent to Linear for the work.

**Why this priority**: Long and repeated docs cost context in every session and drift apart.

**Independent Test**: Start from `AGENTS.md` and reach the rules, the decisions in force, the production steps, the roadmap and the tracker, with no broken link.

**Acceptance Scenarios**:

1. **Given** a new session, **When** the agent reads its instructions, **Then** they fit on one page and name Linear as the tracker.
2. **Given** a code comment or a test that cites an ADR by number, **When** a reader looks for it in `docs/decisions.md`, **Then** the decision is there under that number.
3. **Given** a release, **When** the release command reads the "Rollback" section of `docs/production.md`, **Then** it finds the same steps as before.
4. **Given** a feature from 001 to 013, **When** a reader opens its folder, **Then** one short spec says what was built and why, and marks itself as history.

---

### User Story 3 - The next feature starts light (Priority: P3)

When the owner specifies the next feature, Spec Kit gives him short templates, so the repository does not grow back to its old size.

**Why this priority**: It protects the result, but the cleanup has value without it.

**Independent Test**: Resolve each Spec Kit template and confirm that it is the light one.

**Acceptance Scenarios**:

1. **Given** the light templates, **When** a new spec is started, **Then** its template asks for about two pages and sets limits on stories and requirements.
2. **Given** a shipped feature needs a change, **When** the owner specifies it, **Then** it gets a new spec and the old one stays as it is.

### Edge Cases

- A client name is found in `src/`, `migrations/` or `skills/`, which this feature does not change: the work stops and the owner decides.
- A name in DevOS is also a common word or a public product name: each match is reviewed by hand, and any that stays is reported to the owner without writing the name in the repository.
- An ADR was superseded in part: only the part still in force moves to `docs/decisions.md`.
- A rule exists only in a file to be removed: it moves to a remaining doc before the file is deleted.
- An old spec says something that is no longer true: the summary keeps it as what was built then, and names the later spec that changed it when there is one.
- Branches 014 and 015 are paused and hold their own specs: they are not touched, and conflicts are solved when each one resumes.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Before any removal, the state of `main` MUST be tagged `docs-before-cleanup` on the owner's Mac. The tag MUST NOT be pushed.
- **FR-002**: `docs/adr/`, `docs/agents/` and `docs/development.md` MUST be removed.
- **FR-003**: `AGENTS.md` MUST fit on one page and point to Linear for the work. `CLAUDE.md` MUST only import it.
- **FR-004**: The constitution MUST fit on one page and keep every rule still in force, including the append-only rule, the guards and the privacy limits. It MUST NOT depend on removed files or ask for ADRs: a new decision is recorded in `docs/decisions.md`.
- **FR-005**: `docs/decisions.md` MUST hold every ADR decision still in force, in one or two lines each: what was decided and why. Only the decisions that code or tests cite by ADR number keep that number.
- **FR-006**: `docs/production.md` MUST absorb what still applies from `docs/development.md`, drop the finished move to Fly, and keep its "Rollback" section working with the release command.
- **FR-007**: `docs/roadmap.md` MUST be short: what is being built now and what follows.
- **FR-008**: Spec Kit MUST use Vale's light templates, with anything specific to Vale adapted to DevOS.
- **FR-009**: The real client named in the "Engagement type" entry of `GLOSSARY.md` MUST be replaced by a neutral example.
- **FR-010**: The real totals in the money tests MUST be replaced by made-up amounts.
- **FR-011**: Every reference to a removed path MUST be fixed or dropped, including those in the GitHub workflows.
- **FR-012**: The list of real names used for the search MUST NOT be written to the repository, a commit message, a pull request or Linear.
- **FR-013**: Each old spec (001 to 013) MUST be reduced to one short `spec.md` in its folder: what was built, why, and the main rules it set. The other files in the folder (plan, tasks, research, data model, contracts, quickstart, checklists) MUST be removed after any decision still in force moves to `docs/decisions.md`.
- **FR-014**: The summaries MUST hold no client data, real amounts or paths of the owner's Mac.
- **FR-015**: `AGENTS.md` MUST say that a finished spec is history, not a current rule.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The remaining docs total under 10,000 words, without Spec Kit's own files and `specs/`. The old specs go from about 237,000 words to under 13,000, with none over 1,000.
- **SC-002**: A search for every organization and contact name in DevOS, real amounts and paths of the owner's Mac finds nothing in the tracked files.
- **SC-003**: No remaining file points to a removed path.
- **SC-004**: The full project check passes, and `src/`, `migrations/` and `skills/` have no changes.

## Out of Scope

- Code, and tests that do not depend on docs, except the amounts in FR-010.
- The git history and the pull requests (ENG-142).
- Any release.
- The `014-autonomous-dispatch` and `015-correct-document-title` branches.

## Assumptions

- "One page" means about 600 words, the size of Vale's constitution.
- Spec Kit's own files are `.specify/` and `.claude/skills/speckit-*`. Everything else in Markdown counts toward the 10,000 words, except `specs/`.
- Finished specs stay in `specs/` as history, as in Vale. A later change gets a new spec.
- Made-up paths in tests, such as a home folder of a user who does not exist, are not paths of the owner's Mac.
- The work needs a local production backup and Vale's repository, both on the owner's Mac.
