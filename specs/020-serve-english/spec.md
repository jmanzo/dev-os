# Feature Specification: English is the default language of DevOS

**Feature Branch**: `020-serve-english`

**Created**: 2026-12-27

**Status**: Draft

**Input**: User description: "ENG-224", then the owner's answer to the first draft: "I want the whole tool to talk to me in English. Spanish only if I ask for it. Even tasks and records must be in English. This is the default language of the whole platform from now on."

**Linear**: ENG-224 · **Why now**: The owner made English his default language on 2026-12-27, to practice it at work. DevOS still tells every host to talk to him in Spanish, his records are written in Spanish, and its commands and sign-in pages answer in Spanish. Each of those takes him out of the practice.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - the owner is answered in English from any host (Priority: P1)

The owner says "standup" or "status" in any host connected to DevOS. The answer is in English, and he configures nothing in that host. If he wants Spanish, he asks for it.

**Independent Test**: say "standup" and "status" in a host without the owner's global rule, such as the Claude app, and read the language of the answers.

**Acceptance Scenarios**:

1. **Given** a new session in a host without the global rule, **When** the owner says "standup" or "status", **Then** the answer is in English.
2. **Given** a session in English, **When** the owner asks for Spanish, **Then** the host talks to him in Spanish for the rest of that session, and the next session starts in English.

---

### User Story 2 - New records are in English (Priority: P1)

Whatever is recorded from now on is in English: tasks, notes, log entries, summaries, reasons and document titles. What was stored before stays as it is.

**Independent Test**: on a development server with made-up data, give the host news in Spanish, close a task and add a note, then read the records back.

**Acceptance Scenarios**:

1. **Given** a client's message in Spanish, **When** the host records it, **Then** the record is in English.
2. **Given** an older task with a Spanish title, **When** the day list is shown, **Then** the title appears as it is stored, and closing the task writes an English summary.

---

### User Story 3 - The commands and the sign-in pages are in English (Priority: P2)

The owner releases, pulls a backup, restores one or signs in from a new host. Every message he reads is in English.

**Independent Test**: run each command through its success and failure cases, open each sign-in page, and find no Spanish.

**Acceptance Scenarios**:

1. **Given** any DevOS command, **When** it succeeds or fails, **Then** its messages are in English, and it does the same as before with the same exit code.
2. **Given** a sign-in that is accepted, expired or refused, **When** the page opens, **Then** it is in English.

### Edge Cases

- The owner writes a message in Spanish without asking for Spanish: the answer is still in English.
- The owner asks for Spanish in a session: only the conversation changes. Records and client-facing text stay in English, unless he asks for those too.
- A name, a quote or a file name in Spanish: it is recorded as it is, not translated.
- A session was already open at the release: it may keep the old rule until it reconnects.

## Requirements *(mandatory)*

- **FR-001**: The server instructions MUST tell the host to talk to the owner in English, unless he asks for Spanish in that session, and MUST no longer tell it to use Spanish.
- **FR-002**: The server instructions MUST tell the host to write every record in English, whatever the language of the conversation or the source. Names and quotes keep their language.
- **FR-003**: Stored text MUST be shown as it is stored. No stored record changes.
- **FR-004**: Client-facing text MUST stay in English, and the triggers MUST keep working in any language. No other trigger, guard or procedure step changes.
- **FR-005**: Every message of the CLI, the release and the sign-in pages MUST be in English. Behavior, exit codes and command names MUST not change.
- **FR-006**: No served procedure may ask for Spanish, the cutover included.
- **FR-007**: DevOS MUST keep accepting and returning Spanish text exactly as written, accents included. The tests that prove it stay.
- **FR-008**: The project check MUST fail if the served text loses the rules of FR-001 or FR-002 or asks for Spanish by default, or if a command or a sign-in page has a Spanish message.
- **FR-009**: Principle II of the constitution MUST say that the owner's records are in English, in place of "The owner's notes are in Spanish". The owner approves the exact wording before it is applied.
- **FR-010**: `docs/decisions.md` MUST hold the decision and its reason, and `docs/production.md` MUST quote the new messages.

## Success Criteria *(mandatory)*

- **SC-001**: After the release, "standup" and "status" are answered in English in a new session of a host without the global rule, with no explanation from the owner.
- **SC-002**: Every record written in that session is in English.
- **SC-003**: No command and no sign-in page shows a Spanish message.
- **SC-004**: The full project check passes, and every record stored before the release reads back unchanged.

## Out of scope

- Translating what is already stored. Giving the open tasks English titles is possible with a normal task change, as a separate step with the owner's yes.
- A language setting. Asking for Spanish in the session is enough.
- The English corrections. They are a personal routine and stay in the global instructions of the owner's host.

## Assumptions

- The first text of ENG-224 left the records and the CLI messages out. The owner widened the scope on 2026-12-27, after the first draft, and the issue now matches this spec.
- The core does not detect or reject a language. The host follows the served rule, so SC-001 and SC-002 are checked by hand after the release.
- Specs already shipped and made-up fixtures may keep Spanish text. They are history and test data.
- The feature adds no table, enum, event type or MCP tool, and the plan confirms the counts.
- The release is a separate step, with the owner's yes.
