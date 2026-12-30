# Tasks: Register a client in one call, and remove prospecting

**Input**: Design documents from `specs/017-add-engagement-remove-prospecting/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [contracts/add-engagement.md](contracts/add-engagement.md)

**Tests**: Required for behavior (constitution, VII): write them first and see them fail.

**Organization**: Tasks are grouped by user story. `pnpm check --fast` passes at the end of each phase.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: The user story the task belongs to (US1, US2, US3)

---

## Phase 1: Shared work

**Purpose**: What `add_engagement` is built on. No behavior changes for a host.

- [X] T001 Run `pnpm check` on the branch before any change. If it fails, stop and tell the owner.
- [X] T002 Move `runComposed`, the `Composed` types and the shape helpers (`invalid`, `isRecord`, `unknownKey`, `given`, the field mapping) from `src/core/lead/intents.ts` to the new `src/core/events/composed.ts`, and import them back. The existing tests pass unchanged.
- [X] T003 In `tests/integration/events/append-steps.test.ts`, write failing tests for an optional check in `appendSteps`: it runs once, before the first step and in the same transaction; its rejection stores nothing and is logged once; a cited subject with an old version is rejected as `stale`, with that subject, its current version and the events since; and both are skipped when `<key>/0` is already stored, so a retry returns the first result and different content gives `key_conflict`.
- [X] T004 Implement that check in `src/core/events/event-store.ts`: a third optional argument with a function that returns a rejection or nothing, and a cited subject with its version. The function runs first, then the version. Reuse one function for the `stale` result in `applyOne` and here. `runComposed` passes it through.

**Checkpoint**: T003 is green, and the lead tools still work

---

## Phase 2: User Story 1 - Register a new client in one call (Priority: P1) 🎯 MVP

**Goal**: One call registers the organization, the contact and the engagement, and the engagement is in the next standup.

**Independent Test**: Register a made-up client with one call, then read the standup and the engagement brief.

- [X] T005 [P] [US1] In the new `tests/integration/crm/add-engagement.test.ts`, write failing tests for the three acceptance scenarios of the story: a new organization with a website and a new contact with a channel, linked as `client`, in `conversation`, present in `standup` and `engagement_brief`; an existing organization and contact, where only the engagement is created and neither version changes; and stage `active` with a task and a log entry, with neither `no_open_task` nor `no_log_entry` in the standup. Check the events and the result against the contract.
- [X] T006 [P] [US1] In `tests/support/intent-cases.ts`, add the `add_engagement` case, which drives `tests/integration/work/guarantees.test.ts` and `tests/parity/intent-equivalence.test.ts`: valid, other content, invalid inputs, and a task title of 121 characters for the limit.
- [X] T007 [P] [US1] In `tests/parity/crm-scenarios.ts`, add a scenario for `add_engagement` on both doors, with the steps `accepted`, `retry`, `stale`, `invalid` and `limit` that `tests/unit/rules/intent-guarantees-coverage.test.ts` demands. Make that test read `crmScenarios` too.
- [X] T008 [US1] Implement `src/core/crm/add-engagement.ts`: check the shape, build the steps, and return the result, as in the contract. `engagement.serviceLine` and `engagement.source` are required here, because the event has them as optional. The default stage is the constant `conversation`. Map each step's fields to the call's. Compute `openTasks` at the engagement's version from the write, so a retry returns the same result.
- [X] T009 [US1] In `src/server/operations.ts`, add the `add_engagement` operation, with the input schema of the contract and a description that says to call `search` first and use the exact IDs it returns. Until US3, set 25 tools in `tests/integration/server/counts.test.ts` and add the name in `tests/integration/crm/immutable-rows.test.ts`.

**Checkpoint**: A client can be registered with one call. T005 to T007 are green

---

## Phase 3: User Story 2 - A wrong registration leaves nothing behind (Priority: P1)

**Goal**: Every invalid call is rejected whole, with the field of the call and the rule.

**Independent Test**: Send each invalid call and compare the stored records before and after.

- [X] T010 [US2] In `tests/integration/crm/add-engagement.test.ts`, write a table of failing tests with one row per line of the contract's "Rejections". Each compares every table of `crmTables` before and after. Include: ` CRO` against an open engagement in `cro`; the same service line confirmed as new and still taken; an existing contact with a new organization; an invalid engagement field with a new organization and contact, where neither exists afterwards; and a do-not-contact mark set after the read, reported as `do_not_contact` and not as `stale`.
- [X] T011 [US2] In the same file, add the cases that must be accepted: after the do-not-contact mark is voided; after the open engagement of that service line is closed; a near match with its confirm flag, for the service line, the source and the channel name; and a retry of an accepted call, which stores nothing new although its engagement is now open in that service line.
- [X] T012 [US2] In `src/core/crm/add-engagement.ts`, implement the check in the order of the plan: organization, contact, do not contact, open engagement in the normalized service line, version. Read the state inside the check, not when the call is built.

**Checkpoint**: Stories 1 and 2 work. This could be merged on its own, with the lead tools still there

---

## Phase 4: User Story 3 - DevOS no longer prospects (Priority: P2)

**Goal**: No tool, instruction or write for prospecting. Stored leads stay readable.

**Independent Test**: List the tools, send each lead event, and compare the reads of a converted engagement before and after.

### Protect the history first

- [X] T013 [US3] Create `tests/support/stored-leads.ts`, which inserts made-up lead events and their `lead` rows with SQL: one lead open, one dropped, one converted into an engagement, and one created in error, with touches, a note, a contact change and a follow-up. The data has the exact shape the core stores today: check it once against the same leads written through the store.
- [X] T014 [US3] Create `tests/integration/lead/stored-leads.test.ts` with that helper: `read_subject` returns the `leads` summary, `read_events` returns every event, the converted engagement has the same brief, `acquisition_report` counts it, and a stored lead's service line is still a near-match candidate. These pass before anything is removed, and must not change after.
- [X] T015 [US3] Move `tests/integration/daily/standup-with-leads.test.ts` to the helper, and see it pass.

### Close the writes

- [X] T016 [US3] Create `tests/integration/lead/retired-types.test.ts` with failing tests: each of the nine types of the contract is rejected with `retired_type` at `events[i].type`, alone, after a valid event and in a creation write; a void of each stored one is rejected at `events[i].voids`, and a dropped lead stays dropped; nothing is stored; and `website_set` and `do_not_contact_set` still work and can be voided, even on an organization with an open stored lead.
- [X] T017 [US3] In `src/core/lead/event-types.ts`, export the nine retired types. In `src/core/crm/rules.ts`, add `retired_type` to `crmRules` and check it before any other rule of an event, and before `creation_not_voidable` for a void. The types stay in the registry, and `src/core/events/shipped-event-types.json` does not change.
- [X] T018 [US3] In `src/server/input-schema.ts` and `src/server/operations.ts`, leave the retired types out of the `append_events` schema, and lead events out of its description. `tests/integration/server/counts.test.ts` expects 35 types in the schema and 44 in the registry.

### Remove the code

- [X] T019 [US3] In `src/server/operations.ts`, remove `add_lead`, `add_touch`, `convert_lead`, `list_leads` and `read_lead`. Delete `src/core/lead/intents.ts` and `src/core/lead/read.ts`; `openEngagementsOf` goes to `src/core/crm/search.ts`. Set 20 tools in `tests/integration/server/counts.test.ts`, and update `tests/integration/crm/immutable-rows.test.ts` and `tests/unit/rules/intent-guarantees-coverage.test.ts`.
- [X] T020 [US3] Move `src/core/lead/search.ts` and `src/core/lead/website.ts` to `src/core/crm/`, with their tests. `search` returns no `openLeads` or `closedLeads`, and its description no longer mentions leads: first change its test, moved to `tests/integration/crm/search.test.ts`, and see it fail. Add a test in `tests/integration/server/counts.test.ts` that no tool name, description or schema matches `lead`, `touch` or `prospect`, except the `prospects` that `acquisition_report` counts.
- [X] T021 [US3] Replace `src/core/lead/rules.ts` with `src/core/crm/organization-rules.ts`, which keeps only the website and do-not-contact rules. In `src/core/crm/rules.ts`, remove `checkReopened`, `checkOpenLeads`, `stampLeadEvent`, `voidsInErrorLead` and the rules that no event can return any more: `open_lead_exists`, `open_engagement_exists`, `no_contact`, `contact_not_usable`, `in_past`, `do_not_contact` and `open_leads`. Keep `checkDomainRestored`.
- [X] T022 [US3] Remove what nothing calls any more: the `lead` insert in `src/core/crm/project.ts`; `organizationsWithLeads` and the unused lead lookups in `src/core/crm/lookups.ts`; the lead entries of `notVoidableTypes` in `src/core/crm/event-types.ts`, of the vocabulary fields in `src/core/crm/rules.ts` and of the limits in `src/core/work/limits.ts`; and all but `nextStep` and `lastStep` in `src/core/lead/sequence.ts`. Keep the stored lead values in `vocabularyValues`.
- [X] T023 [US3] Clean the tests: delete the files in `tests/integration/lead/` that test removed tools or rules, after moving the website cases of `corrections.test.ts` and the do-not-contact cases that still apply to `tests/integration/crm/`. Delete `tests/parity/lead-scenarios.ts` once its website, do-not-contact and `search` steps, and a `retired_type` step, are in `tests/parity/crm-scenarios.ts`. Remove the lead cases from `tests/support/intent-cases.ts`, `tests/support/lead-setup.ts`, `tests/integration/crm/rejections-untouched.test.ts`, `tests/integration/work/limits.test.ts`, `tests/unit/lead/sequence.test.ts`, `tests/unit/rules/text-limits.test.ts` and `tests/unit/rules/crm-rule-coverage.test.ts`.
- [X] T024 [US3] Delete `skills/prospecting.md` and `tests/unit/server/prospecting-procedure.test.ts`, and remove `prospecting` from `src/server/process.ts`, `src/server/owner.ts` and `src/server/operations.ts`. In `skills/server-instructions.md`, replace the prospecting trigger with one for a new client: call `search`, then `add_engagement`. Keep the NDA guard. First change `tests/unit/server/process.test.ts` and `tests/unit/rules/served-process.test.ts`, with a check that the instructions do not mention leads or prospecting.

**Checkpoint**: 20 tools, no way to write a lead, and T014 passes unchanged

---

## Phase 5: Final checks

- [X] T025 [P] In `docs/decisions.md`, set 20 MCP tools and replace the decisions the plan lists: leads before an engagement, prospecting in Outreach OS, the examples of ADR 0020, the lead sequence, and do not contact. Add why an existing organization's version is checked although it gets no event, and why the retired types stay registered.
- [X] T026 [P] In `GLOSSARY.md`, mark the lead terms as history that takes no new events, and update Organization, Prospect, Do not contact and Search. Do not remove a term that a stored event uses.
- [X] T027 [P] In `docs/roadmap.md`, add 017 to "Shipped", and update the line about the parked prospecting tickets.
- [X] T028 Run `pnpm check` and see it pass. Confirm that `git diff --stat main` shows no change under `migrations/` or to `src/core/events/shipped-event-types.json`.
- [X] T029 Compare the reads for SC-003. Restore a pulled production backup into two temporary folders outside the repository, and start one server from `main` and one from this branch, each on its own free port. Compare `read_subject` and `engagement_brief` of the engagements that came from leads, `read_subject` of their organizations, and `acquisition_report`: they must be equal. Keep the output out of the repository and the pull request, stop only those two servers, and delete the folders.

---

## Phase 6: Release (each step waits for the owner's yes)

Outside `/speckit-implement`.

- [X] T030 Call `list_leads` on production just before the release, and confirm that it returns none. If one is open, stop: it must be dropped or converted first. Then run `pnpm release` from a clean `main`.
- [X] T031 Confirm that production lists 20 tools. SC-001 is met when the owner registers his next real client with one call: do not create a test client in production.

---

## Dependencies

- Phase 1 blocks the stories. US2 needs the tool from US1. US3 needs both, because the lead tools go only when `add_engagement` can replace them.
- T013 and T014 come before T017: once the types are retired, the store can no longer show the shape of a stored lead.
- T019 to T022 edit shared files, so they run in order. T023 goes along with them: each test is removed in the commit that removes what it tests.

**In parallel**: T005, T006 and T007 (three test files), and T025, T026 and T027 (three docs).

## Implementation strategy

US1 is the MVP to try. US1 with US2 is the smallest safe merge, because the rejections arrive in US2. The plan is still one pull request with the three stories, since ENG-213 closes with all of them.

## Notes

- Commit after each task or logical group, only when the owner has asked for commits.
- Stop at any checkpoint to check the story on its own.

---

## Phase 7: Convergence

- [X] T032 In `tests/integration/crm/add-engagement.test.ts`, add failing rows for a new organization whose website is empty or only spaces, then make `add_engagement` reject both at `organization.website` with `empty` instead of `no_change`. `website_set` through `append_events` keeps accepting an empty website to clear one, per FR-007 (partial)
- [X] T033 In `tests/integration/lead/retired-types.test.ts`, add failing cases for a retired event with a missing field and with an unlisted one, then make the core reject both with `retired_type` at `events[i].type`, before it checks the event's data, per FR-009 (partial)

---

## Phase 8: Convergence

- [X] T034 In `GLOSSARY.md`, remove "It can be voided" from Touch, and say in the introduction of "Leads (history)" that the core rejects a new event of these terms and a void of a stored one, per FR-012 (contradicts)
