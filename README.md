# DevOS

DevOS is the system one freelance developer uses to run client work with an AI assistant. Client details end up scattered across chats, notes and spreadsheets, and the next step gets lost between them. DevOS keeps the organizations, the engagements and the tasks in one record, and starts each working day with the list of what needs attention.

## How it works

- **Event log.** Every change is an event that is never edited or deleted. A correction is a new event that voids an earlier one, and the current state is computed from the events.
- **MCP server.** One server holds the record in a single SQLite file and exposes it through MCP and HTTP doors built from the same list of operations. The server enforces every rule, and it serves its own procedures: the standup, the engagement brief and the steps for each task.
- **Claude as the interface.** There is no app to learn. The owner writes "standup" in a chat, sees the day list, works through the tasks one at a time, and each one leaves a record when it closes.
- **Fly.io.** Production runs on one always-on machine. Sign-in goes through GitHub, for one account only.
- **Daily backups.** The server backs up the database every day, keeps each backup for 30 days, and the owner's Mac pulls the latest one daily. A restore has been tested.

## How it is built

- **Decisions.** `docs/decisions.md` records what was decided and why, and `.specify/memory/constitution.md` holds the rules that override everything else.
- **Tests.** Every change starts with a failing test. `pnpm check` runs the type check, the lint, the unit and integration tests and the budget of the daily reads, and `main` accepts a commit only after it passes.
- **Agent workflow.** Each feature goes through a light Spec Kit cycle: a short spec, a plan, a task list and the implementation, with an AI agent doing the work and the owner approving each step. The finished specs stay in `specs/` as history.

## Terms

DevOS is a personal system, shared as-is, with no support. It is built for one person's workflow, and it may not fit yours. The code is under the [MIT license](LICENSE).
