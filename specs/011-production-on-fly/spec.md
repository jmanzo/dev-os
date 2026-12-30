# 011: Production on Fly.io, with GitHub sign-in and a daily backup on the Mac

**Status**: History: shipped, may be out of date.

**Built**: December 2026.

## What was built

Production moved from the owner's Mac to one Fly machine that is always on (ENG-152):

- sign-in with GitHub for the owner, and one named token for each automation;
- backups on the volume, a daily copy on the Mac, and an alert when that copy stops;
- `GET /status` and the backup routes, outside the list of operations;
- the commands `pull-backup` and `check-paths`, and a `drill` that compares with production;
- a release script, `pnpm release`, and the runbook `docs/production.md`.

The move finished on 8 December 2026, and the first release followed with an empty migration, `0009_release_check.sql`.

## Why

DevOS stopped whenever the Mac did, and claude.ai, the phone and automations could not reach it. Production also ran from the development folder, so a feature branch could apply its migrations to the real data.

## Main rules

**Access**

- **FR-006, SC-002**: both doors refuse a request without a valid session or token, and store nothing for it.
- **FR-007**: DevOS is its own OAuth server and hands the sign-in to GitHub. Only the owner's account gets in, matched by its numeric ID (R2).
- **FR-008**: sessions are signed with one key and are not stored in the database. Changing the key ends every session (R3).
- **FR-009**: each automation has its own token, a Fly secret. Revoking one does not affect the others. The Mac counts as one automation and keeps its token in the Keychain (R4).
- **FR-010, FR-017**: no secret in the database, the repository, a backup or a log, and no record content in a log.
- **FR-011**: a request with an `Origin` header is refused, except on the two sign-in pages that a browser opens (R5).
- **FR-012**: the server refuses to start outside loopback without authentication.
- **FR-014**: events do not record who made them. The access log names the caller (R6).

**Production**

- **FR-015**: one machine and one volume hold the database and its backups. SQLite stays.
- **FR-018**: the server cannot see the Mac's files, so it checks only the form of a folder or document path.
- **FR-018a**: `check-paths`, on the Mac, lists the folders and documents of open engagements that do not exist there.

**Backups**

- **FR-019, FR-020**: the server keeps a daily backup for 30 days, and Fly keeps a snapshot of the volume for 14 days.
- **FR-021**: `pull-backup` copies the latest complete backup to the Mac every day. It checks the copy, never replaces a different file, and leaves nothing partial (R8).
- **FR-022**: the standup shows `backup_not_pulled` after 2 calendar days without a pull. Only production raises it (R9).
- **FR-023**: `drill` compares a backup with production. `restore` on the Mac replaces only the development database.
- **FR-026**: the event count and the last sequence come from `GET /status`, so nobody opens the production file (R11).

**Releases**

- **FR-028**: a release is run by hand, from a clean `main` that is pushed.
- **FR-029**: it backs up, pulls, drills with the new code and deploys, in that order. It stops at the first step that fails (R12).
- **FR-030**: nothing deploys by itself.

Migrations only go forward. To go back after one, the owner restores the backup of that release and deploys the previous image.

**Development and confidentiality**

- **FR-032**: a server started from the checkout opens the development database on loopback, never production.
- **FR-034**: records are written in general terms. Before an engagement is created, the host asks whether its NDA forbids storage at a third party. If it does, the engagement is not recorded.

## What changed it later

- Spec 012 added the project check on GitHub. A release is still run by hand.
- Spec 013 stopped the tests from inheriting the production address from the owner's shell.
