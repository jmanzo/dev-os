# Implementation Plan: The restore drill test no longer fails at random

**Branch**: `018-fix-drill-test` | **Date**: 2026-12-26 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/018-fix-drill-test/spec.md` (Linear ENG-214)

## Summary

- Only `tests/integration/import/drill.test.ts` changes. `src/` and the test helpers stay as they are.
- Every drill in the file runs through one local helper, which gives it a new empty folder as `TMPDIR` and then expects that folder to be empty.
- One new test makes other drills' folders appear and disappear while a drill runs. It fails today.
- One new test proves that the drill uses the folder it is given.

## Technical Context

**Stack**: TypeScript on Node 26 with no build step, Vitest. Nothing is added.

**New dependencies**: None

**Storage**: N/A

**Unknowns**: None. A throwaway test confirmed three facts, with a good backup and with a broken one: the drill creates its folder inside the `TMPDIR` given to `runCli`; that folder is empty when the drill ends; and with a `TMPDIR` that does not exist, the drill fails and names that path.

## Design

**The helper.** It takes a backup and the environment of the live server. It creates the folder with `tempFolder()`, runs the drill with `TMPDIR` set to it, expects the folder to be empty, and returns the run. `afterEach(removeTempFolders)` already removes the folder, also when a test fails (FR-007).

**The assertions get stricter.** Today the test expects the same `devos-drill-*` folders before and after. The new one expects nothing at all in the folder. It replaces `drillFolders()` and the three comparisons with `leftBefore`. Every other assertion stays word for word.

**The interference test (FR-002).** It puts one `devos-drill-*` folder in the shared temporary folder and starts a drill with a broken backup, which is the quick case. Before it waits for the drill, it creates a second folder and removes the first. The order is fixed, so the test does not depend on timing. It removes its own folders in a `finally`.

**The proof that the folder is used (FR-004).** A drill gets a `TMPDIR` that does not exist, and must fail with that path in its error. If the drill ignored `TMPDIR`, it would not fail that way. Looking for the folder while the drill runs was rejected: it depends on timing, which is the kind of failure this feature removes.

**Why not change `process.env.TMPDIR` for the whole file**, as `drill-remote.test.ts` and `release.test.ts` do: they run the drill inside the test process and have no other way. Here the drill is a child process, so its environment is enough, and nothing global changes or needs to be restored.

## Checks by hand

These two are run once before the pull request, and nothing of them stays in the code:

- **SC-001**: the file runs 20 times while a loop creates and removes `devos-drill-*` folders in the shared temporary folder.
- **SC-002**: with the `rmSync` in the `finally` of `src/cli/drill.ts` turned off, the good backup test and the broken backup test both fail. The line is then restored, and `git diff src/` must be empty.

## Constitution Check

1. **Client work only (I)**: pass. Only tests change.
2. **One language (II)**: pass. No new domain name.
3. **Append-only (III)**: pass. No stored record is touched.
4. **One owner process, and privacy (IV)**: pass. The drills use made-up fixtures and servers that the test starts.
5. **Complexity (V)**: pass. Tables 10 → 10, enums 6 → 6, MCP tools 20 → 20.
6. **Writes and reads (VI)**: pass. No write or read changes.
7. **Tests (VII)**: pass. The interference test is written first and seen to fail. None of the five non-negotiable tests is touched.

Checked again after the design: no change.

## Extra design documents

- None. The facts that needed checking are under Unknowns.

## Project Structure

```text
specs/018-fix-drill-test/
├── spec.md
├── plan.md
└── tasks.md

tests/integration/import/
└── drill.test.ts        # the helper and two new tests

docs/roadmap.md          # the row for 018, before the pull request
```

## Risks

- **The cause could be another one.** The first task writes the interference test against today's way of looking for leftovers. If it does not fail there, the work stops and the cause is looked for again.
- **The new test leaves folders in the shared temporary folder for a moment.** No other test looks for `devos-drill-*` there, so it cannot make another one fail.
