import { join } from 'node:path';
import { afterAll, describe, expect } from 'vitest';
import { crmRules } from '../../../src/core/crm/rules.ts';
import type { AppendResult, EventStore, NewEvent, Subject } from '../../../src/core/events/index.ts';
import { loadFixtures } from '../../support/crm-fixtures.ts';
import { appendNow, createContact, createEngagement, createOrganization, idOf, test } from '../../support/crm-store.ts';
import type { CrmStore, DailyStore } from '../../support/crm-store.ts';
import { makeWorkFolder } from '../../support/work-folder.ts';

const workFolder = makeWorkFolder();
afterAll(() => {
  workFolder.cleanup();
});

type World = {
  store: EventStore;
  org: Subject;
  ana: Subject;
  engagement: Subject;
  next(): string;
  on(subject: Subject, events: NewEvent[]): AppendResult;
  sequence(subject: Subject, type: string): number;
  advanceDays(days: number): void;
};

type Violation = { subject: Subject; events: NewEvent[] } | { create: Subject['kind']; events: NewEvent[] };

const stage = (value: string) => ({ type: 'stage_changed', data: { stage: value } });
const close = { type: 'engagement_closed', data: { closeReason: 'lost' } };
const mark = { type: 'created_in_error', data: { reason: 'duplicate' } };
const voidOf = (sequence: number) => ({ type: 'event_voided', data: { reason: 'mistake' }, voids: sequence });
const link = (contactId: string) => ({ type: 'contact_linked', data: { contactId, engagementRole: 'client' } });
const unlink = (contactId: string) => ({ type: 'contact_unlinked', data: { contactId } });
const waitOn = (contactId: string) => ({ type: 'task_added', data: { title: 'Get the logo', waitingOn: contactId } });

function world(crmStore: CrmStore | DailyStore): World {
  const ids = loadFixtures(crmStore.store);
  const id = (alias: string) => ids.get(alias) ?? '';
  let counter = 0;
  const next = () => {
    counter += 1;
    return `k-ru-${String(counter)}`;
  };
  return {
    store: crmStore.store,
    org: { kind: 'organization', id: id('org-northwind') },
    ana: { kind: 'contact', id: id('contact-ana') },
    engagement: { kind: 'engagement', id: id('eng-northwind-store') },
    next,
    on(subject, events) {
      const result = appendNow(crmStore.store, subject, next(), events);
      if (result.status !== 'accepted') throw new Error(`setup refused: ${JSON.stringify(result)}`);
      return result;
    },
    sequence(subject, type) {
      const found = crmStore.store.read(subject).events.filter((event) => event.type === type && event.voidedBy === null).at(-1);
      if (!found) throw new Error(`no ${type} on ${subject.id}`);
      return found.sequence;
    },
    advanceDays(days) {
      if (!('clock' in crmStore)) throw new Error('this case needs the dailyStore clock');
      crmStore.clock.advance(days * 86_400_000);
    },
  };
}

function addTask(w: World): string {
  const result = w.on(w.engagement, [{ type: 'task_added', data: { title: 'Send the proposal' } }]);
  return `tsk_${String(result.status === 'accepted' ? result.events[0]?.sequence : 0)}`;
}

const website = (value: string) => ({ type: 'website_set', data: { website: value } });
const document = (path: string) => ({ type: 'document_added', data: { path, title: 'Doc' } });

function withFolder(w: World, path: string): Violation {
  w.on(w.engagement, [{ type: 'engagement_changed', data: { folder: workFolder.folder } }]);
  return { subject: w.engagement, events: [document(path)] };
}

function newContact(w: World, name: string): Subject {
  return { kind: 'contact', id: idOf(createContact(w.store, w.org.id, name, w.next())) };
}

const cases: Record<string, (w: World) => Violation> = {
  not_found: () => ({ subject: { kind: 'engagement', id: 'eng_404' }, events: [stage('contacted')] }),
  created_in_error: (w) => {
    w.on(w.engagement, [mark]);
    return { subject: w.engagement, events: [stage('contacted')] };
  },
  empty: (w) => ({ subject: w.org, events: [{ type: 'organization_changed', data: { name: ' ' } }] }),
  empty_change: (w) => ({ subject: w.ana, events: [{ type: 'contact_changed', data: {} }] }),
  no_change: (w) => ({ subject: w.engagement, events: [stage('identified')] }),
  one_of: (w) => ({ subject: w.engagement, events: [stage('won')] }),
  near_match: (w) => {
    idOf(createEngagement(w.store, { organizationId: w.org.id, name: 'Support', source: 'upwork' }, w.next()));
    return { create: 'engagement', events: [{ type: 'engagement_created', data: { organizationId: w.org.id, name: 'x', engagementType: 'scoped', source: 'up work' } }] };
  },
  other_organization: (w) => {
    const other = idOf(createOrganization(w.store, 'Contoso Example Co', w.next()));
    return { create: 'engagement', events: [{ type: 'engagement_created', data: { organizationId: other, name: 'x', engagementType: 'scoped', earlierEngagementId: w.engagement.id } }] };
  },
  use_engagement_closed: (w) => ({ subject: w.engagement, events: [stage('closed')] }),
  use_engagement_reopened: (w) => {
    w.on(w.engagement, [close]);
    return { subject: w.engagement, events: [stage('contacted')] };
  },
  already_closed: (w) => {
    w.on(w.engagement, [close]);
    return { subject: w.engagement, events: [close] };
  },
  not_closed: (w) => ({ subject: w.engagement, events: [{ type: 'engagement_reopened', data: { stage: 'contacted' } }] }),
  use_new_engagement: (w) => {
    w.on(w.engagement, [stage('active'), close]);
    return { subject: w.engagement, events: [{ type: 'engagement_reopened', data: { stage: 'contacted' } }] };
  },
  already_linked: (w) => ({ subject: w.engagement, events: [link(w.ana.id)] }),
  not_linked: (w) => ({ subject: w.engagement, events: [unlink(newContact(w, 'Ben Example').id)] }),
  is_waiting_on: (w) => {
    w.on(w.engagement, [waitOn(w.ana.id)]);
    return { subject: w.engagement, events: [unlink(w.ana.id)] };
  },
  use_change_task: (w) => ({ subject: w.engagement, events: [{ type: 'waiting_on_cleared', data: {} }] }),
  duplicate_channel: (w) => ({ subject: w.ana, events: [{ type: 'channel_added', data: { name: 'email', value: 'ana@example.com' } }] }),
  main_channel_exists: (w) => {
    w.on(w.engagement, [{ type: 'channel_added', data: { name: 'slack', value: 'northwind' } }]);
    return { subject: w.engagement, events: [{ type: 'channel_added', data: { name: 'email', value: 'team@example.com' } }] };
  },
  channel_not_found: (w) => ({ subject: w.ana, events: [{ type: 'channel_retired', data: { channelId: 'chn_404' } }] }),
  already_marked: (w) => ({ subject: w.engagement, events: [mark, mark] }),
  has_records: (w) => ({ subject: w.org, events: [mark] }),
  is_linked: (w) => ({ subject: w.ana, events: [mark] }),
  creation_not_voidable: (w) => ({ subject: w.engagement, events: [voidOf(w.sequence(w.engagement, 'engagement_created'))] }),
  waiting_on_not_linked: (w) => {
    w.on(w.engagement, [waitOn(w.ana.id)]);
    return { subject: w.engagement, events: [voidOf(w.sequence(w.engagement, 'contact_linked'))] };
  },
  duplicate_link: (w) => {
    w.on(w.engagement, [unlink(w.ana.id)]);
    w.on(w.engagement, [link(w.ana.id)]);
    return { subject: w.engagement, events: [voidOf(w.sequence(w.engagement, 'contact_unlinked'))] };
  },
  linked_contact_in_error: (w) => {
    const ben = newContact(w, 'Ben Example');
    w.on(w.engagement, [link(ben.id)]);
    w.on(w.engagement, [unlink(ben.id)]);
    w.on(ben, [mark]);
    return { subject: w.engagement, events: [voidOf(w.sequence(w.engagement, 'contact_unlinked'))] };
  },
  organization_in_error: (w) => {
    const other: Subject = { kind: 'organization', id: idOf(createOrganization(w.store, 'Contoso Example Co', w.next())) };
    const ben: Subject = { kind: 'contact', id: idOf(createContact(w.store, other.id, 'Ben Example', w.next())) };
    w.on(ben, [mark]);
    w.on(other, [mark]);
    return { subject: ben, events: [voidOf(w.sequence(ben, 'created_in_error'))] };
  },
  task_not_found: (w) => ({ subject: w.engagement, events: [{ type: 'task_changed', data: { taskId: 'tsk_404', title: 'Other' } }] }),
  not_open: (w) => {
    const taskId = addTask(w);
    w.on(w.engagement, [
      { type: 'task_closed', data: { taskId } },
      { type: 'log_entry_added', data: { text: 'Done.', taskId } },
    ]);
    return { subject: w.engagement, events: [{ type: 'task_changed', data: { taskId, title: 'Other' } }] };
  },
  summary_required: (w) => ({ subject: w.engagement, events: [{ type: 'task_closed', data: { taskId: addTask(w) } }] }),
  reason_required: (w) => ({ subject: w.engagement, events: [{ type: 'task_dropped', data: { taskId: addTask(w) } }] }),
  note_not_found: (w) => ({ subject: w.engagement, events: [{ type: 'note_retired', data: { noteId: 'nte_404' } }] }),
  already_retired: (w) => {
    const added = w.on(w.engagement, [{ type: 'note_added', data: { noteKind: 'rule', text: 'Facturas en USD.' } }]);
    const noteId = `nte_${String(added.status === 'accepted' ? added.events[0]?.sequence : 0)}`;
    w.on(w.engagement, [{ type: 'note_retired', data: { noteId } }]);
    return { subject: w.engagement, events: [{ type: 'note_retired', data: { noteId } }] };
  },
  document_not_found: (w) => ({ subject: w.engagement, events: [{ type: 'document_changed', data: { documentId: 'doc_404', title: 'Doc' } }] }),
  not_absolute: (w) => ({ subject: w.engagement, events: [{ type: 'engagement_changed', data: { folder: 'relative/dir' } }] }),
  not_normalized: (w) => ({ subject: w.engagement, events: [{ type: 'engagement_changed', data: { folder: join(workFolder.folder, 'a') + '/./b' } }] }),
  no_folder: (w) => ({ subject: w.engagement, events: [document('proposal.md')] }),
  absolute_path: (w) => withFolder(w, join(workFolder.folder, 'proposal.md')),
  parent_segment: (w) => withFolder(w, '../x.md'),
  too_long: (w) => ({ subject: w.engagement, events: [{ type: 'note_added', data: { noteKind: 'rule', text: 'a'.repeat(281) } }] }),
  in_future: (w) => ({ subject: w.engagement, events: [{ type: 'payment_added', data: { date: '2999-01-01', netCents: 100 } }] }),
  gross_below_net: (w) => ({ subject: w.engagement, events: [{ type: 'payment_added', data: { date: '2026-11-02', netCents: 500, grossCents: 400 } }] }),
  after_became_active: (w) => {
    w.on(w.engagement, [stage('active')]);
    w.advanceDays(2);
    return { subject: w.engagement, events: [{ type: 'contract_date_set', data: { date: '2026-11-26' } }] };
  },
  other_source: () => ({ subject: { kind: 'source', id: 'upwork' }, events: [{ type: 'spend_added', data: { date: '2026-11-02', amountCents: 500, source: 'ads', description: 'Ads' } }] }),
  domain_taken: (w) => {
    const other: Subject = { kind: 'organization', id: idOf(createOrganization(w.store, 'Acme Studio', w.next())) };
    w.on(other, [website('acme.example')]);
    return { subject: w.org, events: [website('www.acme.example')] };
  },
  not_a_website: (w) => ({ subject: w.org, events: [website('acme')] }),
  retired_type: (w) => ({ subject: w.org, events: [{ type: 'lead_added', data: { serviceLine: 'cro', source: 'linkedin' } }] }),
};

describe('a rejected write never touches stored records (SC-004)', () => {
  test('every rule in crmRules has a case', () => {
    expect(crmRules.filter((rule) => !Object.hasOwn(cases, rule))).toEqual([]);
  });

  test.for(crmRules.map((rule) => [rule] as const))('%s', ([rule], { dailyStore: crmStore }) => {
    const build = cases[rule];
    if (!build) throw new Error(`no case for ${rule}`);
    const w = world(crmStore);
    const violation = build(w);
    const before = crmStore.snapshot();
    const logBefore = crmStore.logLines().length;
    const result =
      'create' in violation
        ? crmStore.store.append({ subject: { kind: violation.create }, version: 0, idempotencyKey: w.next(), events: violation.events })
        : appendNow(crmStore.store, violation.subject, w.next(), violation.events);
    expect(result).toMatchObject({ status: 'rejected', reason: 'invalid' });
    if (result.status !== 'rejected' || result.reason !== 'invalid') return;
    expect(result.rule.split(':')[0]).toBe(rule);
    expect(crmStore.snapshot()).toEqual(before);
    const lines = crmStore.logLines().slice(logBefore);
    expect(lines).toHaveLength(1);
    expect(Object.keys(lines[0] ?? {}).sort()).toEqual(['detail', 'eventTypes', 'idempotencyKey', 'reason', 'subject', 'time']);
    expect(lines[0]?.detail).toBe(`${result.field}: ${result.rule}`);
    expect(JSON.stringify(lines[0])).not.toContain('nearMatches');
    expect(JSON.stringify(lines[0])).not.toContain('up work');
  });

  test('duplicate_channel from a channel_changed', ({ crmStore }) => {
    const w = world(crmStore);
    const added = w.on(w.ana, [{ type: 'channel_added', data: { name: 'email', value: 'ana.b@example.com' } }]);
    const channelId = `chn_${String(added.status === 'accepted' ? added.events[0]?.sequence : '')}`;
    const before = crmStore.snapshot();
    const result = appendNow(crmStore.store, w.ana, w.next(), [{ type: 'channel_changed', data: { channelId, value: 'ana@example.com' } }]);
    expect(result).toEqual({ status: 'rejected', reason: 'invalid', field: 'events[0].data.value', rule: 'duplicate_channel' });
    expect(crmStore.snapshot()).toEqual(before);
  });
});

const companion: Record<Subject['kind'], NewEvent> = {
  organization: { type: 'organization_changed', data: { name: 'Northwind Batched Co' } },
  contact: { type: 'contact_changed', data: { name: 'Ana Batched' } },
  engagement: { type: 'engagement_changed', data: { name: 'Store rebuild (batched)' } },
  source: { type: 'spend_added', data: { date: '2026-11-02', amountCents: 1499, source: 'upwork', description: '80 connects' } },
};

function shifted(field: string, by: number): string {
  return field.replace(/^events\[(\d+)\]/, (_, index: string) => `events[${String(Number(index) + by)}]`);
}

function send(crmStore: CrmStore, w: World, violation: Violation, batched: boolean): AppendResult {
  if ('create' in violation) {
    const events = batched ? [...violation.events, companion[violation.create]] : violation.events;
    return crmStore.store.append({ subject: { kind: violation.create }, version: 0, idempotencyKey: w.next(), events });
  }
  const events = batched ? [companion[violation.subject.kind], ...violation.events] : violation.events;
  return appendNow(crmStore.store, violation.subject, w.next(), events);
}

const onlyAlone: Partial<Record<string, { field: string; rule: string }>> = {
  organization_in_error: { field: 'subject.id', rule: 'created_in_error' },
};

describe('a rule gives the same rejection whether its event is sent alone or batched with others (SC-003)', () => {
  test.for(crmRules.map((rule) => [rule] as const))('%s', ([rule], { dailyStore: crmStore }) => {
    const build = cases[rule];
    if (!build) throw new Error(`no case for ${rule}`);
    const single = (() => {
      const w = world(crmStore);
      const violation = build(w);
      return { w, violation, result: send(crmStore, w, violation, false) };
    })();
    const before = crmStore.snapshot();
    const batched = send(crmStore, single.w, single.violation, true);
    expect(crmStore.snapshot()).toEqual(before);
    if (single.result.status !== 'rejected' || single.result.reason !== 'invalid') throw new Error(`expected invalid, got ${JSON.stringify(single.result)}`);
    const by = 'create' in single.violation ? 0 : 1;
    const { status, reason, ...rest } = single.result;
    const expected = onlyAlone[rule]
      ? { status, reason, ...onlyAlone[rule] }
      : { status, reason, ...rest, field: shifted(single.result.field, by) };
    expect(batched).toEqual(expected);
  });

  test('an event after a mark in the same write is created_in_error, as it is in a later write', ({ crmStore }) => {
    const w = world(crmStore);
    const before = crmStore.snapshot();
    expect(appendNow(crmStore.store, w.engagement, w.next(), [mark, stage('contacted')])).toEqual({
      status: 'rejected',
      reason: 'invalid',
      field: 'subject.id',
      rule: 'created_in_error',
    });
    expect(crmStore.snapshot()).toEqual(before);
  });

  test('a void after a mark in the same write is created_in_error, as it is in a later write', ({ crmStore }) => {
    const w = world(crmStore);
    w.on(w.engagement, [stage('paused')]);
    const paused = w.sequence(w.engagement, 'stage_changed');
    const before = crmStore.snapshot();
    expect(appendNow(crmStore.store, w.engagement, w.next(), [mark, voidOf(paused)])).toEqual({
      status: 'rejected',
      reason: 'invalid',
      field: 'subject.id',
      rule: 'created_in_error',
    });
    expect(crmStore.snapshot()).toEqual(before);
  });

  test('a void batched before a mark is checked against the state just after the void', ({ crmStore }) => {
    const w = world(crmStore);
    const violation = cases.linked_contact_in_error?.(w);
    if (!violation || 'create' in violation) throw new Error('expected a write to an existing subject');
    const before = crmStore.snapshot();
    expect(appendNow(crmStore.store, violation.subject, w.next(), [...violation.events, mark])).toEqual({
      status: 'rejected',
      reason: 'invalid',
      field: 'events[0].voids',
      rule: 'linked_contact_in_error',
    });
    expect(crmStore.snapshot()).toEqual(before);
  });
});
