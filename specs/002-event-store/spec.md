# 002: Append-only event store

**Status**: History: shipped, may be out of date.

**Built**: November 2026.

## What was built

The one place where every change in DevOS is recorded, and the one path that writes to it:

- the `event` table, where the database itself refuses an update, a delete or a replace;
- a store with two operations: `append` one write, and `read` one subject's events;
- a version for each subject, idempotency keys, and voids;
- a registry of event types, with a record of the shapes that shipped;
- a local log of rejected writes.

## Why

The owner has to trust what DevOS holds. If a stored event can be edited, or a half-applied write can be left behind, no other guarantee is worth much. These rules were built before any domain record, so every later spec inherits them.

## Main rules

**Nothing is edited (append-only)**

- **FR-005, FR-006**: no operation updates or deletes an event, and database triggers refuse it too, including from outside the core. `INSERT OR REPLACE` is refused because it hides a delete.
- **FR-007**: every domain table must carry the same three triggers, or the check fails and names the table.

**Versions**

- **FR-004**: an event belongs to exactly one subject, with a kind and an exact ID.
- **FR-008**: a subject's version is the sequence of its latest event, or 0 when it has none.
- **FR-009 to FR-011**: a write cites the version. A stale write stores nothing and gets back the current version and up to 50 of the events it missed. The check and the append are one step, so two writes that cite the same version never both pass. A write to one subject never changes another's version.

**Idempotency**

- **FR-012 to FR-014**: every write carries a key that is unique in the store. The same write again returns the first result, even when its version is now stale. The same key with other content is a `key_conflict`.
- **FR-015**: a rejected write does not use up its key.

**One validated write path**

- **FR-016**: all events are stored through `append`, and a test scans the code for any other insert.
- **FR-017**: only registered event types are accepted, with exactly the fields they define.
- **FR-017a**: a shipped type may only gain optional fields. Any other change is a new event type. A committed record of the shapes only grows, and the check compares it with the one on `main`.
- **FR-018, FR-019**: a write carries 1 to 100 events for one subject, and all are stored or none. A rejected write leaves the store exactly as it was.
- **FR-020a**: each rejection is one line in the local log, with its reason, subject, event types and key, and never the data. Nothing about it goes in the database.

**Voids**

- **FR-021, FR-022**: a correction is an `event_voided` that cites an earlier event of the same subject and gives a reason. A void cannot be voided: the content is written again.
- **FR-023**: the voided event stays stored and readable, marked as voided.

**Reads**

- **FR-024, FR-025**: a read returns one subject's events and its version. No read crosses subjects.
- **SC-006**: with 10,000 events on a subject, a write takes under 50 milliseconds.

**Names**

- **FR-026**: every event type is a `GLOSSARY.md` term.

## What changed it later

- Spec 004 added the check that a subject exists, and the IDs that the store assigns.
- Spec 005 added a batch that writes several existing subjects under one key. Spec 010 added composed writes, whose steps can use the IDs of the records they create.
- Spec 005 also removed the subject kind `agent`. The plan to record who wrote each event was dropped with the agent roles.
- Spec 009 added the subject kind `source`.
- Spec 010's search, and the standup of spec 006, read across subjects through their own operations. The store itself still does not.
