# Implementation Plan: Simplify the Docs and Make Spec Kit Light

**Branch**: `016-simplify-docs` | **Date**: 2026-12-23 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/016-simplify-docs/spec.md`

## Summary

- Tag `main` on the Mac first, so nothing removed is lost.
- Move what is still in force into the docs that stay, then delete. Never the other way round.
- Rewrite the 13 old specs as short records, one commit each, so the owner can review them one by one.
- Bring in Vale's light templates, adapted to DevOS.
- Prove the result with a search for private data that lives outside the repository, a link search and the full project check.

## Technical Context

**Stack**: Markdown. The only TypeScript touched is one money test and the titles of tests that name a removed file.

**New dependencies**: None.

**Storage**: N/A. No migration.

**Unknowns**: None.

## Constitution Check

Checked against version 4.0.0, before and after the design.

1. **Scope (I)**: pass. No feature is added; the docs for the daily flow get shorter.
2. **Language (II)**: pass. No new domain name. `GLOSSARY.md` changes one example, and its terms stay.
3. **Append-only (III)**: pass. The rule is about DevOS records, not about repository files. No data path changes.
4. **Locality (IV, privacy)**: pass. The names used for the search are read from a local backup, stay in memory and are never written. This feature also fixes a breach: the repository holds one real client name and real totals today.
5. **Complexity (V)**: pass. 10 tables, 6 enums and 23 MCP tools, before and after.
6. **Writes and reads (VI)**: pass. Not touched.
7. **Tests (VII)**: pass. No behavior changes, so no new test is needed. The non-negotiable tests keep passing.

The constitution itself changes. It goes to **5.0.0**, because the ADR process it requires is removed. Version 4.0.0 asks for an ADR when an architectural decision changes. None does here: the decisions move to `docs/decisions.md` as they are.

## Decisions

| Topic | Decision | Why |
|---|---|---|
| Old specs | Rewrite `spec.md` with this shape: status line ("History: shipped, may be out of date"), what was built, why, main rules, what changed it later. Up to 1,000 words | One shape makes 13 files quick to read and to review |
| Requirement numbers | A rule kept in a summary keeps its original FR or SC number | Tests, and one comment in `src/`, cite those numbers |
| Citations of removed files | Drop the file name from the 25 test lines in 22 files, and the 2 comment lines in `check.yml`, that cite contracts, research, quickstart or data model. Change only titles and comments, never an assertion | FR-011. `src/`, `migrations/` and `skills/` cite none of them |
| `docs/decisions.md` | Rewrite by topic, one or two lines per decision: what and why. 0017 and 0020 keep their numbers. The current counts of tables, enums and tools go here, once | The per-spec counts and the cutover story are history and go to the summaries |
| Constitution | The seven principles in short form, then privacy, workflow and governance. The seven gates become "one line per principle in the plan" | Target of about 600 words, down from 2,500 |
| `docs/production.md` | Drop "Move". Keep the text of "Rollback" exactly. Add one short section on what protects `main` and the check on GitHub | `pnpm release` finds the section by the heading `## Rollback` |
| `docs/roadmap.md` | A table of shipped specs with one line each, what is being built now, and what is later | The standup ordering rule is a decision, so it moves to `docs/decisions.md` |
| Templates | Copy Vale's spec, plan and tasks templates. Replace what is about stores, selling and undo with DevOS's own rules: a Linear issue, the seven principles, the non-negotiable tests. The checklist and constitution templates are already the same | FR-008 |
| Money test | Replace the real totals with made-up values that keep each case: large value, rounding, one decimal in the ROI | FR-010. The real totals are also in spec 009, and leave with its rewrite |
| Private data search | A script in the session's scratch folder that reads names, engagement names and amounts from the latest local backup, opened read-only. It prints file, line and count, never the value | FR-012 |

## Extra design documents

- None. The research is answered in the table above, there is no data and no interface, and the checks are below.

## Project Structure

```text
AGENTS.md, CLAUDE.md, GLOSSARY.md        rewritten, one import line, one example
.specify/memory/constitution.md          rewritten, 5.0.0
.specify/templates/                      spec, plan and tasks replaced
.github/workflows/check.yml              2 comments
docs/decisions.md, production.md, roadmap.md   rewritten
docs/adr/, docs/agents/, docs/development.md   removed
specs/001-* to specs/013-*               one short spec.md each
tests/                                   amounts, and titles that cite removed files
```

## Order of work

1. **Safety**: create the tag on `main`, confirm that it is not on GitHub, and write the search script. Its first run must find the known cases (the glossary example, the money totals, the 7 paths of the Mac). If it misses one, fix the script before trusting it.
2. **Private data (US1)**: glossary example and money test.
3. **Decisions**: write `docs/decisions.md` from the 17 ADRs in force, read one by one.
4. **Old specs**: 001 to 013, one commit each. For each one, read the whole folder, move any decision still in force to `docs/decisions.md`, write the summary, then remove the other files.
5. **Other docs (US2)**: constitution, `production.md`, `roadmap.md`, `AGENTS.md`, `CLAUDE.md`. Then remove `docs/adr/`, `docs/agents/` and `docs/development.md`, and fix the citations.
6. **Templates (US3)**.
7. **Final checks**, below.

## Final checks

- **Private data**: the search finds nothing in the tracked files, or only matches that the owner has reviewed. Round amounts such as 460.00 can match by chance.
- **Links**: no tracked file names a removed path, except this feature's own spec, plan and tasks, which describe the removal.
- **Size**: docs under 10,000 words without `specs/` and Spec Kit's files; old specs under 13,000 in total and 1,000 each.
- **Untouched**: `git diff main -- src migrations skills` is empty.
- **Rollback**: the section is the same, byte for byte, as in the tag.
- **Templates**: the resolver returns the light spec, plan and tasks templates.
- **Project check**: the full `pnpm check` passes on a clean tree. The guard on `main` needs that pass before the merge.

## Risks

- **A rule gets lost in a summary.** Decisions are written before anything is deleted, each spec has its own commit, and the tag keeps the original.
- **A summary says something false.** It is written from the whole folder and checked against `GLOSSARY.md`, the migrations and the code, not from the old spec alone.
- **The tag reaches GitHub by accident.** `git push --tags` would push it. The push for this branch names the branch only, and the last step checks the remote's tags.
- **Private data stays in the git history.** Out of scope: ENG-142 decides that before the repository is public.
