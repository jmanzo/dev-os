# Feature Specification: Register a client in one call, and remove prospecting

**Feature Branch**: `017-add-engagement-remove-prospecting`

**Created**: 2026-12-24

**Status**: Draft

**Input**: User description: "ENG-213". Linear ENG-213, "Remove prospecting and add one tool to register a client".

**Linear**: ENG-213 · **Why now**: DevOS manages the clients and prospects the owner already has, and prospecting stays in Outreach OS. Today a new client is registered through the lead tools, or with several separate writes. ENG-142, the public repository, waits for this.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Register a new client in one call (Priority: P1)

A client arrives. The owner tells the host who they are and what the work is. The host searches for the company first, then registers the organization, its contact and the engagement with one call. The engagement is in the next standup.

**Independent Test**: register a made-up client with one call, then read the standup and the engagement brief.

**Acceptance Scenarios**:

1. **Given** a company that is not in DevOS, **When** it is registered with a contact, a channel and an engagement, **Then** all of them exist, the contact is linked as `client`, the engagement is in `conversation`, and it appears in the standup and the brief.
2. **Given** an organization and a contact already in DevOS, **When** a new engagement is registered with their exact IDs, **Then** only the engagement is created, linked to both.
3. **Given** a client who has already signed, **When** the call gives stage `active`, a first task and a first log entry, **Then** the brief shows all three, and the standup raises neither `no_open_task` nor `no_log_entry` for it.

---

### User Story 2 - A wrong registration leaves nothing behind (Priority: P1)

When any part of the call is invalid, the whole call is rejected with the field and the reason. No half-made client is left to clean up.

**Independent Test**: send each invalid call and compare the stored records before and after.

**Acceptance Scenarios**:

1. **Given** an organization marked do not contact, **When** an engagement is registered on it, **Then** the call is rejected. Once the mark is voided, the same registration is accepted.
2. **Given** an organization with an open engagement in a service line, **When** another is registered in the same one, **Then** the call is rejected and returns the ID of the open engagement.
3. **Given** a new organization and an invalid engagement field, **When** the call is sent, **Then** it is rejected, and neither the organization nor the contact exists.
4. **Given** an organization that changed since it was read, **When** the call cites its old version, **Then** it is rejected as stale, with the current state.

---

### User Story 3 - DevOS no longer prospects (Priority: P2)

The host no longer sees tools or instructions for prospecting. What was recorded while DevOS had leads stays readable, and the engagements that came from leads do not change.

**Independent Test**: list the tools, try to write each lead event, and compare the reads of a converted engagement before and after.

**Acceptance Scenarios**:

1. **Given** the new release, **When** a host lists the tools and reads the server instructions, **Then** neither mentions leads, touches or prospecting.
2. **Given** any lead or touch event, **When** it is sent through `append_events`, **Then** it is rejected and nothing is stored.
3. **Given** an organization with a dropped lead, **When** a write tries to void the drop, **Then** it is rejected and the lead stays closed.
4. **Given** an engagement that came from a lead, **When** its brief is read, **Then** it is the same as before the release.

### Edge Cases

- The same call is sent again with the same key: the first result is returned and nothing new is stored, even though the engagement now exists in that service line.
- The new organization's website belongs to another organization: rejected, naming that organization.
- The existing contact belongs to another organization, or was created in error: rejected.
- The service line or source is close to one in use: rejected as a near match, unless the call confirms it is new.
- The organization's earlier engagement in the same service line is closed: the new one is accepted.
- The stage is `closed`: rejected.

## Requirements *(mandatory)*

- **FR-001**: DevOS MUST offer `add_engagement`, on both doors, which registers an organization, a contact and an engagement in one write, all or nothing.
- **FR-002**: The organization MUST be an existing one, by exact ID and version, or a new one with a name and an optional website. The cited version MUST be checked even though the write does not change the organization.
- **FR-003**: The call MUST include exactly one contact: an existing one of that organization, by exact ID, or a new one with a name and an optional channel, which belongs to the contact. It is linked as `client`.
- **FR-004**: The engagement MUST have a name, an engagement type, a service line and a source. Its stage is `conversation` unless the call gives another open stage.
- **FR-005**: The call MAY include a first task (title, due date, deadline flag, estimate) and a first log entry, under the same rules as any other.
- **FR-006**: `add_engagement` MUST be rejected when the organization is marked do not contact, or has an open engagement in the same service line. The second rejection returns that engagement's ID.
- **FR-007**: A rejection MUST name the field of the call and the rule. A retry with the same key MUST return the first result.
- **FR-008**: `add_lead`, `add_touch`, `convert_lead`, `list_leads` and `read_lead` MUST be removed, with the prospecting procedure and its trigger.
- **FR-009**: The core MUST reject every new lead or touch event (`lead_*`, `touch_added`, `follow_up_set`) and every void of a stored one. `website_set` and `do_not_contact_set` MUST keep working.
- **FR-010**: Stored lead records MUST stay unchanged, and readable through `read_subject` and `read_events`.
- **FR-011**: `search` MUST keep finding organizations and contacts, with their open engagements and do-not-contact mark, and MUST no longer return leads. `acquisition_report` MUST not change.
- **FR-012**: `docs/decisions.md`, `GLOSSARY.md`, `docs/roadmap.md` and the server instructions MUST describe the new state in the same change. The tool description MUST say to call `search` first.

## Success Criteria *(mandatory)*

- **SC-001**: The owner registers a new client with one call, and the next standup shows the engagement.
- **SC-002**: Every rejected registration leaves 0 new records.
- **SC-003**: The four engagements that came from leads read the same before and after, checked against a production backup.
- **SC-004**: The server offers 20 tools instead of 24, and none of them writes or lists leads.

## Out of scope

- Outreach OS, Upwork and the `DEV` folder.
- Removing the `lead` table, its events or their glossary terms: stored history needs them.
- Rules for an engagement created through `append_events`. The two rejections of FR-006 apply to `add_engagement` only.
- The engagement folder, the contract date, other contacts and the engagement's main channel. They are added later with the writes that exist.

## Assumptions

- Production had no open lead on 2026-12-24. It is checked again just before the release, because an open lead could no longer be closed after it.
- The feature adds no table, enum or event type. The plan confirms the counts.
- The release is a separate step, and runs only with the owner's explicit yes.
- The NDA question stays a guard in the server instructions. The tool does not check it.
