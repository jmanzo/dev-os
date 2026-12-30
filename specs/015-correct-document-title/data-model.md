# Data model: Correct a document's title

No table, column or enum changes.

## Event type: `document_changed`

On an `engagement` subject.

| Field | Kind | Required | Rule |
|---|---|---|---|
| `documentId` | text | yes | A document on this engagement, else `document_not_found` |
| `title` | text | yes | Trimmed; not empty; at most 120 characters; different from the title in force, else `no_change` |

It can be voided. `document_added` cannot.

## Document, computed

| Attribute | Source |
|---|---|
| `documentId` | `doc_<sequence>` of its `document_added`. Never changes |
| `path` | `document_added`. Never changes |
| `title` | The latest `document_changed` in effect for this ID, else `document_added` |
| position | The order of `document_added`. A correction does not move it |

The `document` row holds the registered path and title and stays as written.

## Rules, in the order they run

1. Shape: a missing or unknown field, or the wrong kind (`missing`, `not_defined`, `wrong_kind`).
2. Text: `empty`, `too_long: 120`.
3. The engagement: `not_found`, a stale version, `created_in_error`. A closed engagement accepts the event.
4. The document is on the engagement: `document_not_found`.
5. The title changes something: `no_change`.

The file and the engagement folder are not checked.

A write that breaks more than one rule reports the first one the write path finds. Tests break one rule at a time.
