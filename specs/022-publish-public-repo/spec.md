# Feature Specification: Publish DevOS as a new public repository

**Feature Branch**: `022-publish-public-repo`

**Created**: 2026-12-29

**Status**: Draft

**Input**: User description: "ENG-142"

**Linear**: ENG-142 · **Why now**: The public launch of DevOS (ENG-153) waits for a public repository. The history of the current one and the diffs of 11 of its pull requests hold client names and the path of the owner's Mac, and what goes public cannot be taken back.

The **archive** is the current private repository, `jmanzo/dev-os`, renamed `dev-os-archive`. The **public repository** is the new `jmanzo/dev-os`, which starts from the cleaned files. The **owner** is the one user of DevOS.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The files to publish hold nothing private (Priority: P1)

The owner has every file that will be published scanned and reviewed. What is private is removed or replaced, and the owner gets the results.

**Independent Test**: Run both scans on the files to publish and read the results. Plant a made-up match first to prove each scan finds it.

**Acceptance Scenarios**:

1. **Given** the files to publish, **When** the private-data scan runs, **Then** it finds no organization or contact name from DevOS, no real amount, no real email and no local path of the owner's Mac.
2. **Given** the same files, **When** the secret scan runs, **Then** it finds no password, token or key.
3. **Given** the files to publish, **When** they are searched for the owner's name, **Then** it appears only in the copyright line of the license.
4. **Given** a scan finds something, **When** the owner reads the results, **Then** each finding names its file and line, and the finding is removed or accepted by the owner before the work goes on.

---

### User Story 2 - The owner publishes a repository with a fresh history (Priority: P2)

The owner reviews what production exposes. With the owner's yes, the new repository is created as private with one first commit, and both scans run again there. Only the owner makes it public, and the archive stays private.

**Independent Test**: Create the new repository as private, check its history and both scans, and confirm that it cannot go public without the owner.

**Acceptance Scenarios**:

1. **Given** the cleaned files and the owner's yes, **When** the new repository is created, **Then** it is private and holds one commit, with no earlier commit, branch, tag or pull request.
2. **Given** the results of the second scans and of the production review, **When** the owner has not approved them, **Then** the repository stays private.
3. **Given** the owner made it public, **When** anyone opens it without signing in, **Then** its history starts at the cleaned files, and the archive is still private.
4. **Given** the repository is public, **When** a pull request to `main` has a failing or missing project check, **Then** it cannot be merged.

---

### User Story 3 - Daily work continues in the public repository (Priority: P2)

After publication, the owner works, opens pull requests and releases from the public repository, in the same folder on the Mac as before. The development database, the guard on `main` and the daily backup pull keep working.

**Independent Test**: In the owner's folder, run the full project check, then confirm that the next daily backup reaches the Mac.

**Acceptance Scenarios**:

1. **Given** the move is done, **When** the full project check runs in the owner's folder, **Then** it passes.
2. **Given** the move is done, **When** the daily pull runs, **Then** the latest backup reaches the Mac as before.
3. **Given** the first release from the public repository, **When** it ends, **Then** production reports a commit of the public repository.

---

### User Story 4 - A potential client understands DevOS (Priority: P3)

A visitor opens the repository and learns from its front page what DevOS is, how it works and how it was built, and on what terms it is shared.

**Independent Test**: Open the front page of the repository and find each part of FR-011 and the license.

**Acceptance Scenarios**:

1. **Given** a visitor who has never seen DevOS, **When** they open the repository, **Then** the first three sentences say what it is and the problem it solves.
2. **Given** a developer who wants to reuse the code, **When** they look for the terms, **Then** they find the MIT license and the note that there is no support.

### Edge Cases

- A name in DevOS is also a common word, a public product or a made-up fixture value: each match is reviewed by hand, and one that stays is accepted by the owner and counts as no finding.
- A made-up amount equals a real amount or a total: it is replaced by another made-up amount, never accepted.
- A finding is in an applied migration, which cannot be edited: the work stops and the owner decides.
- A file changes after the second scans: both scans run again on the whole new repository before it goes public.
- The production review finds that someone other than the owner can sign in or read data: the repository stays private until it is fixed and the fix is released.
- The paused branch 014, the local branch `backup/main-2026-12-23` and the local tag `docs-before-cleanup` stay in the archive and are never pushed to the public repository. If 014 resumes, only its changes move, after both scans.
- Until the first release from the public repository, production reports a commit of the archive. It keeps running, and the archive still identifies that commit.

## Requirements *(mandatory)*

- **FR-001**: A private-data scan MUST cover every file to publish, including `skills/`, `fixtures/`, the tests and the docs, for every organization and contact name in DevOS, real amounts and totals, real emails and local paths of the owner's Mac.
- **FR-002**: A secret scan MUST cover the same files for passwords, tokens and keys.
- **FR-003**: The names and amounts used for the scan, and the text of any finding, MUST NOT be written to either repository, a commit, a pull request or Linear.
- **FR-004**: In every file to publish, the owner's name MUST be replaced by "the owner", finished specs and the constitution included, with the meaning kept. The copyright line of the MIT license names the owner, and commits keep the owner as their author. From this change on, every new text uses "the owner".
- **FR-005**: Every made-up amount in the fixtures, the tests and the docs that equals a real amount or total MUST be replaced by another made-up amount, and the tests MUST still prove the same behavior. The scan of 2026-12-29 found three.
- **FR-006**: `AGENTS.md`, `CLAUDE.md` and `.specify/` MUST be reviewed for anything personal or meant only for private use. The owner decides what is removed or reworded, and every rule still in force stays.
- **FR-007**: Before publication, production MUST be reviewed: who can sign in, which limits apply to repeated requests, and everything it answers without a sign-in. The owner gets each finding and decides on it. The production hostname stays in the files.
- **FR-008**: The archive MUST be renamed `dev-os-archive` and stay private, with its history and pull requests unchanged.
- **FR-009**: With the owner's yes, the new repository `dev-os` MUST be created as private, from one commit that holds only the cleaned files. Both scans MUST run again on it and find nothing.
- **FR-010**: Only the owner MAY switch the new repository to public, after reviewing the results of both scans and of the production review. No agent or script does it.
- **FR-011**: A README MUST give, in this order: what DevOS is and the problem it solves, in two or three sentences; how it works (event log, MCP server, Claude as the interface, Fly.io, daily backups); how it is built (decisions, tests, the agent workflow); and a note that it is a personal system, shared as-is, with no support. It has no setup guide, or one of at most five steps. An MIT license MUST be added.
- **FR-012**: Once the repository is public, a pull request MUST NOT be mergeable into `main` unless the project check passed. The guard on the Mac stays.
- **FR-013**: Daily work and releases MUST move to the public repository, in the owner's current folder, whose remote changes to it. The archive stays reachable from that folder and nothing is ever pushed to it again. The GitHub integration of Linear MUST follow the public repository.
- **FR-014**: After the move, the full project check MUST pass in the public repository, and releases and the daily backup pull MUST work as before. `AGENTS.md`, `docs/decisions.md`, `docs/production.md` and `docs/roadmap.md` MUST describe the new state.

## Success Criteria *(mandatory)*

- **SC-001**: Both scans of the public repository report zero findings that the owner did not accept.
- **SC-002**: When it goes public, the repository has exactly one commit, and the archive is still closed to anyone but the owner.
- **SC-003**: A reader who does not know DevOS can say what it does and why it exists after one minute on its front page.
- **SC-004**: The first pull request after publication cannot merge without a passed check, the first release reports a commit of the public repository, and the next backup reaches the Mac on schedule.

## Out of scope

- Rewriting the history of the archive, or purging its pull requests.
- The case study, the demo and the posts (ENG-153).
- Fixing findings of the production review that expose no data and let no one in. Each one the owner wants fixed is a separate issue.
- Support for other users, and any change to how DevOS records or shows client work.
- Resuming the paused branch 014.

## Assumptions

- The scans run once, for this publication. The names come from a recent backup on the Mac, never from the production database.
- Made-up emails and paths in tests and fixtures are allowed.
- Replacing private text, a name or an amount in a finished spec or in the constitution is allowed for this cleanup only. The constitution gets a PATCH version.
- The cleanup is prepared on a branch of the archive, so its intermediate commits never reach the public repository.
- The owner's GitHub account hosts both repositories.
- A release happens only if a fix from the production review needs one. Otherwise the first release from the public repository follows the usual steps.
