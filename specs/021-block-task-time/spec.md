# Feature Specification: Block time in the calendar for tasks

**Feature Branch**: `021-block-task-time`

**Created**: 2026-12-27

**Status**: Draft

**Input**: User description: "ENG-211"

**Linear**: ENG-211 · **Why now**: The standup compares the day's estimates with the owner's free time, but nothing reserves that time. He cannot see when he will work on each task, and others see him as free.

A **work block** is a calendar event that reserves time for one task. The host creates it during the session, through its own calendar connection. DevOS serves the rules and never connects to the calendar.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The standup plans the week (Priority: P1)

The owner says "standup". Once the day list is final, the host plans his tasks into the free time of the next 6 work days, then shows him what it created, moved and deleted.

**Independent Test**: with made-up tasks and a test calendar, run a standup, compare the blocks with the rules below, and run it again.

**Acceptance Scenarios**:

1. **Given** open tasks with estimates and a calendar with meetings, **When** the standup ends, **Then** the tasks have blocks in free time, at the right Bogotá time, with the day list first.
2. **Given** a standup that already planned, **When** a second one runs with no changes, **Then** no block is duplicated or moved.
3. **Given** a new meeting on top of a future block, **When** the owner runs the standup or asks to replan, **Then** the block moves to free time and the meeting does not change.
4. **Given** a task that does not fit before its due date, **When** the plan is made, **Then** it takes the first free slot after that date and the owner is told.

---

### User Story 2 - Blocks follow the tasks during the day (Priority: P2)

The owner adds, changes, closes or drops a task, and its blocks follow without a new plan of the week.

**Independent Test**: after a standup, do each of the four actions and compare the calendar before and after.

**Acceptance Scenarios**:

1. **Given** a planned week, **When** a task that qualifies is added, **Then** it gets a free slot and no other block moves.
2. **Given** a task with blocks, **When** its due date, estimate or waiting on changes, **Then** only its own blocks change.
3. **Given** a task with past and future blocks, **When** it is closed or dropped, **Then** its future blocks are deleted and its past ones stay.

---

### User Story 3 - the owner keeps control of his calendar (Priority: P2)

The owner moves a block by hand and it stays there. Nothing he or anyone else put in the calendar is touched.

**Independent Test**: move one block by hand, add events of other kinds, replan, and compare the calendar.

**Acceptance Scenarios**:

1. **Given** a block the owner moved, **When** the week is planned again, **Then** it stays where he put it and the rest is planned around it.
2. **Given** a block the owner moved, **When** its task is closed or dropped, **Then** the block is deleted if it is still in the future.
3. **Given** a calendar that does not answer, **When** a standup or a task change runs, **Then** the work goes on and the host says that nothing was blocked.

### Edge Cases

- A block that has already started counts as past: it is not moved or deleted.
- Past blocks use up the estimate and the task is still open: the host proposes a new total estimate, and blocks the rest once the owner confirms it.
- No free slot is left in the horizon: the task is not blocked, and the owner is told.
- The owner moved a block and its task then stops qualifying, such as by waiting on a contact: the block stays, and the owner is told.
- The standup is `shortened`: the tasks it left out are still read and planned.
- The calendar fails halfway: the host says which changes were made, and the next plan corrects the rest without duplicates.

## Requirements *(mandatory)*

- **FR-001**: The served procedures MUST tell the host when to act: plan the whole horizon at the standup, once the day list is final, and when the owner asks to replan; act on one task's blocks when it is added, changed, closed or dropped. "Status" MUST NOT read or change the calendar.
- **FR-002**: A work block MUST have the title `Engagement · Task`, be private and busy, and have no guests and no notification. Its description MUST hold only the task ID and the time the host last gave it.
- **FR-003**: Blocks MUST fall Monday to Saturday, 9:00 to 17:00 in `America/Bogota`, whatever the calendar's own time zone. 17:00 to 18:00 stays free for the unexpected. The horizon is 6 work days counting today, and nothing is planned in the past.
- **FR-004**: A task MUST be blocked only if it is open, the owner owes it, it has an estimate, and it is overdue or due within the horizon. Tasks of an engagement in `paused` or `identified` are left out. For a task with no estimate that meets the rest, the host proposes one and blocks it once the owner confirms.
- **FR-005**: The day list MUST be placed first, in the order DevOS returns, then the other tasks by earliest due date. Only events marked as busy take time.
- **FR-006**: The blocks of a task MUST add up to its estimate less its past blocks. A task can be split into blocks of at least 30 minutes; a shorter remainder gets one block of its own length.
- **FR-007**: A task that does not fit by the end of its due date MUST take the first free slot after it, and the host tells the owner.
- **FR-008**: The host MUST create, move and delete blocks without asking, then show the owner what changed. A plan with nothing to change MUST change nothing.
- **FR-009**: The host MUST NOT change an event it did not create, or a past block. A block whose time differs from the one in its description was moved by the owner: it stays, counts toward its task, and is deleted only when the task is closed or dropped.
- **FR-010**: When the standup compares the day's estimates with the owner's free time, work blocks MUST NOT count as busy, or each task would be counted twice.
- **FR-011**: DevOS MUST NOT connect to the calendar or store blocks or a calendar credential. The served text MUST name no host or product, and the standup MUST stay within its tested budget.
- **FR-012**: `GLOSSARY.md` MUST define **Work block**, and `docs/decisions.md` MUST hold the decision. It MUST say that the owner approved these changes to his calendar in advance, as they would otherwise fall under the guard on live systems.

## Success Criteria *(mandatory)*

- **SC-001**: After a standup, every task that qualifies has its full remaining estimate blocked, or the owner was told why not.
- **SC-002**: A second standup with no changes makes zero changes to the calendar.
- **SC-003**: After every case in this spec is tried, the events the host did not create are identical to before.
- **SC-004**: The full project check passes, with the standup within its budget.

## Out of scope

- A new table, enum or MCP tool. If the host's plans turn out wrong in practice, a tool that computes them is a separate issue.
- Blocking outside a session, more than one calendar, and detecting holidays.
- Hours tracking. A block is a plan, not a record of time worked.

## Assumptions

- The rules come from ENG-211, decided with the owner on 2026-12-26. The calendar is the primary one of the account the host is connected to, and its address is never written in the repository.
- The business day stays Monday to Friday for the day list, follow-ups and alerts. Saturday counts only for work blocks.
- On a Sunday, or after 17:00, planning starts at the next free work time. "Counting today" applies only when today is a work day.
- A block the owner deletes by hand comes back at the next plan if its task still qualifies, because nothing records the deletion.
- The project check can prove what is served, not what the host does. The calendar cases are tried by hand with made-up tasks on a test calendar: task IDs repeat between databases, so a trial on the owner's own calendar could touch his real blocks.
