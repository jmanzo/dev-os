# Implementation Plan: Register a client in one call, and remove prospecting

**Branch**: `017-add-engagement-remove-prospecting` | **Date**: 2026-12-24 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/017-add-engagement-remove-prospecting/spec.md` (Linear ENG-213)

## Summary

- `add_engagement` is a composed write (ADR 0020): one transaction that creates the organization and the contact when they are new, then the engagement. The link, the log entry and the task go in the engagement's own write.
- `appendSteps` gains an optional check that runs inside the transaction, before the first step. It holds what no step can check: the organization's version and the rules of FR-006.
- The core rejects the nine lead event types, and any void of a stored one, with one new rule, `retired_type`. The types stay registered, because stored events must stay readable.
- The five lead tools, their code and the prospecting procedure are deleted. What reads stored leads stays.
- No migration, table, enum or event type.

## Technical Context

**Stack**: TypeScript on Node 26 with no build step, better-sqlite3, the MCP SDK, Vitest. Nothing is added.

**New dependencies**: None

**Storage**: N/A. The `lead` table and its rows stay as they are, and nothing writes to them any more.

**Unknowns**: None

## Design

**The check before the first step.** It is skipped when the key was already used, because by then the engagement exists and would block its own retry. The fingerprints of the steps then return the first result, or `key_conflict` if the content differs. Every default in the call is a constant, so a retry always builds the same steps.

When it runs, it goes in this order, and names the fields of the call:

1. The organization exists and is not marked as created in error.
2. An existing contact exists, is not marked as created in error, and belongs to that organization. `contact_linked` does not check the organization today, so this is checked here. An existing contact with a new organization fails the same way.
3. The organization is not marked do not contact.
4. No open engagement in the same service line. The text is normalized first, as the core stores it: otherwise ` CRO` would get past an open `cro`.
5. The cited version is the current one. It comes last so that a mark set since the read is reported as `do_not_contact`, which says more than `stale`.

**The retired types.** They are the types of `lead/event-types.ts` except `website_set` and `do_not_contact_set`. The core checks them before any other rule of the event, and checks a void by the type of its target. `append_events` stops listing them in its schema and description. The doors validate nothing, so a host that still sends one gets the core's rejection.

**What becomes unreachable is deleted**: the rules on lead writes, the stamped follow-up, the check that reopened a lead, the lead row insert, and the lead entries in the limits and vocabulary lists. `do_not_contact_set` no longer requires open leads to be closed first: they could never be closed, so the organization could never be marked.

**What stays**: the fold of lead events, the `leads` summary in `read_subject`, and the service lines, sources and channel names of stored leads as near-match candidates.

**Tests need stored leads that no write can create.** A helper in `tests/support/` inserts the events and the row with SQL. There is no switch in `src/` that allows them.

## Constitution Check

1. **Client work only (I)**: pass. Prospecting leaves DevOS.
2. **One language (II)**: pass. No new term: `add_engagement` uses Engagement. The lead terms stay, marked as history.
3. **Append-only (III)**: pass. No stored record changes, and old leads stay readable.
4. **One owner process, and privacy (IV)**: pass. Both doors come from the one operation list. The check against a backup runs on the Mac, and its output stays out of the repository.
5. **Complexity (V)**: pass. Tables 10 → 10, enums 6 → 6, event types 44 → 44, MCP tools 24 → 20. `add_engagement` replaces up to three writes, and without it a client could be left half registered.
6. **Writes and reads (VI)**: pass. One validated path, exact IDs, a cited version. `search` gets smaller.
7. **Tests (VII)**: pass. Written first: stale, retry, invalid input stores nothing, text over its limit. The standup budget test does not change.

Checked again after the design: no change.

## Extra design documents

- [contracts/add-engagement.md](contracts/add-engagement.md): a host depends on the input, the result and the rejections of the new tool.

## Project Structure

```text
src/core/
├── events/event-store.ts        # appendSteps: the optional check
├── events/composed.ts           # new: runComposed and the shape helpers, from lead/intents.ts
├── crm/add-engagement.ts        # new: the steps, the check and the result
├── crm/organization-rules.ts    # website and do not contact, from lead/rules.ts
├── crm/search.ts, website.ts    # moved from lead/; search without leads
├── crm/{rules,project,lookups,event-types}.ts   # retired_type; lead write code out
├── work/limits.ts               # lead entries out
└── lead/                        # only what reads history: event-types, state, sequence
src/server/{operations,input-schema,process}.ts
skills/                          # prospecting.md out; server-instructions.md
docs/{decisions,roadmap}.md, GLOSSARY.md

tests/
├── support/stored-leads.ts      # new; intent-cases.ts: add_engagement replaces the lead cases
├── integration/crm/             # add-engagement, search
├── integration/lead/            # only stored history and the retired types
├── integration/server/counts.test.ts   # 20 tools, 44 types, 35 in the append_events schema
└── parity/, unit/rules/         # scenarios and the lists that name rules, tools and limits
```

## Order of work

1. **User Story 1**: the failing tests, the check in `appendSteps`, then `add_engagement`. The lead tools still work at this point.
2. **User Story 2**: each rejection in the contract, with the store compared before and after.
3. **User Story 3**: the stored-leads helper and its read tests, passing before anything is removed. Then `retired_type`, then the deletions.
4. Server instructions, with a trigger for a new client: `search`, then `add_engagement`. Then the glossary, decisions and roadmap.
5. `pnpm check`, and the comparison for SC-003.

**Decisions to replace in `docs/decisions.md`**: the counts line, "Leads are client work before an engagement", "Prospecting stays in Outreach OS", the examples in ADR 0020, the lead sequence, and do not contact.

## Risks

- **A deletion changes how old leads are read.** The read tests of step 3 exist before the first deletion. For SC-003, a pulled backup is restored to a temporary folder, and the four engagements, their organizations and `acquisition_report` are read with `main` and with this branch. The results must be equal.
- **A lead is still open at the release.** `list_leads` is called on production just before it, and must return none. After it, no tool can close one.
- **Rollback is safe.** The release stores nothing that the previous version cannot read.
