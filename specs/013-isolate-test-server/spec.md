# 013: Tests reach only the servers they start

**Status**: History: shipped, may be out of date.

**Built**: December 2026.

## What was built

A test helper, `childEnv`, that builds the environment of every DevOS process a test starts, and a rule test that keeps it in use (ENG-154). No product code changed.

## Why

The owner's shell points the CLI at production, for the daily pull of the backup. Tests copied that whole environment, so a command started by a test read production with the Mac's token. The check failed in that shell, and the read could trigger production's daily backup. Nothing was written there.

## Main rules

- **FR-001, FR-003**: a process started by a test inherits no `DEVOS_` variable from the shell. The rule covers the prefix and not a list, so a new variable is covered too (R2).
- **FR-002**: what a test sets itself is kept exactly, even an empty value (R3).
- **FR-004, FR-005**: no test makes a request outside loopback, or reads a Keychain item that it did not name.
- **FR-006**: the check gives the same result in a shell set to production and in a clean one.
- **FR-007**: the rule test fails, and names the file, when a test starts a DevOS process without `childEnv` (R5).
- **FR-009**: outside tests, the CLI chooses its server as before.

## What changed it later

- Nothing yet.
