# 009: Acquisition cost and ROI by source

**Status**: History: shipped, may be out of date.

**Built**: December 2026.

## What was built

Two new facts and one report about them (ENG-143):

- a spend, which is money paid to get clients from one source, written with `add_spend`;
- a payment, which is money received on one engagement, written with `add_payment`;
- a contract date for an engagement whose contract is older than its record;
- `acquisition_report`, with one row for each source;
- `devos history`, a command that loaded the history of the old spreadsheet once.

It added the subject kind `source`, three event types and no table.

## Why

The owner asked two questions: does the money spent on getting clients pay off, and what does a client cost? A spreadsheet answered them for one source only, with amounts typed by hand, broken formulas and payments that were not linked to any work. DevOS already knew each engagement, its source and when its contract began.

## Main rules

**Spend and payment**

- **FR-001 to FR-003**: amounts are in USD, positive and exact to the cent. A gross amount is never below its net. Events store whole cents and the tools take a text such as `"14.99"`, because a host could easily be wrong by a factor of 100.
- **FR-004**: a date is a calendar date in the owner's time zone, never in the future, and separate from when the event was stored. The core checks it on every write path.
- **FR-005**: a source is free text and never becomes a fixed list. The core turns it into the ID of the subject.
- **FR-006**: a wrong spend or payment is voided and recorded again. This is why neither has a row: the creation of a row cannot be voided.
- **FR-008**: nothing is recorded by itself. The host proposes a payment that it notices, and records it only after the owner confirms it.

**Contract date**

- **FR-009, FR-010**: it is the day the engagement first became `active`, unless the owner gives another one, which cannot be later. A contract date gives the engagement a contract even if it was never `active`. It is written with `append_events`, because it is rare.

**The report**

- **FR-011**: each row has spend, prospects, acquisitions, acquisition cost, net received and ROI.
- **FR-012**: an acquisition is the first contract of an organization. It counts once, on its contract date and under the source of that engagement.
- **FR-013**: the cost is spend divided by acquisitions, and the ROI is net received minus spend, divided by spend. Each one shows "n/a" when it would divide by zero.
- **FR-014**: a payment counts under the source of its own engagement.
- **FR-015**: a prospect is any engagement first recorded in the period, whether or not it later had a contract.
- **FR-016**: the report covers all time, or a period with both dates included.
- **FR-017, FR-018**: engagements without a source share one row. What was voided or created in error does not count.
- **FR-019**: the report is read only when the owner asks. The standup did not change.

**The history load**

- **FR-020, FR-022**: The owner approved the list, a check reported it without writing, and a second load wrote nothing.
- **FR-023**: the real list holds client names and income, so it stays outside the repository. The tests use made-up data.

**Tests and scope**

- **FR-024**: spend and payment are the limit. General bookkeeping stays out of DevOS.
- **FR-026**: the tests for a stale write, a retry, an invalid input and a text over its limit came before the code.

## What changed it later

- Spec 010 added leads. The report does not read them: a lead counts as a prospect only once it is converted.
