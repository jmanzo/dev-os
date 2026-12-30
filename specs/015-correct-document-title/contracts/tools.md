# Contract: change_document

On both doors, from the one operation list.

## Description

> Corrects the title of a registered document; its path and ID stay the same, and the earlier title stays in the history. Cite the engagement's version. Use when a document's title is wrong or no longer true, for example when it names a status that changed. To undo a correction, void it with `append_events`.

## Input

| Field | Type | Required |
|---|---|---|
| `engagementId` | exact ID | yes |
| `version` | integer, the engagement's last read version | yes |
| `idempotencyKey` | 1 to 128 characters | yes |
| `documentId` | exact ID, from `engagement_brief` or `read_subject` | yes |
| `title` | string | yes |

No other field is accepted.

## Result

Accepted: `status`, `version` and `events` with the one `document_changed`, as every intent tool returns. No `documentId` key is added, because nothing was created.

```json
{
  "status": "accepted",
  "version": 8,
  "events": [{ "type": "document_changed", "data": { "documentId": "doc_5", "title": "Proposal, sent" } }]
}
```

(Each event also has the fields every stored event has.)

## Rejections

| Case | `field` | `rule` |
|---|---|---|
| Unknown document, or one on another engagement | `documentId` | `document_not_found` |
| Same title as the one in force | `title` | `no_change` |
| Empty after trimming | `title` | `empty` |
| Over 120 characters | `title` | `too_long: 120` |
| No title, or no document ID | `title`, `documentId` | `missing` |
| A `path`, or any other field | that field | `not_defined` |
| Engagement created in error | `engagementId` | `created_in_error` |

A stale version returns the same stale result as every write, with the current state.

## append_events

Its input accepts `document_changed` on an engagement, generated from the registry. The same rejections name `events[n].data.<field>`. Its description does not change.

## Reads

`engagement_brief` and `read_subject` keep their shape. `documents[].title` is the title in force.
