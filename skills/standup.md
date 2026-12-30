If the owner asked for his status, go straight to Answer. For the standup, follow these steps in order.

1. Read the day list and alerts in this result.
2. Read the owner's calendar for the next 6 work days, and client meeting notes since the last standup with no record yet.
3. Check each listed channel since its `lastChecked`, using its `accessHint` to reach it. For a waiting engagement, check only its first channel.
4. Record anything new as a log entry or a task before going on.
5. Mark the channels checked in one `mark_channel_checked` call. Its result has the final day list and the other parts of Answer. If you record more after it, or marked none, call `standup` again.
6. Compare `total.estimate` with the owner's free time today, not counting work blocks as busy. Say which tasks do not fit, counting from the end of the list.
7. Show any `recurring` note whose commitment is due, and propose its task.
8. Plan the work blocks with `workBlocks`.
9. Show the owner his agenda, the news, what changed in the calendar and Answer. Wait for him to choose.

## Answer

1. One numbered checklist: `doneToday` first, as `1. - [x] ~~Client: task (N min)~~`, then `dayList` in its order, as `2. - [ ] Client: task (N min)`. With `waitingOn`, say who to follow up with. If nothing is open, say so and suggest a task from `nextDue`.
2. One line for `waitingTasks`: count and clients.
3. "Next due", a table of `nextDue`: due date, client, task, minutes. Mark the ones with `waitingOn`. Without `nextDue`, one line says nothing is due later.
4. One line for the channels of step 3 without `checkedToday`, and one for a backup or budget alert. Show no other alert.
5. Last line: the next task, the first open one.

If the owner picks a task that is not due, or a reply unblocks one, propose today as its due date and clear its `waitingOn`. A deadline keeps its date: add it at the end of the list.
