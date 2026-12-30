# Feature Specification: Correct a document's title

**Feature Branch**: `015-correct-document-title`

**Created**: 2026-12-23

**Status**: Draft

**Input**: User description: "ENG-212". Linear ENG-212, "Correct a document's title after it is registered" (improvement).

## Context

A document is a file in the engagement folder, registered with a path and a title. The title cannot change after that. When it describes a status, such as "not sent", and the status changes, the engagement brief keeps showing something false.

**Facts checked on 2026-12-23 that shape this spec:**

- No event type or MCP tool changes a document. Voiding `document_added` is rejected as `creation_not_voidable`, by decision of spec 005: a mistaken document stays registered.
- No rule rejects a path that is already registered on the engagement. Registering the file again would list it twice in the brief.
- A task already has the behavior needed here: `task_changed` corrects it, the original event stays stored, and its ID does not change.

**Decision**: of the two options in the ticket, this spec takes the correction (`document_changed`), not retiring and registering again. The file is the same file, so the document keeps its ID and its place in the list.

**Out of scope**: changing a document's path; retiring or removing a document; rejecting a path registered twice; voiding `document_added`; correcting the text of notes or log entries.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Correct the title of a registered document (Priority: P1)

The owner sees that a document's title is no longer true. He asks the host to correct it. The host cites the engagement's version, the document's exact ID and the new title. The next engagement brief shows the document once, with the new title.

**Why this priority**: this is the whole need. Without it, the record stays wrong.

**Independent Test**: register a document, correct its title, and read the engagement brief: one entry, with the same ID and path and the new title.

**Acceptance Scenarios**:

1. **Given** an engagement with a registered document, **When** its title is corrected citing the current version, **Then** the write is accepted and the engagement has a new version.
2. **Given** a corrected document, **When** the engagement brief or the engagement itself is read, **Then** the document appears once, with the same ID and path, in the same position, with the corrected title.
3. **Given** a document corrected twice, **When** the brief is read, **Then** it shows the latest title.
4. **Given** an engagement with several documents, **When** one is corrected, **Then** the others do not change.

---

### User Story 2 - A wrong correction changes nothing (Priority: P2)

When a correction cites an old version, an unknown document or an invalid title, it is rejected with the reason, and nothing stored changes.

**Why this priority**: corrections must carry the same guarantees as every other write, or the owner cannot trust the record.

**Independent Test**: send each invalid correction and compare the stored records before and after.

**Acceptance Scenarios**:

1. **Given** an engagement that changed since it was read, **When** a correction cites the old version, **Then** it is rejected as stale, with the current state.
2. **Given** a document ID that does not exist, or that belongs to another engagement, **When** a correction uses it, **Then** it is rejected, saying the document was not found on this engagement.
3. **Given** a title that is empty after trimming or longer than 120 characters, **When** it is sent, **Then** it is rejected, naming the field and the rule.
4. **Given** a title equal to the current one, **When** it is sent, **Then** it is rejected as no change.
5. **Given** a correction already accepted, **When** the same request is sent again with the same idempotency key, **Then** the first result is returned and no second correction is stored.

---

### User Story 3 - The history keeps every title (Priority: P3)

The owner can read the engagement's events and see the original title, each correction and when it was made. If a correction was itself a mistake, he voids it and the previous title returns.

**Why this priority**: it follows from the append-only rule, and is needed less often than the correction.

**Independent Test**: correct a title, read the events, void the correction, and read the brief again.

**Acceptance Scenarios**:

1. **Given** a corrected document, **When** the engagement's events are read, **Then** the original registration is unchanged and the correction is a separate, later event.
2. **Given** a corrected document, **When** the correction is voided, **Then** the brief shows the title that was in force before it, and the voided event stays visible.
3. **Given** a corrected document, **When** its registration is voided, **Then** the void is still rejected as `creation_not_voidable`.

### Edge Cases

- The file was moved or deleted after it was registered. The title can still be corrected: the correction does not check the file.
- The engagement folder changed or was removed after registration. The title can still be corrected.
- The engagement is closed. The correction is accepted, as a closed engagement still receives events.
- The engagement is marked created in error. The correction is rejected, as every other write to it is.
- Two documents have the same path, or would have the same title. Each is corrected by its own ID, and equal titles are allowed.
- Two corrections exist and the older one is voided. The title stays the one from the newer correction.
- The document is older than the 20 the brief lists. It can be corrected, and the correction does not move it into the list.
- The correction tries to change the path. It is rejected, and nothing changes.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: DevOS MUST let the owner correct the title of a registered document, given the engagement's exact ID and version, the document's exact ID and the new title.
- **FR-002**: The correction MUST be recorded as a new event, `document_changed`, on the engagement. The `document_added` event MUST NOT change.
- **FR-003**: Every read that shows a document's title MUST show the one in force: the title of the latest correction that is not voided or, with none, the registered title.
- **FR-004**: A corrected document MUST keep its ID, its path and its position among the engagement's documents, and MUST appear once.
- **FR-005**: The new title MUST follow the rules of a document title: at most 120 characters, measured after trimming, and not empty.
- **FR-006**: A correction MUST be rejected, naming the field and the rule, when the document is not on that engagement or when the title equals the one in force.
- **FR-007**: A correction MUST change only the title. A request that carries a path MUST be rejected.
- **FR-008**: A correction MUST NOT depend on the file or the engagement folder being present.
- **FR-009**: A correction MUST carry the guarantees of every write: a stale version is rejected with the current state, a repeated idempotency key stores nothing new, and a rejected write leaves stored records untouched.
- **FR-010**: A correction MUST be voidable, and voiding it MUST restore the title in force before it. `document_added` MUST stay not voidable.
- **FR-011**: The correction MUST be available as an MCP tool named for its intent, `change_document`, and through the HTTP door with the same behavior.
- **FR-012**: `GLOSSARY.md` MUST define `document_changed` under Document in the same change that introduces it.
- **FR-013**: Documents registered before this feature MUST be correctable without migrating or registering them again.

### Key Entities

- **Document**: a file in the engagement folder, held as a path and a title. Its ID and path are fixed when it is registered. Its title in force is computed from its events.
- **Document correction** (`document_changed`): an event on the engagement with the document's ID and the new title. It can be voided.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The owner corrects a title with one request to the host and one write, and the next brief shows it.
- **SC-002**: After any number of corrections, the brief lists the document exactly once, and its title matches the latest correction in force in 100% of the tested cases.
- **SC-003**: Every invalid correction in User Story 2 is rejected with a reason, with 0 changes to stored records.
- **SC-004**: The original title and every correction can be read in the engagement's events.
- **SC-005**: Once this is in production, `doc_2305` shows a title the owner approved, and appears once in the brief of its engagement.

## Assumptions

- Only the title needs correcting. The ticket asks for nothing else, and a wrong path has not come up.
- Correcting `doc_2305` is a step after the release, on production data. The owner approves the new title first.
- The feature adds one event type and one MCP tool, and no table or enum. The plan justifies them and reports the counts (Principle V).
- The correction follows two decisions in `docs/decisions.md`, append-only records and immutable entity rows, as `task_changed` does.
- This branch was rebased on 2026-12-24 on `main` at `6cfcc06`, which includes spec 016 (short docs). Nothing here depends on 014.
