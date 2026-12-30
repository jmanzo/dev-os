# 012: The project check runs on GitHub for every pull request

**Status**: History: shipped, may be out of date.

**Built**: December 2026.

## What was built

A GitHub workflow, `.github/workflows/check.yml`, runs the project check on every pull request to `main` and on every push to `main` (ENG-150). The check gained one flag, `--no-timing`, for machines whose speed is not steady.

## Why

The only gate was a git hook on the owner's Mac. A pull request did not show whether its branch passed, and merges happen on GitHub.

## Main rules

- **FR-001, FR-002**: the check runs when a pull request opens or gets a commit, and on each push to `main`. There is no path filter.
- **FR-003**: a newer commit cancels the older run of the same pull request. Each commit on `main` keeps its own result.
- **FR-005**: it uses the Node and pnpm versions that the repository pins, and fails when the lockfile is out of date.
- **FR-006**: it needs no secret, and never touches production or client data. The actions are pinned by commit.
- **FR-007**: a failure names its stage.
- **FR-008**: the guard on the Mac stays as it was, and is the one that enforces. The check on GitHub informs.
- **FR-009**: tests that assert a time limit are skipped on GitHub, and the output says so. The Mac runs all of them.
- **FR-010**: GitHub does not require a pass to merge. That waits for the repository to be public (ENG-142).

**Design choices**

- **R2**: `--no-timing` sets `DEVOS_TIMING=off` for each stage and skips the budget stage. A rule test makes every integration test that measures time use `tests/support/timing.ts`.
- **R3**: a run with `--no-timing` never records its tree as verified, so it cannot let `main` move on the Mac.
- **R6**: the workflow creates a local `main` branch. Without it, the tests that protect the record of shipped event types would compare nothing and still pass.

## What changed it later

- Nothing yet.
