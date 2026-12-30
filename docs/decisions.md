# DevOS decisions

The decisions in force, by topic: what was decided and why. Terms are in `GLOSSARY.md`, the rules of the build in `.specify/memory/constitution.md`, and the production steps in `docs/production.md`.

A new decision is added here, in the change that needs it. A decision that no longer holds is replaced, not kept. Only the decisions that code or tests cite by ADR number keep that number.

**Current counts**: 10 tables, 6 enums, 20 MCP tools. The plan of a feature that changes them updates this line.

## Scope

- **ADR 0013: one user, one session, no agent roles.** The owner works through one host session at a time, and it sees every engagement. A write carries no actor, because with one user it records nothing. Roles, QA, approvals, milestones and drafts were removed, and with them the subject kind `agent`: none of them served the daily flow.
- **Spend and payment are client work.** DevOS records what was paid to get clients and what an engagement paid, in USD, to know which source pays off. General expenses, taxes, invoices, money owed and forecasts stay out: DevOS is not bookkeeping.
- **A client enters DevOS as an engagement.** `add_engagement` registers the organization, its contact and the engagement in one call, in `conversation` unless the owner gives another open stage. It is rejected when the organization is marked do not contact or has an open engagement in the same service line. `append_events` does not apply those two rules.
- **DevOS sends nothing.** Bulk prospecting, message templates, automatic sending and writes on a schedule are out. The host drafts and the owner reviews and sends.
- **Prospecting stays in Outreach OS.** DevOS manages the clients and prospects the owner already has. It had leads and touches for a short time, and their tools and procedure were removed.
- **Stored leads are history.** The core rejects a new lead or touch event, and a void of a stored one, with `retired_type`. The types stay registered and the `lead` table stays, because stored events must stay readable. `read_subject` still shows an organization's leads, and their service lines, sources and channel names still count as values in use.
- **Hours are not tracked.** A weekly cap is a note of kind `contract`.
- **Where a new idea goes.** Process is versioned, and client files are only stored, so each place holds one kind of thing. Answer in order, and the first yes wins:
  1. Is it a file of one client? The client folders on the owner's Mac.
  2. Is it a rule of one client? A note of kind `rule` in DevOS.
  3. Does it record, order or remind of client work? The DevOS code.
  4. Does it read or change Shopify stores? Vale, the owner's store tool.
  5. Is it the owner's way of doing something, such as prospecting, writing or coding? His private process repository.
  6. Does it apply only to this Mac? The host's memory.

  If nothing fits, ask the owner before creating anything. A yes says where the idea goes, not that it is approved: a new table or MCP tool still needs its own justification.

## Records and writes

- **Records are append-only.** Nothing is edited or deleted. A change is a new event, and a correction is an event that voids an earlier one, which stays visible. No host can overwrite or lose earlier information. A closed engagement stays readable and can still receive events.
- **Entity rows are immutable.** A row holds its identity and the facts known at creation. Everything later is an event, and current state is computed from the events. So entity states are event types, not enums.
- **Each event belongs to one subject with its own version.** The subject is an engagement, organization, contact or source. Its version is the sequence of its latest event, or 0. A write cites it and is rejected when it is stale, and it never changes the version of another subject.
- **A creation event writes the entity row.** The store assigns the ID from the event's sequence, such as `eng_12`, in the same transaction. IDs are never invented by a host and are the same on a fresh database. A creation event cannot be voided: the record is marked `created_in_error`.
- **ADR 0020: a composed write creates records and uses their IDs.** `add_engagement` runs several one-subject writes in one transaction, and a later step uses the IDs of the earlier ones. The first rejection rolls back all of them, so no half-made record is left. Each step has its own key, so a retry returns the first result. A check can run before the first step, in the same transaction, for what no step can check. It is skipped on a retry, because what the first call wrote would block it.
- **`add_engagement` checks the version of an existing organization, although it writes no event on it.** The host decided from what it read there, such as its open engagements and its do-not-contact mark. If the organization changed since, the host must read it again.
- **A source is a subject with no row.** Its ID is the slug of its text, and the core derives it, because a host would get it wrong. `add_spend` is the only write that takes text in place of an exact ID.
- **Event types are a registry in code, not an enum.** Stored events must stay readable, so a type that shipped only gains optional fields.
- **The write tools are named for an intent**, such as `close_task`, over the one validated path that `append_events` exposes. One call replaces several events built by hand, which costs less context and leaves fewer ways to be wrong.
- **The core validates, and the doors never do.** A rule lives in one place, so both doors reject the same write. A rejection is logged without its data and is never stored.
- **Migrations only go forward.** An applied one is checksummed and never edited, so every database has the same history.
- **Growth is justified, not capped.** A plan justifies each new table, enum or MCP tool and gives the counts before and after. Outreach OS grew without anyone deciding it should.

## Work model

- **A task is small.** It has a title, an optional due date, a deadline flag, an optional contact it waits on and an optional estimate. It is open until done, with a summary, or dropped, with a reason. It has no acceptance criteria, evidence or dependencies.
- **Every wait is on a task**, never on the engagement, so it has a title and a date.
- **An estimate is minutes, from 5 to 480.** A number can be added up against the owner's free time; a size cannot. A longer task is split.
- **Longer text is a document.** Notes and log entries have length limits, so current state cannot grow into prose. DevOS holds the path of the file, never its content.
- **A document's title can be corrected, its path cannot.** The file is the same, so `document_changed` keeps its ID and its place in the list. Retiring it and registering it again would give it a new ID. A correction can be voided, a registration cannot.
- **A recurring commitment is a note** of kind `recurring`. The host proposes the task when it is due, and nothing creates tasks on a schedule.
- **An engagement has a contract** once it has been `active` or has a contract date in force. Before that it is a prospect.
- **Do not contact** is a mark on the organization, and `add_engagement` is rejected while it is in force. Its open engagements do not change.

## The day list

The standup returns every task that needs attention today, in the order to work them. A top 3 hid the rest of what was due. The core orders it on each standup and never stores it, so no host decides the order.

- **What is on it**: a task that is overdue, due today, a deadline due the next business day, or a follow-up due. A follow-up is due when the task has waited on a contact for 3 business days, from the start of the wait or the latest log entry on the task, whichever is later.
- **Levels.** A task takes the highest one it meets:
  1. a deadline overdue or due today;
  2. overdue or due today, on an engagement with a contract;
  3. a follow-up due;
  4. a deadline due the next business day;
  5. overdue or due today, on a prospect.
- **The daily reads have a tested budget**: 30,000 characters for the standup and 15,000 for a brief. Over it, they shorten what is not due today and say so.
- **Within a level**, the shortest estimate comes first and a task with no estimate comes last. Ties go to the overdue task, then the earlier due date, then the order added. A weighted score was rejected, because no one could say why a task came third.
- **A business day** is Monday to Friday in `America/Bogota`. Holidays are not counted.
- **The host plans the work blocks, and DevOS never stores them.** A work block reserves calendar time for one task. DevOS has no connection to the calendar and no credential for it, and only the host sees the free time. The host finds its own blocks by their description, so nothing about them needs a record.
- **Saturday counts only for work blocks.** The owner works on Saturdays, but his clients may not, so the day list, follow-ups and alerts keep Monday to Friday.
- **What arrives through a channel is recorded first.** `mark_channel_checked` then returns the list ordered again.
- **The day has three more parts**: the tasks closed today, Next due, and a summary of the other tasks that wait on a contact. The core computes them for `standup` and `mark_channel_checked`, so no host works them out, every session shows the same day, and a shortened standup still has them whole. Next due and the summary leave out engagements in `identified` and `paused`.
- **The triggers are "standup" and "status", in any language.** The host understands the request, so the text names each one in English and lists no translations. A question about one client is not "status".
- **"Status" has no tool of its own.** It calls `standup` and shows only its Answer. A second tool would return the same data, and a second text would put the format in two places.
- **Next due replaces the list of alerts** in what the owner sees. Only a failed or missing backup and an exceeded budget are shown, in one line. The core still computes the others, for the host to act on.
- **Recurring notes are the last thing shortened**: first cut to 140 characters, then replaced by their number. The engagement brief has them whole.
- **Missing records are an alert on the engagement**: an `active` engagement with no log entry in 5 business days.

## The served process

- **The server serves the process.** Triggers and guards are in the MCP server instructions, and each procedure comes in the result of the tool that starts it. The text lives in `skills/` and names no host, so any host that can call a tool gets the same process. MCP prompts are only aliases.
- **The rules for work blocks come with each result that needs them**: the standup and the four tools that change a task, in `workBlocks`. A session that never ran a standup still has them, and the instructions stay short for the sessions that do not. A host reads the text again on each change, because the server keeps no sessions.
- **The owner approved the changes to his work blocks in advance.** The calendar is his own, and the host changes only the events it created. So the guard on live systems does not stop them: the host makes the change, then shows it.
- **There is no close-out procedure.** Work is recorded as it happens.
- **How the owner's setup opens a channel** is a short access hint on that channel, never part of a procedure.
- **English is the default language of the whole platform**: the conversation, every record, client-facing text, the commands and the sign-in pages. The owner practices English by working in it, and each Spanish text took him out of the practice. The rule is served, so no host needs its own.
- **Spanish in a session is a request, not a setting.** It lasts for that session and changes only the conversation.
- **Stored text is not translated.** Records are append-only. Sources, service lines and channel names in use are reused exactly as stored, because the acquisition report groups by source, and a translated name would split its cost and ROI in two.
- **The core does not check the language of a text.** The host follows the served rule, and a name or a quote may be in any language. The project check covers only the served text and the messages in the code.
- **Two texts of the code stay in Spanish, because they are data**: the log entry of an import, which a repeated import must send exactly as stored, and the first line of a frozen file, which is how it is recognized.

## Technology and doors

- **TypeScript on Node 26**, run directly with no build step, so only erasable syntax is used. Vitest, ESLint and `tsc` check it. The MCP TypeScript SDK is the reference one, and one typed language covers everything.
- **SQLite, one file, one owner process.** One user and little data need no database server. `better-sqlite3` is synchronous, so a write is one transaction with nothing in between.
- **ADR 0017: restore is the owner while it holds the lock.** The server and `src/cli/restore.ts` are the only callers of `openOwnedDatabase`. Restore needs the server stopped, and the lock on the database is the only reliable proof of that. It swaps whole files and keeps the replaced one.
- **One HTTP server carries both doors**, `/operations` and `/mcp`, generated from one operation list, so they cannot differ. There is no stdio server, because each client would start its own process and open the file.
- **The doors leave loopback only with authentication**; without it, the server refuses to start. DevOS is its own OAuth server and delegates the sign-in to GitHub, for the owner's numeric account ID only. It registers clients dynamically, because Claude does, and accepts only the callbacks of Claude and loopback. A hosted identity provider would be a third party for one user.
- **Each automation has its own token**, a Fly secret that is revoked by removing it. It reaches the operations, `/status` and `/backups`. The owner's sessions are accepted only on `/mcp`.
- **Nothing about authentication is in the database.** Tokens are signed with one key, last 1 hour and are renewed for up to 30 days at a time. Replacing the key ends every session. The caller is logged, never recorded on events.
- **A request with an `Origin` header is refused** on the doors, so no web page can reach them. If Claude ever sends one, its origins may be accepted on `/mcp` only, with a valid session.

## Data and production

- **Production runs on one Fly Machine with a volume**, always on. On the Mac, DevOS stopped when the Mac did, and claude.ai and the phone could not reach it.
- **The data is never in one place.** Fly keeps snapshots for 14 days, the server keeps a daily backup for 30 days, and the Mac pulls the latest one every day. An alert shows when one fails or is not pulled.
- **The live file never sits in a synced folder**, because the sync corrupts it.
- **DevOS handles no credentials.** The server's own secrets live only as Fly secrets, and the Mac's token in its Keychain.
- **An engagement whose NDA forbids storage at a third party stays out.** Records are written in general terms, and confidential content goes in a file in the engagement folder.
- **The server does not see the Mac's files.** It checks paths by their form only, and `devos check-paths` on the Mac lists what is missing.
- **A release is one command**, `pnpm release`, from a clean and pushed `main`. Nothing deploys on its own.
- **The checkout's server is for development only**, on loopback, with its own database.

## The public repository

- **The public repository starts from one commit.** The history of the first repository, and the diffs of 11 of its pull requests, hold client names and the path of the owner's Mac. Cleaning the files does not clean either one, and rewriting the history would leave the pull requests as GitHub keeps them. So the cleaned files were published as `dev-os`, with no earlier commit.
- **The first repository stays private, as `dev-os-archive`.** Its history and pull requests stay as they are, and nothing is pushed to it again.
- **The owner's folder knows only the public repository.** `origin` is its one remote, and the branches with the earlier history were removed from it, so no push can publish them. They are kept in a private backup outside the folder. This replaces FR-013 of spec 022, which kept the archive as a second remote.
- **The owner's name is written "the owner" in the repository.** A rule test fails the project check when a tracked file holds the name. It stays only in the copyright line of the license and as the author of the commits.
- **`main` of the public repository requires the project check.** GitHub allows this on a public repository of the Free plan. The guard on the Mac stays, and it is the one that checks the timing tests.
