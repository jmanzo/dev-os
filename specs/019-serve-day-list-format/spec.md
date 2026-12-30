# Feature Specification: DevOS serves the day list format and "status"

**Feature Branch**: `019-serve-day-list-format`

**Created**: 2026-12-27

**Status**: Draft

**Input**: User description: "ENG-219". Linear ENG-219, "Serve the day list format and "estado" from DevOS".

**Linear**: ENG-219 (parent ENG-216) · **Why now**: how the owner wants to see his day is written in the DEV folder and in one host's memory, so he gets it only in that folder on the Mac. In any other session he has to explain it again. ENG-221 and ENG-223 wait for this.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The standup ends in the owner's format, from any session (Priority: P1)

The owner says "standup" in any session connected to DevOS. After the checks, he sees two parts: the day list, with what he works today, and Next due, with what comes after. The last line names the next task to work.

**Independent Test**: with made-up data, run the standup from a session outside the DEV folder that has no memory of the format, and compare the answer with FR-003 to FR-007.

**Acceptance Scenarios**:

1. **Given** tasks due today and tasks due later, **When** the standup ends, **Then** the owner sees the numbered day list in the core's order, the Next due table, and the next task to work.
2. **Given** a task that waits on a contact and whose follow-up is not due, **When** the list is shown, **Then** the task is not a line, and the one-line summary counts it.
3. **Given** a task whose follow-up is due, **When** the list is shown, **Then** it is a line that names who the owner must follow up with.
4. **Given** a channel that could not be checked, **When** the standup ends, **Then** one line names it.

---

### User Story 2 - "Status" shows the day so far (Priority: P1)

During the day the owner says "status", in the same session or another one. He sees the same two parts, up to date, with what he finished today struck through at the top. Calendar and channels are not checked again.

**Independent Test**: close a task in one session, say "status" in a new one, and see the task struck through at the top.

**Acceptance Scenarios**:

1. **Given** a task closed today in another session, **When** the owner says "status", **Then** it is at the top, checked and struck through, and the next task is the first one still open.
2. **Given** a day with no standup yet, **When** the owner says "status", **Then** he gets both parts, and one line says that the channels have not been checked today.

---

### User Story 3 - Each rule lives in one place (Priority: P2)

The owner changes a rule once and every session follows it. When he has a new idea, one written rule says where it goes.

**Independent Test**: compare the DEV instructions with the text DevOS serves, and follow the pointer from `AGENTS.md` to the rule for new ideas.

**Acceptance Scenarios**:

1. **Given** the feature is released, **When** the DEV instructions are read, **Then** they repeat nothing that DevOS serves, and every rule DevOS does not serve is still there.
2. **Given** a new idea, **When** an agent starts from `AGENTS.md`, **Then** it reaches the rule in `docs/decisions.md` and gets one destination.

### Edge Cases

- Nothing is left for today: the answer says so and suggests what to work ahead on, from Next due.
- The owner picks a task that is not due, or a client's reply unblocks one: the host proposes today as its due date, and once the owner confirms, the core puts it on the list. A deadline keeps its date, so it is added to the end of the list in that session only.
- The standup is over its budget and gets shortened: both parts are still complete.
- Fewer than 5 tasks have a later due date: the table shows the ones there are. With none, one line says so.
- A task was closed today and the close was voided: it is open again and not struck through.
- A deadline due the next business day is already on the day list: Next due does not repeat it.

## Requirements *(mandatory)*

- **FR-001**: The server instructions MUST have "status" as a trigger, next to "standup". The same request in any language MUST work for both, and a question about one client MUST NOT count as "status". The format MUST be served by DevOS and MUST name no host.
- **FR-002**: "Status" MUST use the existing standup read, without repeating the calendar and channel checks. This feature adds no MCP tool.
- **FR-003**: The day list MUST be shown as one numbered checklist: first the tasks closed today, checked and struck through, then the open ones in the core's order. Each line has the client, the task and its estimate in minutes, when it has one.
- **FR-004**: Every open task that the core puts on the day list MUST be a line, and one that waits on a contact names that contact. All other tasks that wait on a contact MUST be summed up in one line, with their number and the clients' names.
- **FR-005**: Next due MUST be a table of the 5 open tasks with the nearest due date after today that are not on the day list, with due date, client, task and minutes. It marks the ones that wait on a contact.
- **FR-006**: Next due and the waiting summary MUST cover every open engagement except those in `identified` or `paused`.
- **FR-007**: After the two parts, one line MUST name any channel not checked today, and the last line MUST name the next task to work. The agenda, the news and which tasks do not fit today MUST still reach the owner in the standup, before the two parts. Next due replaces the list of alerts, except a failed or missing backup and an exceeded budget, which get one line.
- **FR-008**: The core MUST compute the tasks closed today, Next due and the waiting summary. No host works them out, and "today" is in the owner's time zone.
- **FR-009**: What the owner sees at the end of the standup MUST include what was recorded during it, in both parts.
- **FR-010**: The standup MUST stay within its tested budget of 30,000 characters. When it is shortened, everything FR-003 to FR-005 need MUST stay whole.
- **FR-011**: The "Scope" section of `docs/decisions.md` MUST hold the rule for where a new idea goes, from ENG-216, with no client data and no paths of the owner's Mac. `AGENTS.md` MUST point to it.
- **FR-012**: After the release, the DEV instructions MUST lose what DevOS serves, and only that. The owner sees the change before it is applied.

## Success Criteria *(mandatory)*

- **SC-001**: "Standup" and "status" give both parts in this format from a session outside the DEV folder, with no explanation from the owner.
- **SC-002**: A task closed in one session is struck through in the next "status" of any other session.
- **SC-003**: The worst-case standup is within 30,000 characters, with both parts whole.
- **SC-004**: No rule is in both the DEV instructions and the text DevOS serves, and no rule was lost.

## Out of scope

- Changing which tasks the core puts on the day list, or their order.
- Moving client and tone rules out of the host's memory (ENG-221), and moving the client folders (ENG-223).
- The pointers to the new-idea rule from the other places that ENG-216 names.

## Assumptions

- The owner decided on 2026-12-27 that the trigger ENG-219 calls "estado" is "status", so both main words are English, and that each one works in any language.
- The owner decided on 2026-12-27 that a follow-up that is due is a line of the day list, and that Next due also covers `contacted`, `proposal` and `waiting`. Both go further than the text of ENG-219.
- Today the standup does not return the tasks closed today, and it drops due dates when it is shortened. That is why the core must change, not only the served text.
- Next due replaces the alerts because the DEV instructions say so today. The core still computes them, and `no_open_task` and `no_log_entry` stay in the result for the host to act on.
- A dropped task is not a done task, so it is not shown.
- The DEV instructions hold rules that DevOS does not serve, such as the client's own approval for a change to a live system. They stay there.
- "Next due" enters `GLOSSARY.md` in this change. The feature adds no table, enum or event type, and the plan confirms the counts.
- The release and the edit of the DEV instructions are separate steps, each with the owner's yes.
