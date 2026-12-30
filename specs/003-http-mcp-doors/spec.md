# 003: HTTP and MCP doors

**Status**: History: shipped, may be out of date.

**Built**: November 2026.

## What was built

The event store became a running service:

- an owner process, started with `pnpm start`, that opens the database file and holds it;
- one HTTP server with two doors, `/operations` for HTTP and `/mcp` for MCP;
- one list of operations from which both doors are generated, with the first two: `append_events` and `read_events`;
- a parity test that runs each scenario through both doors and compares every result.

## Why

The rules of the event store only hold if nothing can go around them. With one process that owns the file, every caller has to come in through a door. With both doors generated from one list, no caller sees a different system from another.

## Main rules

**The owner process**

- **FR-001 to FR-003**: one process holds the file for as long as it runs, and a second one refuses to start. The lock is SQLite's exclusive mode, which the system frees when the process dies. So a restart after a crash needs no cleanup, unlike with a lock file.
- **FR-004**: the check fails if other code opens the database file.
- **FR-005, FR-020**: the server refuses to start when its data folder is missing, not writable, in a synced folder or under version control.
- **FR-006**: requests run one at a time against the database.
- **FR-027**: on a stop, it lets the request in progress finish and frees the file.
- **SC-007**: killing the server during a stream of writes loses no accepted write.

**The doors**

- **FR-008, FR-009**: both doors expose the same operations, defined once, and return the same result for the same input, field by field, including every rejection.
- **FR-010**: no operation updates or deletes, or reads all events.
- **FR-011**: a door never validates, completes or changes the input. The schema of an operation only describes it, and the core is the only validator. For this reason the MCP door uses the SDK's low-level server, since the other one validates first.
- **FR-012, FR-013**: a rejection reaches the caller with all its details. Over MCP it is a tool result marked as an error, never a protocol error, because hosts often hide those from the model.
- **FR-014**: a storage failure says only that the write was not stored, with no database text, path or data.
- **FR-015**: the size of a body and the wait for a slow client are bounded.
- **FR-016**: a tool is named with a verb and a `GLOSSARY.md` term, and its description says when to use it.
- **FR-017**: the doors never launch or direct an agent.
- **FR-018, FR-019**: the doors listen only on this machine, check the `Host` header and refuse any request with an `Origin`, so a web page cannot reach them.

**Parity**

- **FR-021 to FR-023**: the check fails when an operation is missing from a door or has no parity scenario.
- **FR-025**: a new operation needs one definition and one scenario, and no code in the doors.

**Speed and concurrency**

- **FR-026, SC-003**: of two writes that cite the same version, one through each door, exactly one is accepted.
- **SC-005**: a request takes at most 100 milliseconds from end to end.

## What changed it later

- Spec 006 added MCP prompts and server instructions, which exist only on the MCP door.
- Spec 007 let the restore command open the database file while no server runs.
- Spec 011 let the doors listen outside this machine, only with authentication, and added routes that are not operations: sign-in, backups and status.
