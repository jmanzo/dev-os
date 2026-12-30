# 001: Foundation and harness

**Status**: History: shipped, may be out of date.

**Built**: November 2026.

## What was built

The ground for every later spec, with no domain behavior:

- the repository and its stack: TypeScript on Node 26, run with no build step, `better-sqlite3`, Vitest and ESLint;
- one command, `pnpm check`, that says whether the project is healthy;
- a runner that applies ordered SQL migrations, with one empty migration;
- a temporary database for each integration test;
- made-up fixtures: an organization, a contact, an engagement and the link between them;
- git hooks that protect commits and `main`.

## Why

A feature is done only when the project check passes, so its verdict had to be trustworthy before any feature existed. Every later spec also needed a safe database to write its failing tests against.

## Main rules

**Project check**

- **FR-004, FR-005**: one command runs type checking, lint, unit and integration tests, gives one verdict and names the stage that failed.
- **FR-006**: a stage with no tests fails, so nothing passes by being empty.
- **FR-007**: it needs no network once the dependencies are installed.
- **FR-008a**: the pre-commit hook runs the fast stages. `pnpm install` sets the hooks up.
- **FR-008b**: `main` accepts only a commit whose tree passed the full check. A full pass on a clean tree is recorded inside the git folder, and the `reference-transaction` hook looks it up. Git has no hook for a fast-forward merge, and this one sees every change to `main`.
- **SC-003**: the fast stages stay under 10 seconds and the full check under 60.

**Migrations**

- **FR-010 to FR-012**: a migration runs once and in order. If it fails, the database stays as it was before it. One with a lower number than an applied one is refused.
- **FR-013a**: migrations only go forward. A correction is a new migration.
- An applied migration never changes: its checksum is stored, and an edited or missing file stops the run.

**Data and names**

- **FR-014, FR-015**: each integration test gets its own database in the system's temporary folder, removed at the end. Tests refuse to open anything under `data/`.
- **FR-016, FR-017**: git ignores everything in `data/`, and the check fails if that rule goes missing.
- **FR-018, FR-019**: fixtures use reserved email domains and phone ranges. A list of real names kept outside the repository can also be checked.
- **FR-020, FR-022**: a table or fixture file must be named with a `GLOSSARY.md` term. Infrastructure tables are listed one by one, and `schema_migration` is the only one. Implementation code is not checked against the glossary: an earlier ban on listed words caught ordinary code words.

## What changed it later

- Spec 004 replaced the provisional shape of the fixtures with the real one.
- The limit of the fast stages rose to 12 seconds in November 2026, and spec 010 gave its test a stage of its own, `budget`.
- Spec 012 added the check on GitHub, which this spec had left out, and `--no-timing`.
