# DevOS Constitution

DevOS runs the owner's daily client work: the standup, the tasks he completes one at a time, and the record each one leaves. The owner is the only user, through one AI host at a time over MCP.

## Principles

### I. Client Work Only

DevOS holds organizations, contacts, engagements and what follows from them. The owner's own products and personal work stay out. Another main subject, bulk prospecting or launching hosts needs a decision first.

### II. One Language

`GLOSSARY.md` holds the domain terms, and only those. Tables, enums and their values, event types and MCP tool nouns use them, or the project check fails. A new term enters it in the change that first uses it. Names, the owner's records and client-facing text are in English. A record stored in Spanish stays as it is.

### III. Append-Only Records (non-negotiable)

- Nothing updates or deletes a stored record. A change is a new event, and a correction voids an earlier one, which stays visible.
- A row holds its identity and the facts known at creation. Current state is computed from events.
- Tables, fields, enums and rules change only through a migration that the owner approves.
- Nothing is archived. A closed engagement can still receive events.

### IV. One Owner Process, MCP as the Contract

- All data is in one SQLite file that one process opens. Another database needs a decision.
- The HTTP and MCP doors come from one operation list. They leave loopback only with authentication.
- The core enforces every guarantee, never the host.
- The server delivers the process: triggers and guards in its instructions, procedures in tool results. The text is in `skills/` and names no host.

### V. Justified Complexity

A plan justifies each new table, enum or MCP tool, with the counts before and after. Free text in `GLOSSARY.md` never becomes an enum, and an entity's state is an event type. An intent tool may replace several writes with one, over the same validated path.

### VI. Trusted Writes, Small Reads

- A read returns a version and a write cites it. A stale write is rejected with the current state.
- Every write, imports included, uses one validated path. An invalid one touches nothing.
- Writes take exact IDs only. A search returns candidates and never picks.
- A note has at most 280 characters and a log entry 600. Longer text is a file, registered as a document.
- A task closes only with a summary of what was done.
- Reads are scoped, and the standup has a tested budget. The core computes order and alerts.
- The server instructions carry three guards: a message to a client or third party waits for the owner's approval; a change to a live system waits for his approval and a backup of what it replaces; a password never enters DevOS.

### VII. Test-First

A failing test comes before the code. Five tests are non-negotiable for any feature that touches them: a stale write is rejected, a retry is idempotent, an invalid input touches no stored record, a text over its limit is rejected, and the standup stays within its budget. A feature is done when the full project check passes.

## Privacy

- Data rests only on the production volume, its snapshots and the owner's Mac. The host may send what it reads to its model provider.
- A backup reaches the Mac every day, and a restore has been tested. The live file never sits in a synced folder.
- An engagement whose NDA forbids storage at a third party stays out of DevOS.
- No password, token or key enters the database, the repository or a log. The server's secrets are host secrets.
- The repository holds no real client data. Fixtures are made up.
- An engagement's files stay on the Mac. DevOS holds their paths, never their content.

## Workflow

- Light Spec Kit: `/speckit-specify` → `/speckit-plan` → `/speckit-tasks` → `/speckit-implement`. A spec and a plan fit on about two pages each.
- One branch per feature, merged into `main`.
- Each plan answers principles I to VII, one line each. A failure needs a decision before the plan goes on.
- Decisions go in `docs/decisions.md`, in the change that needs them.
- Code has comments only where a line needs one.

## Governance

This page overrides other practice, and only the owner approves changes. Versions: MAJOR when a principle is removed or redefined, MINOR when one is added, PATCH for wording.

**Version**: 6.0.1 | **Ratified**: 2026-11-17 | **Last Amended**: 2026-12-29
