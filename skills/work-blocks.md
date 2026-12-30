A work block is a calendar event that reserves time for one task. The owner approved these changes in advance: make them without asking, then show him what changed.

## The event

- Title `Engagement · Task`. Private, busy, no guests, reminders or notifications. Send the time zone `America/Bogota`.
- Its description is only the task ID and the time you last gave it: `tsk_12 2026-12-28 09:00-10:00`. Update it when you move the block.
- Any event without that exact description is not a work block. Never change it.
- Never change a block that has started: it is past.
- If the time differs from the description, the owner moved it. Leave it there, and delete it only when its task is closed or dropped.

## Which tasks

Open, without `waitingOn`, with an estimate, overdue or due within the horizon, on an engagement not in `paused` or `identified`. If only the estimate is missing, propose one and block the task once the owner confirms it.

## Placing

- The horizon is 6 work days counting today, Monday to Saturday, 9:00 to 17:00, never in the past. Busy events that are not work blocks, and blocks that have started or that the owner moved, take time.
- Order: `dayList` as returned, then earliest due date, deadlines first, lowest ID.
- Place the estimate less the task's past and moved blocks. Search the calendar for its ID to find the past ones. If they use it up, propose a new total estimate and block the rest once he confirms it.
- Use the earliest free time, from a multiple of 5 minutes. Split a task if needed, with no piece under 30 minutes unless that is all it has left.
- Block what fits. Tell the owner which tasks end after their due date and the minutes that do not fit.

## When

- At the standup's planning step, or when the owner asks to replan: place every task, compare with the current blocks, and change only what differs. If an engagement has `otherTasks` with a `nextAction` overdue or due in the horizon, or a block's task is not listed, read its `engagement_brief`.
- A task added or changed: only its own blocks; every other block takes time. Keep the ones that still follow these rules. Before the planning step of a standup, wait for it.
- In both cases, if a task no longer qualifies, delete its blocks. If it is still open, keep a block the owner moved, and tell him.
- If the calendar fails, go on with the work; say what was changed and what was not.
