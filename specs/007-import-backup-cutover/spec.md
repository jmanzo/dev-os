# 007: Import, backup and cutover

**Status**: History: shipped, may be out of date.

**Built**: November 2026. The cutover was on 2026-11-24.

## What was built

What it took to move the owner's work from the old markdown logs into DevOS, once and safely:

- `devos import`, which checks and loads an import manifest, a file with the current state of one engagement;
- `devos freeze`, which made the old logs read-only;
- a daily backup, taken on the first standup of the day;
- `devos restore` and `devos drill`, which put a backup back and prove that it works;
- the MCP prompt `cutover`, with the procedure of the day.

It added no table, enum, tool or event type.

## Why

The old logs were free text, written for a person, and no parser could turn them into tasks with dates. So the host drafted each manifest, the owner approved it, and a loader wrote it through the validated path. After the cutover the database was the only copy of the work, so a tested restore had to exist on the first day.

## Main rules

**The manifest**

- **FR-001 to FR-003**: one manifest for each engagement, with only the values that `GLOSSARY.md` defines.
- **FR-004**: a real manifest is client data. It never enters the repository, and the check fails if one does.
- **FR-031**: the tests use only made-up manifests.

**Check and load**

- **FR-005 to FR-007**: the whole manifest is checked with the rules of the core before anything is written. One invalid row leaves all of it unwritten, and the report names every invalid row.
- **FR-008**: a load goes through the HTTP door, so the server is still the only process that opens the database.
- **FR-009, FR-010**: each write has a key that comes from the manifest. The same manifest loaded twice stores nothing new, and a load that was cut short can be finished by running it again.
- **FR-011**: a changed manifest for an engagement already loaded is refused whole, and so is one that disagrees about a shared organization or contact. A receipt beside each manifest makes this possible before any write.
- **FR-013**: imported events have the date they were stored. Nothing is backdated.
- **FR-015**: a wait was imported as a dated task that the owner owes. A real wait would have started its follow-up clock on the day of the import.

**Backup and restore**

- **FR-018, FR-021**: the backup is a complete copy made with `VACUUM INTO`, written under a temporary name and then renamed, so a file with the day's name is always complete. If it fails, the standup still answers, with the alert `backup_failed`, and the next one tries again.
- **FR-020**: backups older than 30 days are removed.
- **FR-022**: a restore is refused while the server runs. It checks the backup, keeps the replaced database beside the new one, and moves its WAL file too, because SQLite would replay it over the restored one.
- **FR-023, FR-024**: a drill starts a second server on a copy of the backup, and compares its standup and every brief with the live ones.

**Cutover**

- **FR-025**: the freeze marked each old log on its first line and removed its write permission. It named the logs of engagements that were not imported and left them alone.
- **SC-004 to SC-006**: the new system had to run for 5 business days with no write to an old log, no standup over its budget and a backup every day.

**The result of the trial week**: passed. For 5 business days, from 2026-11-24 to 2026-11-30, no old log was written.

## What changed it later

- Spec 008 made the check refuse a manifest with a second channel on the engagement.
- Spec 011 moved production to Fly.io. Backups are taken there, and the Mac pulls the latest one every day.
