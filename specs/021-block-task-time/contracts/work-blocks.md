# Contract: the work block and the text that serves it

Hosts depend on the served fields, and the blocks already in the calendar depend on the format of the description. The wording can change while it is built, not what it asks for.

## Where each text is served

Both doors return the same. A rejected write carries none of them.

| Result | `procedure` | `workBlocks` |
|---|---|---|
| `standup` | `standup.md` | `work-blocks.md` |
| `add_task`, `change_task` | none | `work-blocks.md` |
| `close_task` | `close-task.md` | `end-blocks.md` |
| `close_task` with `nextTask` | `close-task.md` | `end-blocks.md`, a blank line, `work-blocks.md` |
| `drop_task` | none | `end-blocks.md` |

`append_events` and `mark_channel_checked` serve neither. The next standup corrects the blocks of a task changed through `append_events`.

## The description of a block

One line and nothing else: the task ID, the date, and the start and end the host last gave it, in `America/Bogota`.

```text
tsk_12 2026-12-28 09:00-10:00
```

An event with any other description is not a work block. A block whose real time differs from this line was moved by the owner.

## `skills/work-blocks.md`, at most 2,400 characters

````markdown
A work block is a calendar event that reserves time for one task. The owner approved these changes in advance: make them without asking, then show him what changed.

## The event

- Title `Engagement · Task`. Private, busy, with no guests, reminders or notifications. Always send the time zone `America/Bogota`.
- Its description is only the task ID and the time you last gave it: `tsk_12 2026-12-28 09:00-10:00`. Update it when you move the block.
- Any event without that exact description is not a work block. Never change it.
- Never change a block that has started: it is past.
- If the time differs from the description, the owner moved it. Leave it there, and delete it only when its task is closed or dropped.

## Which tasks

Open, without `waitingOn`, with an estimate, overdue or due within the horizon, on an engagement not in `paused` or `identified`. If only the estimate is missing, propose one.

## Placing

- The horizon is 6 work days counting today, Monday to Saturday, 9:00 to 17:00, never in the past. Busy events and the blocks the owner moved take time.
- Order: `dayList` as returned, then earliest due date, deadlines first, lowest ID.
- Place the estimate less the task's past and moved blocks. Search the calendar for its ID to find the past ones. If they use it up, propose a new total estimate.
- Use the earliest free time, starting on a multiple of 5 minutes. Split a task if needed, with no piece under 30 minutes unless that is all it has left.
- Tell the owner which tasks end after their due date and which do not fit.

## When

- At the standup's planning step, or when the owner asks to replan: place every task, compare with the blocks there are, and change only what differs. Delete the blocks of tasks that no longer qualify. If an engagement has `otherTasks` with a `nextAction` due in the horizon, or a block's task is not listed, read its `engagement_brief` first.
- A task added or changed: only its own blocks. Keep the ones that still follow these rules. Before the planning step of a standup, wait for it.
- If the calendar fails, go on with the work and say what was not blocked.
````

## `skills/end-blocks.md`, at most 450 characters

````markdown
Delete the work blocks of this task that have not started, even one the owner moved. They are the calendar events whose description is only its ID and a time, such as `tsk_12 2026-12-28 09:00-10:00`. Change no other event and send no notification. The owner approved this in advance: do not ask, tell him what you deleted. If the calendar fails, say so and go on.
````

## `skills/standup.md`, cap from 1,800 to 1,900 characters

- Step 2 reads the calendar "for the next 6 work days".
- Step 6 compares with the free time "not counting work blocks as busy".
- New step 8: "Plan the work blocks with `workBlocks`." The last step becomes 9 and also shows what changed in the calendar.

## `skills/server-instructions.md`, one new trigger

```markdown
- When the owner asks to replan his time, call `standup` and follow only its `workBlocks`.
```

The "status" trigger does not change: it already gives only the Answer and leaves the calendar alone.
