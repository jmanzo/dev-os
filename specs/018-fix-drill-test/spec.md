# Feature Specification: The restore drill test no longer fails at random

**Feature Branch**: `018-fix-drill-test`

**Created**: 2026-12-26

**Status**: Draft

**Input**: User description: "ENG-214". Linear ENG-214, "The restore drill test fails at random in `pnpm check`".

**Linear**: ENG-214 · **Why now**: on 24 December the project check failed on the restore drill test and passed on the next run of the same commit. A random failure can block a merge or delay a release, and it costs the owner a rerun and the doubt of whether the failure is real.

The drill restores a backup into a temporary folder and must remove it at the end. The test looks for leftovers in the Mac's shared temporary folder, where other tests run their own drills at the same time. It counts their folders as its own.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The check fails only for a real reason (Priority: P1)

The owner runs the project check before a merge or a release. What other tests do at the same time does not change the result of the restore drill test.

**Independent Test**: make another drill's folder appear in the shared temporary folder while the drill test runs, and see that it passes.

**Acceptance Scenarios**:

1. **Given** a drill test in progress, **When** a drill folder from another test appears in the shared temporary folder, **Then** the drill test passes.
2. **Given** a drill folder from another test that was there at the start, **When** it disappears during the drill test, **Then** the drill test passes.

---

### User Story 2 - A drill that leaves its folder behind is still caught (Priority: P1)

A leftover folder holds a copy of the whole database, so the test must keep proving that the drill removes it.

**Independent Test**: stop the drill from removing its folder, temporarily, and see the test fail.

**Acceptance Scenarios**:

1. **Given** a good backup, **When** the drill ends, whether the reads match or differ, **Then** the test proves that no drill folder is left.
2. **Given** a file that is not a database, **When** the drill rejects it, **Then** the test proves that no drill folder is left.
3. **Given** a drill that does not remove its folder, **When** the test runs, **Then** it fails.

### Edge Cases

- The drill ignores the test's own folder and works in the shared one: the test must fail. Otherwise it would look in a folder that is always empty and prove nothing.
- A test fails halfway: its own temporary folder is still removed.

## Requirements *(mandatory)*

- **FR-001**: The drills of the restore drill test MUST work in a temporary folder that no other test file uses, and the test MUST look for leftovers only there.
- **FR-002**: A test MUST prove that a drill folder from another test, appearing or disappearing in the shared temporary folder, does not change the result.
- **FR-003**: The test MUST still prove that a drill leaves no folder behind after a backup that matches, one that differs and one that is broken.
- **FR-004**: A test MUST prove that the drill really works in the test's own folder.
- **FR-005**: No existing assertion may be removed or loosened, and no retry or longer wait may be added to hide the failure.
- **FR-006**: The test files MUST keep running in parallel.
- **FR-007**: The temporary folder of the test MUST be removed when it ends, also after a failure.
- **FR-008**: The behavior of the restore drill MUST not change.

## Success Criteria *(mandatory)*

- **SC-001**: The restore drill test passes 20 times out of 20 while other drill folders appear and disappear in the shared temporary folder.
- **SC-002**: With the drill's cleanup turned off, the test fails every time, for a good backup and for a broken one.
- **SC-003**: The full project check passes.

## Out of scope

- Other tests that could fail at random for another reason. Each one gets its own issue.
- Requiring the project check before a merge on GitHub, which comes with ENG-142.

## Assumptions

- The cause is the one in ENG-214. It agrees with the test's code, but the failure of 24 December was not reproduced for this spec. The failing test of FR-002 confirms it.
- The other two test files that run full drills already use their own temporary folder, so only this one changes.
- The feature adds no table, enum, event type or MCP tool, and needs no release, because only tests change.
