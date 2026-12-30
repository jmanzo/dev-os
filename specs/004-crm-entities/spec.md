# 004: CRM entities

**Status**: History: shipped, may be out of date.

**Built**: November 2026.

## What was built

The records that client work is made of:

- five tables: `organization`, `contact`, `engagement`, `engagement_contact` and `channel`;
- four enums: `stage`, `close_reason`, `engagement_type` and `engagement_role`;
- 18 event types, from `organization_created` to `created_in_error`;
- the domain rules, which run inside the write transaction of the event store;
- one new operation, `read_subject`, which returns a record's current state and version.

## Why

The event store held only made-up subjects. Tasks, money and the standup all hang off these records, so their rules had to be right first: rows that never change, and state that comes only from events.

## Main rules

**Rows and state**

- **FR-001 to FR-003**: a row holds the identity and the facts known at creation. Each later change is an event on one subject. The events of a link or a main channel belong to the engagement, and those of a contact's channel to the contact.
- **FR-004**: a creation is a write like any other. It names no ID, the store assigns one, and a retry returns the same record.
- **FR-005**: names, type, service line and source can change later. An engagement's organization and its earlier engagement are fixed.
- **FR-006, SC-002**: current state is computed from the row and the events that are not voided, and is stored nowhere. The tests compute it again and compare.
- **FR-006a**: a record created by mistake is marked `created_in_error`. It leaves every list and accepts no write except a void of the mark. The mark is refused while other records depend on it. A creation event cannot be voided.

**Organizations and contacts**

- **FR-008**: every contact belongs to an organization. An individual gets one named after them. When a person changes company, the contact moves and keeps its channels and links.

**Engagements**

- **FR-011, FR-012**: an engagement starts in any open stage, `identified` by default, and moves freely between open stages.
- **FR-013**: closing needs a close reason.
- **FR-014**: closing an engagement never changes its organization or the other engagements.
- **FR-015, FR-016**: an engagement has a contract once it has been `active`. Without a contract it is a prospect, and it can reopen. With one it cannot: the way to go on is a new engagement that cites it.

**Links and channels**

- **FR-017 to FR-019**: the engagement role is on the link and never on the contact, so one person can be a client in one engagement and a collaborator in another.
- **FR-022 to FR-024**: a contact has any number of channels, and an engagement has one main channel. A channel can change its value or be retired.

**Vocabulary**

- **FR-025, FR-026**: source, service line and channel name are free text, stored in lowercase and trimmed.
- **FR-027**: a value close to an existing one is refused with its near matches, until the caller uses one of them or confirms the new value. DevOS never chooses for the caller.

**The write path**

- **FR-028**: the rules live in the write path, so they hold for any operation and any door.
- **FR-029**: a void is refused when the state it leaves breaks a rule, such as two links for one contact.
- **FR-030**: a write to a record that does not exist is refused.
- **FR-034**: every enum name and value is a `GLOSSARY.md` term.
- **SC-003, SC-004**: a rule gives the same rejection alone or inside a batch, and a rejected write changes nothing. Every rule has a scenario on both doors.
- **SC-007**: reading an engagement with 1,000 events takes under 50 milliseconds.

## What changed it later

- Spec 005 moved the wait from the engagement to the task. The write path refuses new `waiting_on_set` and `waiting_on_cleared` events, which stay registered because they shipped.
- Spec 005 also added the write tools named for an intent. Here, every change went through `append_events`.
- Spec 009 added the contract date, which also gives an engagement a contract.
- Spec 010 added leads, whose events belong to the organization, and its do not contact mark.
