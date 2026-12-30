# DevOS

The operating system for the owner's client work, of any kind and from any origin: the organizations and people he serves or may serve, the contracts and scopes of work with them, and the follow-ups and deadlines that come from those. Own products and personal work are out of scope.

## Language

This glossary holds only domain terms, never general programming terms. Domain names (table names, enum names and values, event types, and the noun of every MCP tool) MUST be one of these terms written in snake_case, such as `engagement_role` for **Engagement role**, or a value written in backticks in a definition. The check fails on any domain name that is not listed here. Terms carry no lists of words to avoid: a word that is not here is not a domain name.

### People and organizations

**Organization**:
The company or business an engagement is with. Recorded by `organization_created`; a new name is `organization_changed`. It may have a website and a do-not-contact mark, and it keeps the leads stored while DevOS had them.

**Website**:
An organization's website, set with `website_set`. Its normalized domain identifies the organization: two live organizations cannot share one.

**Do not contact**:
The mark `do_not_contact_set` on an organization that asked not to be contacted. `add_engagement` is rejected on it until the mark is voided.

**Contact**:
Any person the owner communicates with. Belongs to an organization and has its own channels. Recorded by `contact_created`; a new name or organization, such as a job move, is `contact_changed`.

**Engagement role**:
The part a contact plays on one engagement: `client`, `collaborator` or `third_party`. Held on the engagement contact, never on the contact.

**Engagement contact**:
The link between a contact and an engagement, which holds the contact's engagement role on it. A contact can be linked to several engagements, with a different role on each. Created by `contact_linked`; its role changes with `engagement_role_changed`, and it ends with `contact_unlinked`.

**Client**:
The engagement role of the contact who hires, decides scope and price, and approves on an engagement. A role on an engagement, not a kind of person.

**Collaborator**:
The engagement role of a contact from the client's own organization who takes part in an engagement but does not decide scope or price.

**Third party**:
The engagement role of a contact from outside the client's organization who is involved in an engagement, such as a vendor or a logistics provider.

**Channel**:
A named way to reach a contact, kept as a name and a value or link, such as `whatsapp` and a number. Added with `channel_added`, given a new value with `channel_changed`, and retired with `channel_retired`. An engagement has at most one channel, its main channel. A channel also keeps when it was last checked, recorded by `channel_checked` with the server's time, and an access hint.

**Access hint**:
A short note, at most 120 characters, on how the owner's own setup opens a channel, such as which account or profile to use. Given when the channel is added, or later with `access_hint_set`. It never holds a password.

**Search**:
The read that returns candidate organizations and contacts for a name, website or channel value, with their open engagements and do-not-contact mark. It never picks one.

### Work

**Engagement**:
One concrete contract or scope of work with an organization. An organization can have several, open and closed at the same time. Recorded by `engagement_created`; a new name, engagement type, service line, source or engagement folder is `engagement_changed`.

**Engagement folder**:
The folder on the owner's Mac that holds an engagement's working files, kept as an absolute path that must exist when it is set. It can be anywhere on the Mac. Documents are registered by their path inside it.

**Engagement type**:
Whether an engagement is `scoped`, a closed scope with deliverables, or `ongoing`, a continuing role such as monthly maintenance of a store.

**Prospect**:
An engagement that has no contract yet. An engagement has a contract once it has been `active` or has a contract date.

**Stage**:
Where an engagement is in its life: `identified`, `contacted`, `conversation`, `proposal`, `active`, `waiting`, `paused` or `closed`. `waiting` means the whole engagement is held by the client with no work in progress, such as a quote awaiting approval; `paused` means the owner holds it, or no one does. Who is awaited on a task is not a stage. A move between stages other than `closed` is `stage_changed`.

**Waiting on**:
The contact an open task is waiting for, of any engagement role and linked to the task's engagement. A task with no waiting on is one the owner owes. Waiting since is the time of the event that set it. The engagement-level events `waiting_on_set` and `waiting_on_cleared` shipped in spec 004 and are rejected from spec 005 on; every wait is held on a task.

**Service line**:
The kind of work an engagement is for, such as development or CRO, named in free text.

**Source**:
Where an engagement first came from, named in one free-text word or short phrase, such as `upwork` or `referral from X`. A spend has a source too, the one it was paid to get clients from.

**Contract date**:
The day an engagement's contract started: the day it became `active`, or a date the owner gives with `contract_date_set`, which wins. Voiding it returns the engagement to the day it became `active`, or to no contract.

### Tasks

**Task**:
One unit of work on an engagement: a title of at most 120 characters, an optional due date (a calendar date in the owner's time zone), a deadline flag, an optional waiting on and an optional estimate. Added with `task_added`; a new title, due date, deadline flag, waiting on or estimate is `task_changed`. Open until it is closed with `task_closed` or dropped with `task_dropped`. It cannot be closed without a summary of what was done, which is written as a log entry, and it cannot be dropped without a reason, also written as a log entry.

**Deadline**:
A task whose due date was committed to the client or set by a contract, such as an offer that expires. Marked by the task's deadline flag.

**Estimate**:
How long the owner expects a task to take, in whole minutes from 5 to 480. Optional on a task. A task longer than a working day is split into several. The day list orders by it within each priority level.

**Next action**:
The open task on an engagement with the earliest due date. A task with no due date is the next action only when no open task has one.

### Leads (history)

DevOS no longer prospects. The terms from Lead to Lead note name what is stored from when it did: they stay readable, and the core rejects a new event of theirs and a void of a stored one.

**Lead**:
A record on an organization the owner planned to write to or had written to, with no conversation yet. It has a service line, a source and at most one contact of that organization, which changes with `lead_contact_changed`. Recorded by `lead_added`; a lead recorded by mistake is marked `lead_created_in_error`. A lead is not a prospect.

**Lead stage**:
Where a lead is in the sequence: `to_contact` until it has a touch that is not a warm-up, then `contacted`. Computed, never stored. Not the engagement's stage.

**Touch**:
A message the owner sent to a lead, recorded by `touch_added` with a channel name, a summary of at most 600 characters and the server's time. DevOS sends nothing.

**Warm-up**:
A touch with `warmUp` that is not a message, such as a connection request. It is never a step.

**Step**:
The place of a touch in the owner's sequence: 1 hook, 2 bump, 3 value, 4 priority, 5 breakup. Computed from a lead's touches.

**Follow-up**:
The date of a lead's next touch, set by a touch from the sequence or given with `follow_up_set`. Not the day list's "follow-up due", which is a task waiting on a contact.

**Conversion**:
The reply that turns a lead into client work, recorded by `lead_converted`. It closes the lead and creates its engagement in `conversation`.

**Dropped**:
A lead closed with `lead_dropped` and a reason: `no_response`, `disqualified` or `lost`.

**Lead note**:
A short statement on a lead, at most 280 characters, added with `lead_note_added` and taken out with `lead_note_retired`.

### Knowledge

**Note**:
A short statement in force on an engagement, holding one idea in at most 280 characters. Added with `note_added` and retired with `note_retired`. Retiring a note takes it out of the notes in force and keeps it stored. A note never changes: a new version is a new note that replaces the retired one, of the same note kind unless another is given.

**Note kind**:
What a note is about: `rule` for how the client wants things done, `decision` for something agreed, `contract` for terms such as type, rate, payment points or a weekly cap of hours, `recurring` for a commitment that repeats, or `access` for the tools and links an engagement uses. A note never holds a password.

**Log entry**:
A record of what happened on an engagement, in at most 600 characters: work done, something sent, a decision, news from a channel, or work interrupted. Free text with no kind. Recorded by `log_entry_added` and never edited.

**Document**:
A file in the engagement folder, registered with `document_added` by its path relative to that folder and a title of at most 120 characters. The file must exist inside the folder when it is registered. `document_changed` corrects its title; the path and the ID never change. A correction can be voided, a registration cannot. DevOS holds the path and never the content.

**Import manifest**:
The file, one per engagement, that states an engagement's current state for the import. The host drafts it from the old ficha, the owner approves it, and the loader writes it through the validated write path. It is never stored in DevOS.

### Money

**Spend**:
Money paid to get clients, such as Upwork connects or a paid ad. Recorded by `spend_added` on a `source` subject, with a date, an amount in USD, a source and a description of at most 120 characters. It can be voided.

**Payment**:
Money received on an engagement, recorded by `payment_added` with a date, the net amount and an optional gross amount, in USD. It counts under its engagement's source. It can be voided.

**Acquisition**:
An organization's first contract: its engagement with the earliest contract date, counted on that date under that engagement's source. Computed, never stored. The organization's later engagements are not acquisitions.

**Acquisition cost**:
A source's spend divided by its acquisitions in a period. Computed, never stored.

**Acquisition report**:
The read `acquisition_report`: one row per source with its spend, prospects, acquisitions, acquisition cost, net received and ROI, for all time or a period. Computed on demand and never stored.

**History list**:
The file `history_list` that the host drafts from the old money sheet and the owner approves, holding the spends, past engagements, sources, contract dates and payments that `devos history` loads once. It is never stored in DevOS, and the real one stays outside the repository.

### Daily flow

**Standup**:
The read that starts the owner's working session. It returns the day list, the tasks closed today, Next due and a summary of the other tasks that wait on a contact. Per open engagement, it returns what else is pending and which channels to check since when, with alerts, the steps to follow and the rules for work blocks.

**Work block**:
A calendar event that reserves time for one task. The host creates it through its own calendar connection, and DevOS never stores it. Its description is the task ID and the time the host last gave it.

**Day list**:
The open tasks that need attention today: overdue, due today, a deadline due the next business day, or a follow-up due because the task has waited on a contact for 3 business days. Ordered by priority level, then by estimate with the shortest first. A business day is Monday to Friday in the owner's time zone. Computed on each standup and never stored.

**Next due**:
The 5 open tasks with the nearest due date after today that are not on the day list, of every open engagement except those in `identified` or `paused`. Computed on each read and never stored.

**Engagement brief**:
The read for the one engagement the owner chose to work: its current state, notes in force, latest log entries and documents.

**Alert**:
A finding the standup computes on each read and never stores. Its kind is `no_log_entry`, `no_open_task`, `channel_not_checked`, `budget_exceeded`, `backup_failed` or `backup_not_pulled`. `backup_not_pulled`: no backup has been pulled to the Mac for 2 calendar days. The host shows the owner only the backup and budget ones.

**Backup**:
A copy of the whole database, taken on the first standup of each day or on demand, named with its date (and time, when on demand), kept 30 days on the production volume and pulled daily to a folder on the owner's Mac. It is restored with the server stopped.

**Cutover**:
The day the import runs, 2026-12-05. The old bitácoras are frozen that day, and DevOS becomes the only source of truth; nothing is written to both.

### Records

**Event**:
An immutable record of one change. Current state is computed from events, and a correction is a new event that voids an earlier one.

**Event type**:
What kind of change an event records, such as a stage change or a task closed. Each event type is named in this glossary when the spec that introduces it is written.

**Subject**:
The record an event belongs to: an engagement, or an organization or contact when the change belongs to no engagement, or a source for a spend. Each subject has its own version. A source subject has no row: it exists once it has an event.

**Subject kind**:
Which kind of record a subject is: `engagement`, `organization`, `contact` or `source`. The value `agent` shipped in specs 002 to 004 and is unused; spec 005 removes it.

**Void**:
An event of type `event_voided` that cancels an earlier event of the same subject by reference. The cancelled event stays stored and visible, marked as voided.

**Created in error**:
An organization, contact or engagement recorded by mistake, marked by an event of this name. It stays readable by its ID with its history, drops out of other records' lists, and receives no new events except a void of the mark, which restores it.

### Closing

**Closed**:
An engagement in stage `closed`, with a close reason. The organization and its other engagements stay open, and a closed engagement can still receive events. Recorded by `engagement_closed`. A closed engagement that never had a contract can be reopened with `engagement_reopened`.

**Close reason**:
Why an engagement is closed: `completed`, `lost`, `disqualified` or `no_response`.
