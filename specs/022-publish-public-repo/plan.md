# Implementation Plan: Publish DevOS as a new public repository

**Branch**: `022-publish-public-repo` | **Date**: 2026-12-29 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/022-publish-public-repo/spec.md` (Linear ENG-142)

## Summary

- The cleanup happens on this branch of the archive. The public repository then receives one commit with the cleaned tree, so no intermediate commit is ever published.
- Two scans run from the session's scratch folder, outside the repository: a private-data scan that reads a local backup, and `gitleaks dir` for secrets. Both run again on a fresh clone of the new repository.
- A rule test in the project check keeps the owner's name out of every tracked file except `LICENSE`, so the name does not come back after publication.
- The owner makes the repository public. A ruleset on `main` then requires the project check, which GitHub allows only once the repository is public.
- No migration, table, enum, event type or MCP tool. The only code changes are the owner's name in served text, messages and the caller label of the access log.

## Technical Context

**Stack**: TypeScript on Node 26 with no build step, better-sqlite3, the MCP SDK, Vitest. Nothing is added to the project.

**New dependencies**: None in the project. `gitleaks` (MIT) is installed on the Mac with Homebrew for the secret scan only.

**Storage**: N/A

**Unknowns**: None. Checked on 2026-12-29:
- Production answers 401 on `/`, `/status`, `/mcp` and `/operations/*` without a credential. Without a sign-in it serves only the two OAuth metadata documents, `/oauth/register`, `/oauth/authorize`, `/oauth/github/callback` and `/oauth/token`.
- The server has size and time limits per request, and no limit on repeated requests.
- The GitHub account is on the Free plan: branch protection and rulesets answer 403 while the repository is private, and rulesets are available on public repositories.

## Design

**Scans.** Both live in the scratch folder and print file, line and kind, never the matched text.
- The private-data scan opens the latest file in the backup folder read-only. It takes organization, contact and engagement names, the parts of names of 4 letters or more on word boundaries, channel values and their digits, websites, and every spend, payment and total in its written forms. It adds real emails and the Mac's home path. It searches the files `git ls-files` lists. Each match is reviewed by hand; a common word or a public product is reported to the owner.
- The secret scan is `gitleaks dir --redact`, run on the checkout and later on the fresh clone.
- Rejected: scanning the history. The public repository has none, and the archive stays private.

**The name.** About 340 lines in 70 files say the owner's name. A script in the scratch folder replaces the name and its possessive with "the owner" and "the owner's", and fixes the capitals. Every changed sentence in `skills/`, `src/` and the docs is then read, because a mechanical replacement reads badly in places. The caller label of the owner's session in the access log becomes `owner`. The tests that assert the served text or the label change first, and fail.

**The rule test.** `tests/unit/rules/owner-name.test.ts` builds the name from parts, so the test itself passes, and fails on any tracked file that holds it, except the copyright line of `LICENSE`. It joins the project check, which runs on every pull request of the public repository.

**Amounts.** The scan found three made-up amounts that equal a real amount or total. Each is replaced in fixtures, tests and docs by another made-up amount that the scan does not find, keeping the relations the tests rely on, such as a gross above its net.

**Review of `AGENTS.md`, `CLAUDE.md` and `.specify/`.** `.claude/settings.local.json` is tracked and holds local permission entries with paths of the Mac's temporary folder. It is removed and ignored. The rest is read for anything personal, and the owner decides.

**Production review.** Findings for the owner, none of which exposes data or lets anyone in, so each fix would be its own issue:
- No limit on repeated requests. `/oauth/register` is open, as dynamic registration requires, and each call writes a client registration.
- The GitHub user ID allowlist, the redirect allowlist and PKCE are in place and tested.

**Order on GitHub.** The archive is renamed first, which frees the name. The new repository is created private, with issues and wiki off, and receives one commit. After the owner makes it public, the ruleset on `main` requires the status check `project check` and a pull request, and blocks force pushes and deletion. The owner keeps bypass for the fast-forward merge that the guard on the Mac requires.

**The Mac.** In the same folder, the current remote becomes `archive`, with pushes disabled, and `origin` becomes the new repository. `main` moves to the published commit, whose tree equals the tree that passed `pnpm check`, so the guard accepts it. The local branches and the tag stay, and are never pushed.

## Constitution Check

1. **Client work only (I)**: pass. Nothing new is recorded.
2. **One language (II)**: pass. No new domain name. The served text stays in English.
3. **Append-only (III)**: pass. No stored record changes. Applied migrations are scanned, not edited.
4. **One owner process, and privacy (IV)**: pass. Both doors serve the same reworded text. The scans read a local backup, never production, and write nothing to the repository.
5. **Complexity (V)**: pass. Tables 10 → 10, enums 6 → 6, MCP tools 20 → 20.
6. **Writes and reads (VI)**: pass. No write or read changes. The standup budget is measured again, because "The owner" is longer than the name.
7. **Tests (VII)**: pass. The tests that assert the name fail first. The five non-negotiable tests are untouched, and the standup budget is checked again.

Checked again after the design: no change.

## Extra design documents

- [quickstart.md](quickstart.md): the scans, the GitHub steps and the move of the Mac cannot be shown by the project check.

## Project Structure

```text
README.md, LICENSE                                  # new
AGENTS.md, CLAUDE.md, GLOSSARY.md, .specify/        # the owner's name, review
.claude/settings.local.json                         # removed, ignored
.gitignore, .github/workflows/check.yml             # ignore the local file, comment on the required check
skills/*.md, src/server/{operations,mcp-door}.ts    # served text
src/server/auth/bearer.ts                           # caller label
fixtures/, tests/                                   # name and amounts
docs/{decisions,production,roadmap}.md
specs/**                                            # the owner's name, amounts
.specify/memory/constitution.md                     # PATCH

tests/unit/rules/owner-name.test.ts                 # new
tests/**                                            # assertions on the served text and the caller label
```

## Order of work

1. Install `gitleaks`. Write both scans in the scratch folder and prove each one finds a planted match.
2. Failing tests: the rule test for the name, and the assertions on the served text and the caller label. Then the replacement, read sentence by sentence.
3. Replace the three amounts. Review `AGENTS.md`, `CLAUDE.md` and `.specify/`. Add `README.md` and `LICENSE`.
4. Update the docs, the constitution and the roadmap. Run both scans and `pnpm check`.
5. Review production and give the owner the findings.
6. With the owner's yes for each step: push and merge this branch into the archive, rename the archive, create the new private repository, push the one commit, and scan a fresh clone.
7. The owner reviews the results and makes the repository public. Then the ruleset.
8. Move the Mac's folder, reconnect Linear, and confirm the next daily backup. The first release from the new repository follows the usual steps, with the owner's yes.

**Decisions to add in `docs/decisions.md`**: the public repository starts from one commit because the archive's history and pull requests hold client data; the archive stays private; the owner's name is written "The owner" in the repository; `main` of the public repository requires the project check.

## Risks

- **A mechanical replacement reads badly.** Step 2 reads every changed sentence in the served text, the code and the docs.
- **The name returns later.** The rule test fails the project check on any pull request that brings it back.
- **The standup grows past its budget** with the longer wording. Step 4 measures it.
- **The published commit differs from the checked tree.** Step 6 compares the two trees before the push.
- **Something is pushed to the archive by habit.** Pushes to the `archive` remote are disabled in the folder.
- **Going public cannot be undone.** Step 7 waits for the owner, after both scans of the new repository.
