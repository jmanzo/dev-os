import type { Subject } from '../../src/core/events/index.ts';
import { appendNow, createEngagement, createOrganization, idOf, versionNow } from './crm-store.ts';
import type { CrmStore } from './crm-store.ts';
import type { WorkFolder } from './work-folder.ts';

export type CaseIds = {
  organizationId: string;
  contactId: string;
  engagement: Subject;
  contact: Subject;
  taskId: string;
  noteId: string;
  contactChannelId: string;
  engagementChannelId: string;
  documentId: string;
};

export type VersionOf = (subject: Subject) => number;
export type Input = Record<string, unknown>;

export type IntentCase = {
  name: string;
  input(ids: CaseIds, versionOf: VersionOf, key: string): Input;
  other(ids: CaseIds, versionOf: VersionOf, key: string): Input;
  invalidInputs(ids: CaseIds, versionOf: VersionOf, key: string): { input: Input; field: string; rule: string }[];
  limitInput?(ids: CaseIds, versionOf: VersionOf, key: string): Input;
  engagementTool: boolean;
  subject?(ids: CaseIds): Subject;
  markedOwnTest?: true;
};

export function setUpCase(crmStore: CrmStore, workFolder: WorkFolder, prefix = 'k-case'): CaseIds {
  const { store } = crmStore;
  const organizationId = idOf(createOrganization(store, 'Northwind Example Co', `${prefix}-org`));
  const contactId = idOf(
    store.append({
      subject: { kind: 'contact' },
      version: 0,
      idempotencyKey: `${prefix}-con`,
      events: [
        { type: 'contact_created', data: { organizationId, name: 'Ana Example' } },
        { type: 'channel_added', data: { name: 'whatsapp', value: '+1 555 0101' } },
      ],
    }),
  );
  const engagement: Subject = {
    kind: 'engagement',
    id: idOf(createEngagement(store, { organizationId, name: 'Store rebuild', folder: workFolder.folder }, `${prefix}-eng`)),
  };
  const set = appendNow(store, engagement, `${prefix}-set`, [
    { type: 'contact_linked', data: { contactId, engagementRole: 'client' } },
    { type: 'channel_added', data: { name: 'slack', value: 'northwind' } },
    { type: 'task_added', data: { title: 'Send the proposal' } },
    { type: 'note_added', data: { noteKind: 'rule', text: 'Facturas en USD.' } },
    { type: 'document_added', data: { path: 'proposal.md', title: 'Proposal' } },
  ]);
  if (set.status !== 'accepted') throw new Error(`case setup refused: ${JSON.stringify(set)}`);
  const sequenceAt = (index: number) => String(set.events[index]?.sequence);
  const contactRead = store.read({ kind: 'contact', id: contactId });
  return {
    organizationId,
    contactId,
    engagement,
    contact: { kind: 'contact', id: contactId },
    engagementChannelId: `chn_${sequenceAt(1)}`,
    taskId: `tsk_${sequenceAt(2)}`,
    noteId: `nte_${sequenceAt(3)}`,
    contactChannelId: `chn_${String(contactRead.events[1]?.sequence)}`,
    documentId: `doc_${sequenceAt(4)}`,
  };
}

export function currentVersions(crmStore: CrmStore): VersionOf {
  return (subject) => versionNow(crmStore.store, subject);
}

const on = (ids: CaseIds, versionOf: VersionOf, key: string, input: Input): Input => ({
  engagementId: ids.engagement.id,
  version: versionOf(ids.engagement),
  idempotencyKey: key,
  ...input,
});

const engagementCase = (
  name: string,
  valid: (ids: CaseIds) => Input,
  other: (ids: CaseIds) => Input,
  invalid: (ids: CaseIds) => { input: Input; field: string; rule: string }[],
  limit?: (ids: CaseIds) => Input,
): IntentCase => ({
  name,
  engagementTool: true,
  input: (ids, versionOf, key) => on(ids, versionOf, key, valid(ids)),
  other: (ids, versionOf, key) => on(ids, versionOf, key, other(ids)),
  invalidInputs: (ids, versionOf, key) => invalid(ids).map((entry) => ({ ...entry, input: on(ids, versionOf, key, entry.input) })),
  ...(limit ? { limitInput: (ids: CaseIds, versionOf: VersionOf, key: string) => on(ids, versionOf, key, limit(ids)) } : {}),
});

const long = (count: number) => 'a'.repeat(count);

const organizationOf = (ids: CaseIds): Subject => ({ kind: 'organization', id: ids.organizationId });

const organizationCase = (
  name: string,
  valid: (ids: CaseIds, version: number) => Input,
  other: (ids: CaseIds, version: number) => Input,
  invalid: (ids: CaseIds, version: number) => { input: Input; field: string; rule: string }[],
  limit?: (ids: CaseIds, version: number) => Input,
): IntentCase => {
  const at = (make: (ids: CaseIds, version: number) => Input) => (ids: CaseIds, versionOf: VersionOf, key: string) => ({ idempotencyKey: key, ...make(ids, versionOf(organizationOf(ids))) });
  return {
    name,
    engagementTool: false,
    subject: organizationOf,
    markedOwnTest: true,
    input: at(valid),
    other: at(other),
    invalidInputs: (ids, versionOf, key) => invalid(ids, versionOf(organizationOf(ids))).map((entry) => ({ ...entry, input: { idempotencyKey: key, ...entry.input } })),
    ...(limit ? { limitInput: at(limit) } : {}),
  };
};

const clientInput = (ids: CaseIds, version: number, engagement: Input = {}): Input => ({
  organization: { id: ids.organizationId, version },
  contact: { id: ids.contactId },
  engagement: { name: 'New checkout', engagementType: 'scoped', serviceLine: 'cro', source: 'linkedin', ...engagement },
  task: { title: 'Send the plan', dueDate: '2026-12-01', estimate: 30 },
  logEntry: 'Ana pidió un plan.',
});

export const intentCases: IntentCase[] = [
  organizationCase(
    'add_engagement',
    (ids, version) => clientInput(ids, version),
    (ids, version) => clientInput(ids, version, { name: 'Something else' }),
    (ids, version) => [
      { input: clientInput(ids, version, { serviceLine: ' ' }), field: 'engagement.serviceLine', rule: 'empty' },
      { input: clientInput(ids, version, { stage: 'closed' }), field: 'engagement.stage', rule: 'one_of: identified, contacted, conversation, proposal, active, waiting, paused' },
      { input: { ...clientInput(ids, version), contact: { id: 'con_404' } }, field: 'contact.id', rule: 'not_found' },
      { input: { ...clientInput(ids, version), task: { title: 'T', estimate: 481 } }, field: 'task.estimate', rule: 'out_of_range: 5-480' },
      { input: { ...clientInput(ids, version), colour: 'red' }, field: 'colour', rule: 'not_defined' },
    ],
    (ids, version) => ({ ...clientInput(ids, version), task: { title: long(121) } }),
  ),
  engagementCase(
    'add_task',
    () => ({ title: 'Follow up on the proposal', dueDate: '2026-11-24', estimate: 30 }),
    () => ({ title: 'Something else' }),
    (ids) => [
      { input: { title: 'T', dueDate: '2026-02-30' }, field: 'dueDate', rule: 'wrong_kind' },
      { input: { title: 'T', waitingOn: 'con_404' }, field: 'waitingOn', rule: 'not_linked' },
      { input: { title: 'T', colour: ids.taskId }, field: 'colour', rule: 'not_defined' },
      { input: { title: 'T', estimate: 481 }, field: 'estimate', rule: 'out_of_range: 5-480' },
    ],
    () => ({ title: long(121) }),
  ),
  engagementCase(
    'change_task',
    (ids) => ({ taskId: ids.taskId, dueDate: '2026-12-01', estimate: 45 }),
    (ids) => ({ taskId: ids.taskId, dueDate: '2026-12-02' }),
    (ids) => [
      { input: { taskId: ids.taskId }, field: 'input', rule: 'empty_change' },
      { input: { taskId: 'tsk_404', title: 'T' }, field: 'taskId', rule: 'task_not_found' },
      { input: { taskId: ids.taskId, estimate: 4 }, field: 'estimate', rule: 'out_of_range: 5-480' },
    ],
    (ids) => ({ taskId: ids.taskId, title: long(121) }),
  ),
  engagementCase(
    'close_task',
    (ids) => ({ taskId: ids.taskId, summary: 'Envié la propuesta.', nextTask: { title: 'Follow up', dueDate: '2026-11-24', estimate: 60 } }),
    (ids) => ({ taskId: ids.taskId, summary: 'Something else.' }),
    (ids) => [
      { input: { taskId: ids.taskId }, field: 'summary', rule: 'missing' },
      { input: { taskId: ids.taskId, summary: 'S', nextTask: { title: long(121) } }, field: 'nextTask.title', rule: 'too_long: 120' },
      { input: { taskId: ids.taskId, summary: 'S', nextTask: 'tomorrow' }, field: 'nextTask', rule: 'not_object' },
      { input: { taskId: ids.taskId, summary: 'S', nextTask: { title: 'T', estimate: 481 } }, field: 'nextTask.estimate', rule: 'out_of_range: 5-480' },
    ],
    (ids) => ({ taskId: ids.taskId, summary: long(601) }),
  ),
  engagementCase(
    'drop_task',
    (ids) => ({ taskId: ids.taskId, reason: 'The client cancelled it.' }),
    (ids) => ({ taskId: ids.taskId, reason: 'Something else.' }),
    (ids) => [
      { input: { taskId: ids.taskId }, field: 'reason', rule: 'missing' },
      { input: { taskId: 'tsk_404', reason: 'R' }, field: 'taskId', rule: 'task_not_found' },
    ],
    (ids) => ({ taskId: ids.taskId, reason: long(601) }),
  ),
  engagementCase(
    'add_note',
    () => ({ noteKind: 'decision', text: 'Phase 2 starts in January.' }),
    () => ({ noteKind: 'decision', text: 'Something else.' }),
    () => [
      { input: { noteKind: 'idea', text: 'T' }, field: 'noteKind', rule: 'one_of: rule, decision, contract, recurring, access' },
      { input: { noteKind: 'rule', text: '  ' }, field: 'text', rule: 'empty' },
    ],
    () => ({ noteKind: 'rule', text: long(281) }),
  ),
  engagementCase(
    'retire_note',
    (ids) => ({ noteId: ids.noteId, replacement: 'Facturas en USD, a 30 días.' }),
    (ids) => ({ noteId: ids.noteId }),
    (ids) => [
      { input: { noteId: 'nte_404' }, field: 'noteId', rule: 'note_not_found' },
      { input: { noteId: ids.noteId, noteKind: 'decision' }, field: 'noteKind', rule: 'not_allowed' },
    ],
    (ids) => ({ noteId: ids.noteId, replacement: long(281) }),
  ),
  engagementCase(
    'add_log_entry',
    (ids) => ({ text: 'Envié la propuesta por correo.', taskId: ids.taskId }),
    () => ({ text: 'Something else.' }),
    () => [
      { input: { text: 'T', taskId: 'tsk_404' }, field: 'taskId', rule: 'task_not_found' },
      { input: {}, field: 'text', rule: 'missing' },
    ],
    () => ({ text: long(601) }),
  ),
  engagementCase(
    'add_document',
    () => ({ path: 'proposal.md', title: 'Proposal' }),
    () => ({ path: 'notes/summary.md', title: 'Summary' }),
    () => [
      { input: { path: 'notes//summary.md', title: 'Odd' }, field: 'path', rule: 'not_normalized' },
      { input: { path: '../x.md', title: 'Parent' }, field: 'path', rule: 'parent_segment' },
    ],
    () => ({ path: 'proposal.md', title: long(121) }),
  ),
  engagementCase(
    'change_document',
    (ids) => ({ documentId: ids.documentId, title: 'Proposal, sent' }),
    (ids) => ({ documentId: ids.documentId, title: 'Something else' }),
    (ids) => [
      { input: { documentId: 'doc_404', title: 'T' }, field: 'documentId', rule: 'document_not_found' },
      { input: { documentId: ids.documentId, title: 'Proposal' }, field: 'title', rule: 'no_change' },
      { input: { documentId: ids.documentId, title: '  Proposal  ' }, field: 'title', rule: 'no_change' },
      { input: { documentId: ids.documentId, title: '  ' }, field: 'title', rule: 'empty' },
      { input: { documentId: ids.documentId }, field: 'title', rule: 'missing' },
      { input: { title: 'T' }, field: 'documentId', rule: 'missing' },
      { input: { documentId: ids.documentId, title: 'T', path: 'notes/summary.md' }, field: 'path', rule: 'not_defined' },
    ],
    (ids) => ({ documentId: ids.documentId, title: long(121) }),
  ),
  engagementCase(
    'add_payment',
    () => ({ date: '2026-09-01', net: '460.00', gross: '520.00' }),
    () => ({ date: '2026-09-02', net: '10.00' }),
    () => [
      { input: { date: '2026-02-30', net: '1.00' }, field: 'date', rule: 'wrong_kind' },
      { input: { date: '2026-09-01', net: '4.5.0' }, field: 'net', rule: 'wrong_kind' },
      { input: { date: '2026-09-01', net: '0.00' }, field: 'net', rule: 'out_of_range: 1-100000000' },
      { input: { date: '2026-09-01', net: '9.00', gross: '8.00' }, field: 'gross', rule: 'gross_below_net' },
      { input: { date: '2026-09-01', net: '1.00', tip: '1' }, field: 'tip', rule: 'not_defined' },
      { input: { date: '2026-09-01' }, field: 'net', rule: 'missing' },
      { input: { date: '2026-09-01', net: '-1' }, field: 'net', rule: 'wrong_kind' },
    ],
  ),
  {
    name: 'mark_channel_checked',
    engagementTool: false,
    input: (ids, versionOf, key) => ({
      idempotencyKey: key,
      checks: [
        { subject: ids.contact, version: versionOf(ids.contact), channelIds: [ids.contactChannelId] },
        { subject: ids.engagement, version: versionOf(ids.engagement), channelIds: [ids.engagementChannelId] },
      ],
    }),
    other: (ids, versionOf, key) => ({ idempotencyKey: key, checks: [{ subject: ids.contact, version: versionOf(ids.contact), channelIds: [ids.contactChannelId] }] }),
    invalidInputs: (ids, versionOf, key) => [
      {
        input: { idempotencyKey: key, checks: [{ subject: ids.contact, version: versionOf(ids.contact), channelIds: [ids.contactChannelId, ids.contactChannelId] }] },
        field: 'checks[0].channelIds[1]',
        rule: 'named_twice',
      },
      {
        input: { idempotencyKey: key, checks: [{ subject: ids.contact, version: versionOf(ids.contact), channelIds: [ids.engagementChannelId] }] },
        field: 'checks[0].channelIds[0]',
        rule: 'channel_not_found',
      },
    ],
  },
];
