# Contract: `add_engagement`

On both doors, from the one operation list. The description tells the host to call `search` first and use the exact IDs it returns.

## Input

| Field | Required | Notes |
|---|---|---|
| `idempotencyKey` | yes | 1 to 120 characters, as in the other composed writes |
| `organization` | yes | `{ id, version }` for an existing one, or `{ name, website? }` for a new one |
| `contact` | yes | `{ id }` for an existing one, or `{ name, channel? }` for a new one |
| `contact.channel` | no | `{ name, value, confirmNew? }` |
| `engagement.name` | yes | |
| `engagement.engagementType` | yes | `scoped` or `ongoing` |
| `engagement.serviceLine`, `engagement.source` | yes | A near match is rejected unless confirmed |
| `engagement.confirmNewServiceLine`, `engagement.confirmNewSource` | no | |
| `engagement.stage` | no | Any open stage. Default `conversation` |
| `task` | no | `{ title, dueDate?, deadline?, estimate? }` |
| `logEntry` | no | Text, at most 600 characters |

A field that is not listed is rejected with `not_defined`.

## Events

| Subject | Events, in order |
|---|---|
| organization, if new | `organization_created`, `website_set` if given |
| contact, if new | `contact_created`, `channel_added` if given |
| engagement | `engagement_created`, `contact_linked` as `client`, `log_entry_added` if given, `task_added` if given |

An existing organization or contact gets no event, so its version does not change.

## Result

`{ status: "accepted", organizationId, contactId, engagementId, version, events, openTasks }`

`version` is the engagement's, ready to cite in the next write.

## Rejections

Nothing is stored. Each one names a field of the call.

| Case | Field | Rule |
|---|---|---|
| Unknown organization or contact | `organization.id`, `contact.id` | `not_found` |
| Marked as created in error | `organization.id`, `contact.id` | `created_in_error` |
| Contact of another organization | `contact.id` | `other_organization` |
| Marked do not contact | `organization.id` | `do_not_contact` |
| Open engagement in the service line | `engagement.serviceLine` | `open_engagement_exists`, with its ID in `remaining` |
| Website of another organization | `organization.website` | `domain_taken`, with its ID in `remaining` |
| Close to a value in use | `engagement.serviceLine`, `engagement.source`, `contact.channel.name` | `near_match`, with `nearMatches` |
| Stage `closed` or unknown | `engagement.stage` | `one_of: …` |
| Missing, empty or too long | the field | `missing`, `empty`, `too_long: N` |

Two rejections have no field: `stale`, with the organization's current version and the events since the one cited, and `key_conflict`, when the key was used with other content.

## Retired events in `append_events`

`lead_added`, `touch_added`, `follow_up_set`, `lead_contact_changed`, `lead_note_added`, `lead_note_retired`, `lead_converted`, `lead_dropped` and `lead_created_in_error` are rejected with `retired_type` at `events[i].type`. A void of a stored one is rejected with the same rule at `events[i].voids`.
