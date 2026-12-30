# DevOS

The owner's record of his client work: an append-only event store behind HTTP and MCP doors. It runs his daily standup, and each piece of work leaves a record. The owner is the only user. Production runs on Fly.io, and this checkout is for development.

## Read first

- `.specify/memory/constitution.md`: the seven principles, the privacy limits and the workflow. One page, and it overrides everything else.
- `GLOSSARY.md`: the domain terms. Use them in names, specs and text.
- `docs/decisions.md`: the decisions in force and why. Read the topic you are about to change.
- A new idea: "Where a new idea goes", in the Scope section of `docs/decisions.md`, says where it belongs.
- `docs/roadmap.md`: what shipped, what is being built and what is next.
- `docs/production.md`: how to release, restore and roll back, and what protects `main`.

## Where the work is

Linear, project DevOS, team ENG: one issue per piece of work. Show the owner the plan and wait for his yes before you create or change an issue.

## How work is done

- Light Spec Kit: `/speckit-specify` → `/speckit-plan` → `/speckit-tasks` → `/speckit-implement`. Add an extra design document only with a reason.
- A finished spec in `specs/` is history, not a current rule. A change to a shipped feature gets a new spec, and the old one stays as it is.
- Record a new decision in `docs/decisions.md`, in the same change. If your work goes against one, say so first.
- Write the failing test first. `pnpm check` is the full project check, and `pnpm check --fast` is the short one that runs before each commit.
- One branch per feature, merged into `main` through a pull request. Update `docs/roadmap.md` before you open it.
- Push, merge and release only with the owner's yes.

## Never

- Never put client data in the repository, a commit message or a pull request: no names, no real amounts, no paths of the owner's Mac. Fixtures are made up.
- Never open the production database directly. Use the doors.
- Never stop or restart the owner's running DevOS server without asking.
