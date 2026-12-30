# 008: Import check refuses a second engagement channel

**Status**: History: shipped, may be out of date.

**Built**: December 2026.

## What was built

A fix in `devos import --check` (ENG-138). The check now applies the two rules that compare one channel with another: an engagement has at most one channel, and no owner has the same channel twice.

## Why

On the day of the cutover, a manifest with two engagement channels passed the check and was approved. The load then failed, after the organization and its contacts were already stored. Nothing was lost, but an approved manifest had to be edited and approved again.

The check looked at each row on its own, so it never applied a rule that depends on another row.

## Main rules

- **FR-001, FR-002**: the check refuses a manifest with more than one engagement channel. It names each channel after the first with the rule `main_channel_exists`, the name that the server already uses.
- **FR-003, SC-002**: any rule of the load that depends only on the manifest is also a rule of the check, so both give the same verdict. The channel rule is one pure function in `src/core/crm/channel-rules.ts`, and the server and the check both call it.
- **FR-004**: the check still reports every problem in one run.
- **FR-005**: a manifest that was valid before is still valid, with the same report.
- **FR-006**: the load runs the check first, so it refuses such a manifest before anything is sent.

## What changed it later

Nothing.
