# 006: Reads and served process

**Status**: History: shipped, may be out of date.

**Built**: November 2026.

## What was built

The two reads of the daily flow, and the process that tells a host how to use them:

- `standup`: the day list, one block for each open engagement, the alerts and the steps to follow;
- `engagement_brief`: what the owner needs to work on one engagement;
- an optional estimate on a task;
- the server instructions, two procedures and two prompts, all written in `skills/`.

## Why

A standup used to read 12 markdown logs, 556 KB in all, before opening a single channel, and the host decided by itself what was urgent. Now it is one small read, in an order that the core computes. The process moved into the server so that any host gets the same one.

## Main rules

**Dates**

- **FR-001**: "today" is the date in `America/Bogota`, from one clock that the tests can fix. A business day is Monday to Friday.

**The day list**

- **FR-002 to FR-005**: which tasks are on it, their five levels and their order. The full rule is in `docs/decisions.md`. A task that waits on a contact is listed only as a follow-up, unless it is a deadline.
- **FR-003**: a log entry that names the task restarts its follow-up clock, so the same follow-up does not come back the next day.
- **FR-006, FR-007**: each task carries what a host needs to act on it. The list gives the sum of the estimates and the number of tasks without one.
- **FR-008, FR-017**: the day list and the alerts are computed on each read and never stored.

**The estimate**

- **FR-009, SC-004**: whole minutes from 5 to 480, checked on every write path. The range is in the registry of event types, so the shipped record and the tool schemas show it too.

**Blocks and channels**

- **FR-011**: an engagement in `identified` or `paused` gets one line, and any other open one gets a full block.
- **FR-012**: the blocks follow the order of the day list.
- **FR-013, FR-018**: a channel is listed once, under its owner and in the shape that `mark_channel_checked` takes. That tool returns the day list ordered again and the channels still not checked today.

**Alerts**

- **FR-014**: an `active` engagement with no log entry in 5 business days.
- **FR-015**: an open engagement with no open task, unless it is paused.
- **FR-016**: a channel not checked since the previous business day.

**Budgets**

- **FR-020**: no read returns the full history.
- **FR-021, FR-022**: the standup has at most 30,000 characters, counted as 10,000 tokens, with its procedure. When it does not fit, it shortens what is not due today, in a fixed order, and says so. The day list, the channels and the alerts are never shortened.
- **FR-022a**: the brief has at most 15,000 characters.
- **FR-023**: these results leave out null and empty fields.
- **SC-001**: both budgets are tested on a worst case and on a realistic one, which must come back whole.

**The brief**

- **FR-024, FR-025**: it takes only an exact ID. It gives the 10 newest log entries and the 20 newest documents, and accepts a closed engagement.

**The served process**

- **FR-019, FR-028**: a procedure comes in the result of the tool that starts it, word for word from its file.
- **FR-030**: the server instructions hold the triggers, the language rule and the guards.
- **FR-032**: no text in `skills/` names a host or an application, and the check fails if one does.
- **FR-033**: the prompts `standup` and `brief` are only aliases. `brief` takes a name, and tells the host to find the exact ID or to ask the owner.
- **FR-034**: the kinds of alert are `GLOSSARY.md` terms.

## What changed it later

- Spec 007 added the alert `backup_failed` and the procedure for the cutover, and spec 011 the alert `backup_not_pulled`.
- Spec 010 added a procedure for prospecting. The standup does not read leads.
