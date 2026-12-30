# Contract: what the standup returns and serves

Both doors return the same. An empty part is left out, as in the rest of the standup.

## New fields in `standup` and `mark_channel_checked`

```jsonc
{
  "doneToday": [{ "taskId": "tsk_41", "engagement": "Tienda Ejemplo", "title": "Enviar cotización", "estimate": 30 }],
  "nextDue": [
    {
      "taskId": "tsk_52",
      "engagementId": "eng_2",
      "engagement": "Tienda Ejemplo",
      "title": "Revisar el tema",
      "dueDate": "2026-12-05",
      "deadline": true,
      "estimate": 60,
      "waitingOn": { "contactId": "con_3", "name": "Contacto Ejemplo" }
    }
  ],
  "waitingTasks": { "count": 3, "engagements": ["Tienda Ejemplo", "Northwind Example Co"] }
}
```

- `nextDue` has at most 5 tasks. `estimate`, `deadline` and `waitingOn` are left out when the task has none.
- `engagements` names each engagement once, in alphabetical order.
- `mark_channel_checked` computes them after its write.

## Other changes in `standup`

- A channel checked today, in the owner's time zone, has `"checkedToday": true`. `lastChecked` does not change.
- When the result is shortened, a recurring note can be `{ "noteId", "text", "cut": true }`, and a block can have `"recurringLeftOut": 2` in place of `recurring`.

## `skills/standup.md`

At most 1,800 characters. The wording can change while it is built, not what it asks for.

````markdown
If the owner asked for his status, go straight to Answer. If he asked for the standup, follow these steps in order.

1. Read the day list and the alerts in this result.
2. Read the owner's calendar for today, and the meeting notes of client meetings since the last standup that have no record yet.
3. Check each listed channel since its `lastChecked`, using its `accessHint` to reach it. For a waiting engagement, check only its first channel.
4. Record anything new as a log entry or a task before going on.
5. Mark the channels you checked in one `mark_channel_checked` call. Its result has the final day list and the other parts of Answer. If you record more after it, call `standup` again.
6. Compare `total.estimate` with the owner's free time today. Say which tasks do not fit, counting from the end of the list.
7. Show any `recurring` note whose commitment is due, and propose its task.
8. Show the owner his agenda, the news and Answer. Wait for him to choose.

## Answer

1. One numbered checklist: `doneToday` first, as `1. - [x] ~~Client: task (N min)~~`, then `dayList` in its order, as `2. - [ ] Client: task (N min)`. With `waitingOn`, say who to follow up with. If nothing is open, say so and suggest a task from `nextDue`.
2. One line for `waitingTasks`: count and clients.
3. "Next due", a table of `nextDue`: due date, client, task, minutes. Mark the ones with `waitingOn`.
4. One line for the channels of step 3 without `checkedToday`, and one for a backup or budget alert. Show no other alert.
5. Last line: the next task, the first open one.

If the owner picks a task that is not due, or a reply unblocks one, propose today as its due date. A deadline keeps its date: add it at the end of the list.
````

## `skills/server-instructions.md`, the two triggers

```markdown
- When the owner says "standup", or asks to start his day, in any language, call `standup` and follow the procedure in its result.
- When the owner says "status", or asks how his day is going, in any language, call `standup` and give only the Answer its procedure describes. Do not check his calendar or the channels again. A question about one client is not this trigger.
```
