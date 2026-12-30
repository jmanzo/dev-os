# Production

How DevOS runs in production, how to restore it, release it and roll it back, and what protects `main`. The reasons are in `docs/decisions.md`.

## Where production runs

- **App**: `devos-app` on Fly.io, region `iad`, at `https://devos-app.fly.dev`. One always-on Machine, shared-cpu-1x with 256 MB (`fly.toml`).
- **Volume**: `devos_data`, 1 GB, mounted at `/data`. The database is `/data/devos.sqlite` and the backups are in `/data/backups`. Fly keeps a daily snapshot of the volume for 14 days.
- **Doors**: `https://devos-app.fly.dev/mcp` for Claude (GitHub sign-in) and `https://devos-app.fly.dev/operations/<name>` for automation tokens.
- **Secrets** (names only, values are never written anywhere): `DEVOS_PUBLIC_URL`, `DEVOS_SIGNING_KEY`, `DEVOS_GITHUB_CLIENT_ID`, `DEVOS_GITHUB_CLIENT_SECRET`, `DEVOS_GITHUB_USER_ID`, `DEVOS_TOKEN_MAC`, and one `DEVOS_TOKEN_<NAME>` per automation. `fly secrets list` shows them.
- **The Mac's token**: the Keychain item `devos-mac`. The CLI reads it whenever `DEVOS_SERVER_URL` is not loopback. Store it with `security add-generic-password -s devos-mac -a devos -w`, which prompts for the value.
- **The CLI's server**: `DEVOS_SERVER_URL`. Unset, it is `http://127.0.0.1:4870` (development). Set it to `https://devos-app.fly.dev` in the shell profile to run `pull-backup`, `drill` and `check-paths` against production.

## End every session

When a session may have leaked, replace the signing key:

```sh
printf 'DEVOS_SIGNING_KEY=%s\n' "$(openssl rand -base64 32)" | fly secrets import
```

The value is never typed, printed or saved. Fly restarts the Machine. Every session and client registration ends, and claude.ai, the Claude app and Claude Code ask for a sign-in again. Automation tokens keep working, because they do not depend on the signing key.

## Maintenance mode

The Machine runs without the server, so the database can be replaced:

1. `fly secrets set DEVOS_MAINTENANCE=1`. The Machine restarts without the server.
2. `fly ssh sftp put <backup> /data/incoming.sqlite`.
3. `fly ssh console -C "node src/cli/main.ts restore /data/incoming.sqlite"`. The replaced file stays beside it.
4. `fly secrets unset DEVOS_MAINTENANCE`. The server starts on the restored file.

## Restore production

Pick the backup, from `~/DevOS-backups` or from the volume, and run maintenance mode with it. Then drill the same file against Fly: the numbers must match. Writes made after that backup are gone, so restore only to undo a bad write or a bad release.

## Rollback

Migrations only go forward, and the server refuses to start on a database with a migration it does not know. So rolling back a release that migrated takes two things, done before any new write:

1. Restore the release's backup (the one `pnpm release` took at step 2) through maintenance mode.
2. Deploy the previous image. `fly releases --image` lists the images; then `fly deploy --image <ref>` with the one before the release.

Drill the restored backup against Fly. If new writes already happened, do not roll back: fix forward with a new release.

## Daily pull

The server takes a backup every day on the volume. The Mac pulls the latest one at 13:00 with launchd, into `~/DevOS-backups`. The standup shows `backup_not_pulled` when no pull has happened for 2 calendar days. Never copy older backups from the Mac into `/data/backups`: before the first pull, the oldest backup there starts that count.

Install the job once:

```sh
sed -e "s|&lt;CHECKOUT&gt;|$PWD|" -e "s|&lt;HOME&gt;|$HOME|" tooling/launchd/com.devos.pull-backup.plist > ~/Library/LaunchAgents/com.devos.pull-backup.plist
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.devos.pull-backup.plist
```

The job runs in an interactive login shell (`zsh -il`), so it finds `node` and `pnpm` wherever `~/.zshrc` puts them. It needs `DEVOS_SERVER_URL=https://devos-app.fly.dev` in `~/.zprofile`; every `pnpm devos` command in a terminal then talks to production, so set `DEVOS_SERVER_URL=http://127.0.0.1:4870` on a command meant for the development server. Run it by hand with `launchctl kickstart -k gui/$(id -u)/com.devos.pull-backup`, and read `~/Library/Logs/devos-pull-backup.log`. By hand: `pnpm devos pull-backup` prints `backup: <path>`, or `already here: <name>` when the latest backup is already on the Mac. To remove the job: `launchctl bootout gui/$(id -u)/com.devos.pull-backup`.

## Automation tokens

One token per automation, named after it (for example `DEVOS_TOKEN_N8N`):

```sh
openssl rand -base64 32 | tr '+/' '-_' | tr -d '='   # copy it into the automation's secret store, not a file
fly secrets set DEVOS_TOKEN_N8N=<value>           # Fly restarts the Machine
fly secrets unset DEVOS_TOKEN_N8N                 # revoke: the next call gets 401
```

A token calls `https://devos-app.fly.dev/operations/<name>` with `Authorization: Bearer <token>`. Tokens reach the operations, `/status` and `/backups`. They do not depend on the signing key.

## Release

From a clean checkout of `main`, equal to `origin/main`:

```sh
pnpm release
```

It prints six steps, `[n/6]` at the start and the end of each:

1. Checks the checkout: branch `main`, no changes or untracked files, `HEAD` equal to `origin/main`.
2. Takes a backup of production (`POST /backups`).
3. Pulls it to `~/DevOS-backups`.
4. Drills it with this checkout's code.
5. `fly deploy --build-arg DEVOS_COMMIT=<HEAD>`.
6. Checks `/status`: the new commit, the same event count and the same last sequence.

A failure at steps 1 to 5 prints `failed: <reason>. Nothing was deployed.`, and production is unchanged:

- step 1: the checkout is not ready; fix it and run again;
- steps 2 and 3: production or the pull failed; nothing was released;
- step 4: the drill found a difference. When the release changes what the standup or a brief returns, read the printed differences, and only if they are the expected ones run `pnpm release --reads-changed`. A data difference always fails;
- step 5: `fly deploy` failed; Fly keeps the previous release running.

A failure at step 6 means the new release is live but its status is wrong. It prints the "Rollback" section above: follow it before any new write.

Exit codes: 1 for a failed step, 4 when the server cannot be reached, 5 when it rejects the Mac's token, 2 when the token is missing from the Keychain.

## Development on the Mac

The checkout's server never touches production:

- Start it with `pnpm start`. It listens on `127.0.0.1:4870` with the checkout's `data/devos.sqlite`, and writes its daily backups to `~/DevOS-dev-backups`. That happens on its own once `pull-backup` has run: the pull leaves the file `.devos-pull-folder` in `~/DevOS-backups`, and a server started without `DEVOS_BACKUP_DIR` then writes elsewhere. A `DEVOS_BACKUP_DIR` that names the marked folder is refused with `pulled_backup_dir`. `~/DevOS-backups` holds only production's backups, because a development backup there would carry the same daily name as production's, and `pull-backup` never replaces a different file with the same name.
- Refresh `data/` from production with the development server stopped: `pnpm devos restore ~/DevOS-backups/<latest>.sqlite`.
- Claude Code has two entries:

  ```sh
  claude mcp add --scope user --transport http devos https://devos-app.fly.dev/mcp       # production, GitHub sign-in
  claude mcp add --scope user --transport http devos-dev http://127.0.0.1:4870/mcp     # development
  ```

  Keep `devos-dev` disabled except while testing a branch: in Claude Code, `/mcp`, select `devos-dev`, then "Disable". Remove it with `claude mcp remove devos-dev --scope user`.

## What protects `main`

- **The guard on the Mac enforces.** `.githooks/reference-transaction` lets `main` take a commit only if its tree passed the full `pnpm check` on a clean checkout.
- **The check on GitHub is required.** It runs on every pull request to `main` and on every commit on `main`, as **check / project check**. A ruleset on `main` of the public repository, `dev-os`, lets a pull request merge only when the check passed. The first repository, `dev-os-archive`, stays private and receives nothing more.
- **Time limits are tested only on the Mac**, because GitHub's machines are slower and less steady. GitHub runs `pnpm check --no-timing`, which skips those tests and the budget stage. It never counts as a pass for the guard.

When the check fails only on GitHub:

1. Read the stage in the last line, `check: FAIL at <stage>`, and the output above it. An outdated `pnpm-lock.yaml` fails earlier, at install, with `ERR_PNPM_OUTDATED_LOCKFILE`.
2. Run `pnpm check --no-timing` on the Mac.
3. Look for what the Mac has and GitHub lacks: a local `main`, a git identity, the time zone, or files outside the checkout. A `DEVOS_` variable of the shell matters only for a test that starts a process without `tests/support/child-env.ts`.
4. Fix the setup of the test. Never loosen the assertion.
