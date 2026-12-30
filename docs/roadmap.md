# DevOS roadmap

**Goal**: run the owner's daily flow on modeled data. He writes "standup", sees what is pending, picks tasks, completes them one at a time, and each one is recorded as it happens.

The work itself is in the Linear project DevOS (team ENG). A shipped spec is history: the rules in force are in the constitution and `docs/decisions.md`.

## Shipped

| Spec | What it delivered |
|---|---|
| 001 | Repository, project check, migrations and made-up fixtures |
| 002 | Append-only event store, with versions, voids and retries |
| 003 | HTTP and MCP doors from one operation list |
| 004 | Organizations, contacts, engagements and channels |
| 005 | Tasks, notes, documents and the intent tools |
| 006 | Standup with the day list, engagement brief and the process served by the server |
| 007 | Import, daily backup, restore, and the cutover from the markdown files |
| 008 | Import check that refuses a second engagement channel before the load |
| 009 | Spend, payments, and acquisition cost and ROI by source |
| 010 | Leads, touches and conversion into an engagement |
| 011 | Production on Fly.io, GitHub sign-in, and a daily backup on the Mac |
| 012 | Project check on GitHub for every pull request |
| 013 | Tests that reach only the servers they start |
| 015 | Correcting the title of a registered document |
| 016 | Short docs and a light Spec Kit |
| 017 | Registering a client in one call, and prospecting removed |
| 018 | A restore drill test that other tests cannot make fail |
| 019 | The day list format and "status" served to any session, with the tasks done today and Next due |
| 020 | English as the default language: the conversation, every new record, the commands and the sign-in pages |
| 021 | Work blocks: the host reserves calendar time for each task, with rules served by the standup and the task tools |

## Now

- 022, the public repository `dev-os`, which starts from one commit of the cleaned files (ENG-142). The first repository stays private as `dev-os-archive`.
- **Paused**, on its own branch: 014, autonomous dispatch after the standup (ENG-158). It stays in the archive. If it resumes, only its changes move to `dev-os`, after both scans.

## Next

- Nothing planned.

## Later, each with its own decision

- Hours tracking, if the owner's use of it becomes precise enough to model.
- Automations through the HTTP door.
- The prospecting tickets (ENG-145 to ENG-148) no longer apply here: DevOS has no prospecting tools since 017, and prospecting stays in Outreach OS.
