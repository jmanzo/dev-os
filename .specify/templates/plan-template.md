# Implementation Plan: [FEATURE]

**Branch**: `[###-feature-name]` | **Date**: [DATE] | **Spec**: [link]

**Input**: Feature specification from `/specs/[###-feature-name]/spec.md`

<!--
  LIGHT PLAN. Keep it to about two pages. Decide; do not survey options you
  will not use. Every new dependency needs a one-line reason.
-->

## Summary

[Three to six bullets: what gets built and the main technical choice]

## Technical Context

**Stack**: TypeScript on Node 26 with no build step, better-sqlite3, the MCP SDK, Vitest. [Only what differs or is added]

**New dependencies**: [None | name: reason]

**Storage**: [Tables, event types or migrations added, or N/A]

**Unknowns**: [NEEDS CLARIFICATION items, or None]

## Constitution Check

[One line each: pass, or the failure and the decision that allows it]

1. **Client work only (I)**:
2. **One language (II)**: [new domain names, and that each one is in GLOSSARY.md]
3. **Append-only (III)**:
4. **One owner process, and privacy (IV)**:
5. **Complexity (V)**: tables [N → N], enums [N → N], MCP tools [N → N]. [One reason per addition]
6. **Writes and reads (VI)**:
7. **Tests (VII)**: [the non-negotiable tests this touches]

## Extra design documents

<!--
  Default: none. Add one only with a one-line reason.
  - research.md: an unknown that needs checking against docs or real behavior
  - data-model.md: new tables or a non-obvious data shape
  - contracts/: tools or interfaces that other code or a host depends on
  - quickstart.md: an end-to-end check that is not obvious from the tests
-->

- [None | document: reason]

## Project Structure

```text
specs/[###-feature]/
├── spec.md
├── plan.md
└── tasks.md

src/
└── [only the folders this feature touches]

tests/
└── [matching test folders]
```

## Risks

- [Main risk and how the first task checks it, or None]
