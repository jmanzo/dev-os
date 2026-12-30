# Quickstart: validate the title correction

Contract: [contracts/tools.md](contracts/tools.md). Rules: [data-model.md](data-model.md).

## Automated

```sh
pnpm vitest run --config vitest.integration.config.ts tests/integration/work/documents.test.ts tests/integration/daily/brief.test.ts
pnpm check
```

Expected: both pass. The counts test reports 24 tools and 44 event types.

## By hand, on a development server

Use a development database with made-up data, on a port that is free. Do not stop a DevOS server that is already running.

1. On an engagement with a folder, call `add_document` with the title `Proposal, not sent`. Keep the `documentId`.
2. Call `change_document` with that ID, the new version and the title `Proposal, sent`. Expected: `accepted`.
3. Call `engagement_brief`. Expected: the document once, same ID and path, title `Proposal, sent`.
4. Repeat step 2 with a new key and the new version. Expected: `title`, `no_change`.
5. Repeat step 2 with an old version and another title. Expected: rejected as stale.
6. Call `read_events`. Expected: `document_added` with the first title, then `document_changed`.
7. Void the `document_changed` with `append_events`, then read the brief. Expected: `Proposal, not sent`.

## After the merge: release and correct `doc_2305`

Each step waits for the owner's explicit approval.

1. Check that `/status` in production reports a commit that is on `main` ([research.md](research.md), R7). If it does not, stop: production has code this release would remove.
2. Run `pnpm release` from a clean `main`. It takes the backup. `--reads-changed` is not needed.
3. Read the brief of `eng_177` and propose a title for `doc_2305`. The owner approves the text.
4. Call `change_document` with the version just read.
5. Read the brief again. Expected: `doc_2305` once, with the approved title.
6. Close ENG-212.
