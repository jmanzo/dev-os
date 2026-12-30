# 005: Work model

**Status**: History: shipped, may be out of date.

**Built**: November 2026.

## What was built

The work that happens on an engagement:

- three tables, `task`, `note` and `document`, and the log entry, which is only an event;
- the enum `note_kind`: `rule`, `decision`, `contract`, `recurring` and `access`;
- the engagement folder, and for each channel its last check and an access hint;
- nine write tools named for an intent: `add_task`, `change_task`, `close_task`, `drop_task`, `add_note`, `retire_note`, `add_log_entry`, `add_document` and `mark_channel_checked`;
- the removal of the subject kind `agent`, which was never used.

## Why

The owner's work lived in markdown logs that grew without limit and lost information. This spec gave it a model with short texts, tasks that cannot close in silence, and one call for each thing the owner does.

## Main rules

**Tasks**

- **FR-001, FR-002**: a task has a title, an optional due date, a deadline flag and an optional contact it waits on. It changes only through events, and its row stays as created.
- **FR-003**: a task is open until it is closed or dropped, and then accepts no more changes.
- **FR-004**: a task waits only on a contact linked to its engagement. With no contact, the owner owes it.
- **FR-005**: a contact cannot be unlinked while an open task waits on them.
- **FR-006**: every wait is on a task. The older `waiting_on_set` and `waiting_on_cleared` stay registered, and a new one is refused.

**Closing and dropping**

- **FR-007, FR-010**: a close needs a summary and a drop needs a reason. Each is stored as a log entry on that task, in the same transaction.
- **FR-008, FR-009**: `close_task` can add the next task. If any part is invalid, nothing is stored. It returns the open tasks that remain, and a retry returns the same list.
- **SC-003**: no stored close or drop lacks its log entry, whichever operation wrote it.

**Notes and log entries**

- **FR-011 to FR-013**: a note has one kind and is in force until it is retired. A retired note stays stored, and its replacement is written in the same transaction.
- **FR-014**: a log entry has no kind and no row, because nothing edits it or refers to it. A wrong one is voided.

**Documents**

- **FR-015 to FR-017**: a document is a path inside the engagement folder and a title, never its content. A path that is absolute, contains `..` or leaves the folder is refused.

**Channels**

- **FR-018**: the server's clock sets the time of a check.
- **FR-019**: an access hint can change without changing the channel's value.
- **FR-020**: `mark_channel_checked` covers several channels and subjects in one transaction, and cites the version of each subject. One problem refuses the whole call.

**The intent tools**

- **FR-021, FR-022**: they are on both doors and only build a write for the validated path. The events are the same as those of the matching `append_events` call, so the rules cannot differ.
- **FR-023, SC-001**: each one takes exact IDs, a key and the version it read. Each is tested for a stale version, a retry, an invalid input and a text over its limit.

**Limits and names**

- **FR-024**: a text is measured in code points, after it is trimmed and normalized, on every path. The limits are 280 for a note, 600 for a log entry, 120 for a title or an access hint, and 500 for a path.
- **FR-025, FR-026, SC-005**: the kind `agent` left the schema, the doors and the shipped record. This was the one time the record lost something, and every stored event was kept.
- **FR-028**: these writes are accepted on a closed engagement and refused on one marked `created_in_error`.
- **FR-030**: the creation of a task, note or document cannot be voided.

**Migrations**

- Each migration runs with foreign keys off, and all of them are checked before the commit. Without this, a table that others refer to could not be rebuilt.

## What changed it later

- Spec 006 added the reads of the daily flow, `standup` and `engagement_brief`.
- Spec 011 moved the server off the Mac. It now checks the form of a folder or a path, and `devos check-paths` looks for the files.
