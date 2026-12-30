# 010: Leads and touches through MCP

**Status**: History: shipped, may be out of date.

**Built**: December 2026.

## What was built

Prospecting by hand, inside DevOS (ENG-144):

- the lead, a record on an organization that the owner plans to write to or has written to;
- touches and warm-ups, with a sequence of five steps and a follow-up date;
- the conversion of a lead into an engagement, in one write;
- six operations: `search`, `add_lead`, `add_touch`, `convert_lead`, `list_leads` and `read_lead`;
- a prospecting procedure, `skills/prospecting.md`, which `list_leads` serves.

It added the table `lead` and eleven event types, all on the organization.

## Why

The owner prospected in Outreach OS, a separate app that was being retired. A company that never answered could not be an engagement, because it would fill the standup with alerts. It needed a record of its own that comes before the engagement.

## Main rules

**Search and organizations (US1)**

- **FR-001**: search matches a name, a website or a channel value. It returns at most 10 candidates and never picks one.
- **FR-002**: an organization can have one website. Two live organizations cannot share a domain, and a void cannot bring a duplicate back (R7).

**Lead (US1, US4)**

- **FR-004**: `add_lead` can create the organization and the contact in the same write. Everything is stored, or nothing.
- **FR-006**: an organization has at most one open lead for each service line, and none where it already has an open engagement (R8).
- **FR-007**: the lead stage is computed: `to_contact` until the first touch that is not a warm-up, then `contacted`.
- **FR-009**: a closed lead accepts no more work.
- **FR-025, FR-026**: the list shows open leads, one page at a time, with the earliest follow-up first. It says how many more match.
- **FR-027**: `read_lead` returns the whole history of one lead, with voided touches marked.

**Touches (US2)**

- **FR-010**: a touch records something the owner already did. DevOS sends nothing and holds no message templates.
- **FR-011**: a touch needs a contact that can be used.
- **FR-012, FR-013**: the steps are hook, bump, value, priority and breakup. The next follow-up is 2, 3, 4, 5 and 7 calendar days later. A warm-up is not a step, and before step 1 it sets 7 days. Weekends are not skipped.
- **FR-014, FR-015**: The owner can give another date, but not one in the past. The latest date in effect wins.
- **FR-016**: after the breakup's follow-up has passed, the list suggests a drop. It never closes the lead (R6).

The core stores the date with the touch, so a later change to the table of days does not move old follow-ups (R5).

**Conversion and drop (US3, US5)**

- **FR-018, FR-019**: a conversion closes the lead and creates an engagement in `conversation`, with its contact as client, the reply as its first log entry and a task to answer today.
- **FR-020**: a conversion cannot be voided. A wrong one is corrected on the engagement.
- **FR-021**: a lead is dropped as `no_response`, `disqualified` or `lost`.

**Do not contact and corrections (US6, US7)**

- **FR-022**: marking an organization closes its open leads as `lost` in the same write, and blocks new leads and touches. Voiding the mark reopens nothing.
- **FR-023, FR-024**: mistakes are voided, or the lead is marked as created in error. Nothing is deleted.

**Limits of the feature**

- **FR-028**: the procedure repeats that a message goes out only after the owner approves it.
- **FR-031, SC-005**: leads do not change the standup or the acquisition report (R17). A test compares the standup with and without 500 leads.
- **FR-034**: the tests for a stale write, a retry, an invalid input and a text over its limit came before the code.

**Design choices**

- **R1**: a lead lives on its organization, as a task lives on its engagement. A write on a lead cites the version of the organization.
- **R2**: a composed write runs several ordinary writes in one transaction. A later step can use the ID that an earlier step created.
- **R13**: search ignores case and accents in names.
- **R16**: the served procedure has a size limit, checked by a test.

## What changed it later

- Spec 011 moved production to Fly.io, so these tools are now reached there.
- On 23 December 2026 the owner decided that prospecting stays in Outreach OS. The tools remain, and nothing is added to them.
