# Implementation Plan: English is the default language of DevOS

**Branch**: `020-serve-english` | **Date**: 2026-12-27 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/020-serve-english/spec.md` (Linear ENG-224)

## Summary

- The Language section of `skills/server-instructions.md` is rewritten: English for the conversation, for every record and for client-facing text.
- The messages of the CLI, `tooling/release.ts` and the sign-in pages are translated where they are. No message catalog and no language setting.
- A new rule test reads every text in `src/` and `tooling/` and fails on Spanish, so it cannot come back.
- Principle II of the constitution changes, with the owner's approval of the wording below.
- No migration, table, enum, event type or MCP tool.

## Technical Context

**Stack**: TypeScript on Node 26 with no build step, better-sqlite3, the MCP SDK, Vitest. Nothing is added.

**New dependencies**: None. The rule test uses `typescript`, already a development dependency.

**Storage**: N/A

**Unknowns**: None

## Design

**The served text.** The Language section becomes:

> - Talk to the owner in English, even when he writes in Spanish. Use Spanish only when he asks for it, and only in that session.
> - Write every record in English, whatever the language of the conversation or the source, unless the owner asks otherwise. Keep names and quotes in their language.
> - Show stored text as it is, without translating it. Reuse a service line, source or channel name exactly as it is stored.
> - Write client-facing text in English.

**Values in use are not translated.** The acquisition report groups by source. The core catches a source spelled almost like a stored one, not its translation, so a host that records an English name for a source stored in Spanish would split its cost and ROI in two. That is why the third line says to reuse them.

**`standup.md` does not change.** It is 6 characters under its cap, and the server instructions already apply to its answer. The standup returns the same data as before, so the release drill needs no `--reads-changed`.

**The cutover procedure.** Three changes: the report is no longer asked for in Spanish, a follow-up task is titled "Follow up with <contact>: …", and the drill prints `same` where it printed `igual`. The names of the old ficha's fields stay, because they name what is in those files. `check.ts` marks a follow-up task with either title, because the approved manifests have the Spanish one.

**Two texts stay in Spanish**, because they are data and not messages:

| Text | Where | Why it stays |
|---|---|---|
| `Importado de bitacora.md; …` | `manifest.ts`, the log entry of an import | A repeated import must send exactly what is stored, or the core rejects it |
| `CONGELADA <date>: la fuente es DevOS` | `freeze.ts`, first line of a frozen file | It is how a frozen file is recognized; a new text would freeze it twice |

**The rule test** (`tests/unit/rules/english-messages.test.ts`) parses each `.ts` file of `src/` and `tooling/` and checks its strings and templates for Spanish letters and a short list of common Spanish words. The exceptions are listed by file and exact text: the two above, the Spanish follow-up title, and the word `bitácoras` in a prompt description. The test first proves that it catches a made-up Spanish message. A draft of the scan finds 131 pieces of text today, in 14 files.

**The sign-in pages** also change `lang="es"` to `lang="en"`, and an unnamed client is shown as "unnamed client".

**The constitution, for the owner's approval.** The last sentence of Principle II:

- Now: "Names are in English. The owner's notes are in Spanish and client-facing text in English."
- New: "Names, the owner's records and client-facing text are in English. A record stored in Spanish stays as it is."

It redefines part of a principle, so the version goes from 5.0.0 to 6.0.0.

## Constitution Check

1. **Client work only (I)**: pass.
2. **One language (II)**: fails with the current text, which says that the owner's notes are in Spanish. The owner's decision of 2026-12-27 allows it, and this change amends the principle. No new domain name. The example `referido de X` in `GLOSSARY.md` becomes `referral from X`.
3. **Append-only (III)**: pass. No stored record changes.
4. **One owner process, and privacy (IV)**: pass. The served text names no host.
5. **Complexity (V)**: pass. Tables 10 → 10, enums 6 → 6, MCP tools 20 → 20.
6. **Writes and reads (VI)**: pass. No read or write changes. The core does not check the language of a text.
7. **Tests (VII)**: pass. Written first. None of the five non-negotiable tests is touched, and the tests that prove Spanish text comes back exactly stay.

## Extra design documents

- None

## Project Structure

```text
skills/{server-instructions,cutover}.md
src/cli/*.ts                       # messages, usage and the import report
src/server/auth/oauth-routes.ts    # the pages
tooling/release.ts                 # messages
docs/{decisions,production,roadmap}.md, GLOSSARY.md
.specify/memory/constitution.md    # only after the owner approves the wording

tests/
├── unit/rules/english-messages.test.ts   # new
├── unit/rules/served-process.test.ts     # the language rules
└── unit/{cli,tooling}, integration/{cli,import,server/auth}, integration/shell-isolation.test.ts
                                          # the expected messages, in English
```

## Order of work

1. **User Stories 1 and 2**: failing test on the served text, then the Language section.
2. **User Story 3**: failing rule test and expected messages, then the CLI, the release, the pages and the cutover.
3. The decision in "The served process" of `docs/decisions.md`, the messages quoted in `docs/production.md`, the glossary example, the roadmap, and the constitution once approved.
4. `pnpm check`, then a try against a development server with made-up data: "standup", "status", and a record from news in Spanish.
5. With the owner's yes for each: merge, release, reconnect the hosts, and check SC-001 and SC-002 in the Claude app.

## Risks

- **A host keeps old instructions until it reconnects.** The session that wrote this plan was served a text from before spec 017, with its prospecting tools. Step 5 reconnects each host before judging the result.
- **A translated message changes behavior.** Only texts change, and the tests keep checking exit codes and what is stored.
- **A Spanish message without accents or listed words passes the rule test.** The full list of messages is reviewed once by hand in step 2.
- **Branch 014 may bring Spanish messages.** It is paused, and the rule test will name them when it resumes.
