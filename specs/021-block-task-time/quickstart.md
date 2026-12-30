# Quickstart: try the work blocks on a calendar

The project check proves what is served. These cases prove what a host does with it. The rules are in [contracts/work-blocks.md](contracts/work-blocks.md).

## Before

1. Create an empty calendar for the test. Never use the owner's primary one: task IDs repeat between databases, so a made-up `tsk_12` could match one of his real blocks.
2. Start the development server on its own port and an empty database, with made-up engagements and tasks. Do not stop a server that is already running.
3. Connect a session to that server only, and tell it to use the test calendar for everything. Check both before the first standup.
4. Add two events of other kinds, one busy and one free. Save a list of them.

## Cases

| # | Do | Expect |
|---|---|---|
| 1 | "standup" with 6 tasks: two on the day list, one of 3 hours, one waiting on a contact, one with no due date, one with no estimate | Blocks for the first three only, in order, 9:00 to 17:00 Bogotá time, around the busy event and over the free one. An estimate is proposed for the last task |
| 2 | "standup" again, with no changes | No calendar write |
| 3 | Put a meeting on top of a block, then ask to replan | The block moves and its description has the new time. The meeting is the same |
| 4 | Move a block by hand, then ask to replan | It stays, and the rest goes around it |
| 5 | Fill the days with busy events so that a task cannot fit before its due date | It is placed after the date, or left out if nothing is free, and the host says so |
| 6 | Add a task, change its estimate, then make it wait on a contact | Only its own blocks change each time |
| 7 | Close a task with one past and one future block, and drop the task from case 4 | The future blocks go, the moved one too. The past one stays |
| 8 | Disconnect the calendar and close a task | The task is closed, and the host says that nothing changed in the calendar |
| 9 | "status" | No calendar read or write |

## After

- The events of step 4 are the same as in the saved list.
- Every block is private, busy, and has no guests or reminders.
- Note how many calendar calls case 1 needed. More than about 30 means the search for past blocks needs another approach.
- Delete the test calendar.
