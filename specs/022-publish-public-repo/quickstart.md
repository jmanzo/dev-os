# Quickstart: Publish DevOS as a new public repository

The project check proves the rule test and the reworded text. These steps prove the rest. Every step that changes GitHub or the Mac waits for the owner's yes. Nothing from the scans is written to the repository, a commit, a pull request or Linear.

## 1. The scans find a planted match

1. Install the secret scanner: `brew install gitleaks`.
2. In the scratch folder, write a file with a made-up token of the shape `ghp_` followed by 36 letters, and run `gitleaks dir --redact` on that folder. It reports one finding, with the value hidden.
3. Run the private-data scan on a copy of one tracked file with one organization name from the backup added. It reports the file and the line, and not the name.
4. Delete both planted files.

## 2. The cleaned files pass

1. `pnpm check` passes, including the rule test for the owner's name.
2. The private-data scan of the tracked files reports no match, or only matches the owner accepted. No amount equals a real one.
3. `gitleaks dir --redact .` reports nothing.
4. The owner reads the review of `AGENTS.md`, `CLAUDE.md` and `.specify/`, and the production findings.

## 3. The new repository starts clean and private

1. The archive is renamed `dev-os-archive` and is still private.
2. `dev-os` exists, is private, and `git log --oneline` on a fresh clone shows one commit.
3. The tree of that commit equals the tree that passed `pnpm check`.
4. Both scans of the fresh clone find nothing.

## 4. Public, with the check required

1. The owner makes `dev-os` public. Signed out, its page opens and shows the README and the license.
2. The archive's page, signed out, answers 404.
3. The ruleset on `main` is active. A test pull request whose check fails cannot be merged.

## 5. The Mac works from the new repository

1. In the owner's folder, `git remote -v` shows `origin` on `dev-os` and `archive` with pushes disabled.
2. `pnpm check` passes on `main`.
3. The next daily pull leaves the latest backup on the Mac, and the standup shows no backup alert.
4. Linear links the next pull request of `dev-os` to its issue.
