import { create, invalid, read, write } from './crm-scenarios.ts';
import type { Later, Results, Scenario, ScenarioContext, Step } from './scenario.ts';

type Event = { type: string; data: Record<string, unknown>; voids?: number };
type Case = NonNullable<Step['case']>;

const accepted = { status: 'accepted' };
const engagementId = 'eng_4';

function resolve<T>(value: Later<T>, results: Results, context: ScenarioContext): T {
  return typeof value === 'function' ? (value as (results: Results, context: ScenarioContext) => T)(results, context) : value;
}

export function setUp(key: string, engagement: Later<Record<string, unknown>> = {}): Step[] {
  return [
    create('organization', `${key}-org`, [{ type: 'organization_created', data: { name: 'Northwind Example Co' } }], accepted),
    create(
      'contact',
      `${key}-con`,
      [
        { type: 'contact_created', data: { organizationId: 'org_1', name: 'Ana Example' } },
        { type: 'channel_added', data: { name: 'email', value: 'ana@example.com' } },
      ],
      accepted,
    ),
    {
      call: 'append_events',
      input: (results: Results, context: ScenarioContext) => ({
        subject: { kind: 'engagement' },
        version: 0,
        idempotencyKey: `${key}-eng`,
        events: [{ type: 'engagement_created', data: { organizationId: 'org_1', name: 'Store rebuild', engagementType: 'scoped', ...resolve(engagement, results, context) } }],
      }),
      expect: { status: 'accepted', events: [{ subject: { id: engagementId } }] },
    },
    write('engagement', engagementId, 4, `${key}-link`, [{ type: 'contact_linked', data: { contactId: 'con_2', engagementRole: 'client' } }], accepted),
  ];
}

export function intentStep(
  call: string,
  key: string,
  version: number,
  input: Later<Record<string, unknown>>,
  expect: Step['expect'],
  options: { case?: Case; as?: string } = {},
): Step {
  return {
    call,
    input: (results: Results, context: ScenarioContext) => ({ engagementId, version, idempotencyKey: key, ...resolve(input, results, context) }),
    expect,
    ...options,
  };
}

export function appendStep(key: string, version: number, events: Later<Event[]>, expect: Step['expect']): Step {
  return write('engagement', engagementId, version, key, events as Event[] | ((results: Results) => Event[]), expect);
}

const taskScenarios: Scenario[] = [
  {
    name: 'add a task and close it with a next task',
    domain: 'crm',
    steps: [
      ...setUp('k-w-close'),
      intentStep('add_task', 'k-w-close-add', 5, { title: 'Send the proposal', dueDate: '2026-11-23', deadline: true }, { status: 'accepted', taskId: 'tsk_6', version: 6 }),
      intentStep(
        'close_task',
        'k-w-close-close',
        6,
        { taskId: 'tsk_6', summary: 'Envié la propuesta revisada.', nextTask: { title: 'Follow up on the proposal', dueDate: '2026-11-24', waitingOn: 'con_2' } },
        {
          status: 'accepted',
          version: 9,
          taskId: 'tsk_9',
          events: [{ type: 'task_closed' }, { type: 'log_entry_added', data: { text: 'Envié la propuesta revisada.', taskId: 'tsk_6' } }, { type: 'task_added' }],
          openTasks: [{ taskId: 'tsk_9', title: 'Follow up on the proposal', dueDate: '2026-11-24', deadline: false, waitingOn: { contactId: 'con_2', name: 'Ana Example' } }],
        },
      ),
      read('engagement', engagementId, { status: 'ok', version: 9, state: { openTasks: [{ taskId: 'tsk_9' }] } }),
    ],
  },
  {
    name: 'drop a task with a reason',
    domain: 'crm',
    steps: [
      ...setUp('k-w-drop'),
      intentStep('add_task', 'k-w-drop-add', 5, { title: 'Send the proposal' }, { status: 'accepted', taskId: 'tsk_6' }),
      intentStep('drop_task', 'k-w-drop-drop', 6, { taskId: 'tsk_6' }, invalid('reason', 'missing')),
      intentStep(
        'drop_task',
        'k-w-drop-drop',
        6,
        { taskId: 'tsk_6', reason: 'The client cancelled it.' },
        { status: 'accepted', version: 8, events: [{ type: 'task_dropped' }, { type: 'log_entry_added', data: { text: 'The client cancelled it.', taskId: 'tsk_6' } }] },
      ),
      read('engagement', engagementId, { status: 'ok', state: { openTasks: [] } }),
    ],
  },
  {
    name: 'change a due date and remove it',
    domain: 'crm',
    steps: [
      ...setUp('k-w-due'),
      intentStep('add_task', 'k-w-due-add', 5, { title: 'Send the proposal', dueDate: '2026-11-23' }, { status: 'accepted', taskId: 'tsk_6' }),
      intentStep('change_task', 'k-w-due-1', 6, { taskId: 'tsk_6', dueDate: '2026-12-01' }, { status: 'accepted', version: 7 }),
      read('engagement', engagementId, { status: 'ok', state: { openTasks: [{ taskId: 'tsk_6', dueDate: '2026-12-01' }] } }),
      intentStep('change_task', 'k-w-due-2', 7, { taskId: 'tsk_6', dueDate: null }, { status: 'accepted', version: 8 }),
      read('engagement', engagementId, { status: 'ok', state: { openTasks: [{ taskId: 'tsk_6', dueDate: null }] } }),
    ],
  },
  {
    name: 'an estimate is stored, cleared and bounded',
    domain: 'crm',
    steps: [
      ...setUp('k-w-est'),
      intentStep('add_task', 'k-w-est-add', 5, { title: 'Send the proposal', estimate: 30 }, { status: 'accepted', taskId: 'tsk_6', version: 6 }),
      intentStep('add_task', 'k-w-est-bad', 6, { title: 'Too long', estimate: 481 }, invalid('estimate', 'out_of_range: 5-480')),
      read('engagement', engagementId, { status: 'ok', state: { openTasks: [{ taskId: 'tsk_6', estimate: 30 }] } }),
      intentStep('change_task', 'k-w-est-same', 6, { taskId: 'tsk_6', estimate: 30 }, invalid('input', 'no_change')),
      intentStep('change_task', 'k-w-est-clear', 6, { taskId: 'tsk_6', estimate: null }, { status: 'accepted', version: 7 }),
      read('engagement', engagementId, { status: 'ok', state: { openTasks: [{ taskId: 'tsk_6', estimate: null }] } }),
      intentStep(
        'close_task',
        'k-w-est-close',
        7,
        { taskId: 'tsk_6', summary: 'Hecho.', nextTask: { title: 'Follow up', estimate: 60 } },
        { status: 'accepted', version: 10, taskId: 'tsk_10', openTasks: [{ taskId: 'tsk_10', estimate: 60 }] },
      ),
    ],
  },
  {
    name: 'task rules on both write paths',
    domain: 'crm',
    steps: [
      ...setUp('k-w-rules'),
      intentStep('add_task', 'k-w-rules-add', 5, { title: 'Send the proposal' }, { status: 'accepted', taskId: 'tsk_6' }),
      appendStep('k-w-rules-1', 6, [{ type: 'task_closed', data: { taskId: 'tsk_6' } }], invalid('events[0]', 'summary_required')),
      appendStep('k-w-rules-2', 6, [{ type: 'task_dropped', data: { taskId: 'tsk_6' } }], invalid('events[0]', 'reason_required')),
      intentStep('change_task', 'k-w-rules-3', 6, { taskId: 'tsk_999', title: 'Other' }, invalid('taskId', 'task_not_found')),
      intentStep('change_task', 'k-w-rules-4', 6, { taskId: 'tsk_6' }, invalid('input', 'empty_change')),
      intentStep('change_task', 'k-w-rules-5', 6, { taskId: 'tsk_6', title: 'Send the proposal' }, invalid('input', 'no_change')),
      appendStep('k-w-rules-6', 6, [{ type: 'event_voided', data: { reason: 'mistake' }, voids: 6 }], invalid('events[0].voids', 'creation_not_voidable')),
      intentStep('add_task', 'k-w-rules-7', 6, { title: 'a'.repeat(121) }, invalid('title', 'too_long: 120')),
      intentStep('close_task', 'k-w-rules-8', 6, { taskId: 'tsk_6', summary: 'Done.' }, { status: 'accepted', version: 8 }),
      intentStep('change_task', 'k-w-rules-9', 8, { taskId: 'tsk_6', title: 'Other' }, invalid('taskId', 'not_open')),
    ],
  },
];

const contact = (name: string, key: string): Step =>
  create('contact', key, [{ type: 'contact_created', data: { organizationId: 'org_1', name } }], accepted);
const linkStep = (key: string, version: number, contactId: string, engagementRole: string): Step =>
  appendStep(key, version, [{ type: 'contact_linked', data: { contactId, engagementRole } }], accepted);

const waitingScenarios: Scenario[] = [
  {
    name: 'a task waits on a collaborator, then on no one',
    domain: 'crm',
    steps: [
      ...setUp('k-w-wait'),
      contact('Ben Example', 'k-w-wait-ben'),
      linkStep('k-w-wait-ben-link', 5, 'con_6', 'collaborator'),
      intentStep('add_task', 'k-w-wait-add', 7, { title: 'Get the logo', waitingOn: 'con_6' }, { status: 'accepted', taskId: 'tsk_8' }),
      read('engagement', engagementId, { status: 'ok', state: { openTasks: [{ taskId: 'tsk_8', waitingOn: { contactId: 'con_6', name: 'Ben Example' } }] } }),
      intentStep('change_task', 'k-w-wait-clear', 8, { taskId: 'tsk_8', waitingOn: null }, { status: 'accepted', version: 9 }),
      read('engagement', engagementId, { status: 'ok', state: { openTasks: [{ taskId: 'tsk_8', waitingOn: null, waitingSince: null }] } }),
    ],
  },
  {
    name: 'an unlink is refused while a task waits, and accepted after the close',
    domain: 'crm',
    steps: [
      ...setUp('k-w-unlink'),
      intentStep('add_task', 'k-w-unlink-add', 5, { title: 'Get the logo', waitingOn: 'con_2' }, { status: 'accepted', taskId: 'tsk_6' }),
      appendStep('k-w-unlink-1', 6, [{ type: 'contact_unlinked', data: { contactId: 'con_2' } }], invalid('events[0].data.contactId', 'is_waiting_on', { remaining: ['tsk_6'] })),
      intentStep('close_task', 'k-w-unlink-close', 6, { taskId: 'tsk_6', summary: 'Got the logo.' }, { status: 'accepted', version: 8 }),
      appendStep('k-w-unlink-2', 8, [{ type: 'contact_unlinked', data: { contactId: 'con_2' } }], { status: 'accepted', version: 9 }),
    ],
  },
  {
    name: 'waiting on rules: use_change_task, not_linked and a void',
    domain: 'crm',
    steps: [
      ...setUp('k-w-wrules'),
      appendStep('k-w-wrules-1', 5, [{ type: 'waiting_on_set', data: { contactId: 'con_2' } }], invalid('events[0].type', 'use_change_task')),
      contact('Ben Example', 'k-w-wrules-ben'),
      intentStep('add_task', 'k-w-wrules-2', 5, { title: 'Get the logo', waitingOn: 'con_6' }, invalid('waitingOn', 'not_linked')),
      intentStep('add_task', 'k-w-wrules-3', 5, { title: 'Get the logo', waitingOn: 'con_2' }, { status: 'accepted', taskId: 'tsk_7' }),
      appendStep('k-w-wrules-4', 7, [{ type: 'event_voided', data: { reason: 'mistake' }, voids: 5 }], invalid('events[0].voids', 'waiting_on_not_linked')),
    ],
  },
];

type Guarantee = {
  tool: string;
  key: string;
  version: number;
  valid: Later<Record<string, unknown>>;
  accepted: Record<string, unknown>;
  invalid: { input: Later<Record<string, unknown>>; field: string; rule: string };
  limit?: { input: Later<Record<string, unknown>>; field: string; rule: string };
};

export function guaranteeSteps(entry: Guarantee): Step[] {
  const first = `${entry.key}-first`;
  const after = typeof entry.accepted.version === 'number' ? entry.accepted.version : entry.version;
  return [
    intentStep(entry.tool, `${entry.key}-1`, entry.version, entry.valid, entry.accepted, { case: 'accepted', as: first }),
    { ...intentStep(entry.tool, `${entry.key}-1`, entry.version, entry.valid, (results: Results) => results[first] as Record<string, unknown>), case: 'retry' },
    intentStep(entry.tool, `${entry.key}-2`, entry.version, entry.valid, { status: 'rejected', reason: 'stale', version: after }, { case: 'stale' }),
    intentStep(entry.tool, `${entry.key}-3`, after, entry.invalid.input, invalid(entry.invalid.field, entry.invalid.rule), { case: 'invalid' }),
    ...(entry.limit ? [intentStep(entry.tool, `${entry.key}-4`, after, entry.limit.input, invalid(entry.limit.field, entry.limit.rule), { case: 'limit' })] : []),
  ];
}

const withTask = (key: string): Step[] => [...setUp(key), intentStep('add_task', `${key}-task`, 5, { title: 'Send the proposal' }, { status: 'accepted', taskId: 'tsk_6' })];
const withTwoTasks = (key: string): Step[] => [
  ...withTask(key),
  intentStep('add_task', `${key}-task-2`, 6, { title: 'Book the review' }, { status: 'accepted', taskId: 'tsk_7' }),
];
const long = (count: number) => 'a'.repeat(count);

const taskGuarantees: Scenario[] = [
  {
    name: 'add_task keeps the write guarantees on both doors',
    domain: 'crm',
    steps: [
      ...setUp('k-wg-add'),
      ...guaranteeSteps({
        tool: 'add_task',
        key: 'k-wg-add',
        version: 5,
        valid: { title: 'Send the proposal' },
        accepted: { status: 'accepted', version: 6, taskId: 'tsk_6' },
        invalid: { input: { title: 'T', dueDate: '2026-02-30' }, field: 'dueDate', rule: 'wrong_kind' },
        limit: { input: { title: long(121) }, field: 'title', rule: 'too_long: 120' },
      }),
    ],
  },
  {
    name: 'change_task keeps the write guarantees on both doors',
    domain: 'crm',
    steps: [
      ...withTask('k-wg-change'),
      ...guaranteeSteps({
        tool: 'change_task',
        key: 'k-wg-change',
        version: 6,
        valid: { taskId: 'tsk_6', dueDate: '2026-12-01' },
        accepted: { status: 'accepted', version: 7 },
        invalid: { input: { taskId: 'tsk_6' }, field: 'input', rule: 'empty_change' },
        limit: { input: { taskId: 'tsk_6', title: long(121) }, field: 'title', rule: 'too_long: 120' },
      }),
    ],
  },
  {
    name: 'close_task keeps the write guarantees on both doors',
    domain: 'crm',
    steps: [
      ...withTwoTasks('k-wg-close'),
      ...guaranteeSteps({
        tool: 'close_task',
        key: 'k-wg-close',
        version: 7,
        valid: { taskId: 'tsk_6', summary: 'Envié la propuesta.', nextTask: { title: 'Follow up' } },
        accepted: { status: 'accepted', version: 10, taskId: 'tsk_10', openTasks: [{ taskId: 'tsk_7' }, { taskId: 'tsk_10' }] },
        invalid: { input: { taskId: 'tsk_7' }, field: 'summary', rule: 'missing' },
        limit: { input: { taskId: 'tsk_7', summary: long(601) }, field: 'summary', rule: 'too_long: 600' },
      }),
    ],
  },
  {
    name: 'drop_task keeps the write guarantees on both doors',
    domain: 'crm',
    steps: [
      ...withTwoTasks('k-wg-drop'),
      ...guaranteeSteps({
        tool: 'drop_task',
        key: 'k-wg-drop',
        version: 7,
        valid: { taskId: 'tsk_6', reason: 'The client cancelled it.' },
        accepted: { status: 'accepted', version: 9 },
        invalid: { input: { taskId: 'tsk_7' }, field: 'reason', rule: 'missing' },
        limit: { input: { taskId: 'tsk_7', reason: long(601) }, field: 'reason', rule: 'too_long: 600' },
      }),
    ],
  },
];

const withNote = (key: string): Step[] => [
  ...setUp(key),
  intentStep('add_note', `${key}-note`, 5, { noteKind: 'rule', text: 'Facturas en USD.' }, { status: 'accepted', noteId: 'nte_6' }),
];

const noteScenarios: Scenario[] = [
  {
    name: 'add two notes, retire one with a replacement',
    domain: 'crm',
    steps: [
      ...withNote('k-w-notes'),
      intentStep('add_note', 'k-w-notes-2', 6, { noteKind: 'access', text: 'The store admin is in the shared vault.' }, { status: 'accepted', noteId: 'nte_7' }),
      intentStep(
        'retire_note',
        'k-w-notes-3',
        7,
        { noteId: 'nte_6', replacement: 'Facturas en USD, a 30 días.' },
        { status: 'accepted', version: 9, noteId: 'nte_9', events: [{ type: 'note_retired' }, { type: 'note_added', data: { noteKind: 'rule', text: 'Facturas en USD, a 30 días.' } }] },
      ),
      read('engagement', engagementId, {
        status: 'ok',
        state: {
          notesInForce: [
            { noteId: 'nte_7', noteKind: 'access', text: 'The store admin is in the shared vault.' },
            { noteId: 'nte_9', noteKind: 'rule', text: 'Facturas en USD, a 30 días.' },
          ],
        },
      }),
      intentStep('retire_note', 'k-w-notes-4', 9, { noteId: 'nte_6' }, invalid('noteId', 'already_retired')),
      intentStep('retire_note', 'k-w-notes-5', 9, { noteId: 'nte_404' }, invalid('noteId', 'note_not_found')),
      intentStep('add_note', 'k-w-notes-6', 9, { noteKind: 'idea', text: 'T' }, invalid('noteKind', 'one_of: rule, decision, contract, recurring, access')),
    ],
  },
  {
    name: 'add_note keeps the write guarantees on both doors',
    domain: 'crm',
    steps: [
      ...setUp('k-wg-note'),
      ...guaranteeSteps({
        tool: 'add_note',
        key: 'k-wg-note',
        version: 5,
        valid: { noteKind: 'contract', text: 'Fixed price, two milestones.' },
        accepted: { status: 'accepted', version: 6, noteId: 'nte_6' },
        invalid: { input: { noteKind: 'rule', text: '   ' }, field: 'text', rule: 'empty' },
        limit: { input: { noteKind: 'rule', text: long(281) }, field: 'text', rule: 'too_long: 280' },
      }),
    ],
  },
  {
    name: 'retire_note keeps the write guarantees on both doors',
    domain: 'crm',
    steps: [
      ...withNote('k-wg-retire'),
      intentStep('add_note', 'k-wg-retire-note-2', 6, { noteKind: 'recurring', text: 'Monthly report on the first Monday.' }, { status: 'accepted', noteId: 'nte_7' }),
      ...guaranteeSteps({
        tool: 'retire_note',
        key: 'k-wg-retire',
        version: 7,
        valid: { noteId: 'nte_6', replacement: 'Facturas en USD, a 30 días.' },
        accepted: { status: 'accepted', version: 9, noteId: 'nte_9' },
        invalid: { input: { noteId: 'nte_7', noteKind: 'decision' }, field: 'noteKind', rule: 'not_allowed' },
        limit: { input: { noteId: 'nte_7', replacement: long(281) }, field: 'replacement', rule: 'too_long: 280' },
      }),
    ],
  },
];

const logScenarios: Scenario[] = [
  {
    name: 'add a log entry, void it, and read it back',
    domain: 'crm',
    steps: [
      ...setUp('k-w-log'),
      intentStep('add_log_entry', 'k-w-log-1', 5, { text: 'Reunión con Ana: aprobó el diseño 🎉' }, { status: 'accepted', version: 6, events: [{ sequence: 6, type: 'log_entry_added' }] }),
      appendStep('k-w-log-2', 6, [{ type: 'event_voided', data: { reason: 'wrong engagement' }, voids: 6 }], { status: 'accepted', version: 7 }),
      {
        call: 'read_events',
        input: { subject: { kind: 'engagement', id: engagementId }, after: 5 },
        expect: { status: 'ok', events: [{ sequence: 6, type: 'log_entry_added', data: { text: 'Reunión con Ana: aprobó el diseño 🎉' }, voidedBy: 7 }, { sequence: 7 }] },
      },
    ],
  },
  {
    name: 'add_log_entry keeps the write guarantees on both doors',
    domain: 'crm',
    steps: [
      ...setUp('k-wg-log'),
      ...guaranteeSteps({
        tool: 'add_log_entry',
        key: 'k-wg-log',
        version: 5,
        valid: { text: 'Envié la propuesta por correo.' },
        accepted: { status: 'accepted', version: 6 },
        invalid: { input: { text: 'T', taskId: 'tsk_404' }, field: 'taskId', rule: 'task_not_found' },
        limit: { input: { text: long(601) }, field: 'text', rule: 'too_long: 600' },
      }),
    ],
  },
];

const inFolder = (results: Results, context: ScenarioContext) => ({ folder: context.folder });

const documentScenarios: Scenario[] = [
  {
    name: 'set the folder and register a document',
    domain: 'crm',
    folder: true,
    steps: [
      ...setUp('k-w-docs', inFolder),
      read('engagement', engagementId, (results: Results, context: ScenarioContext) => ({ status: 'ok', state: { folder: context.folder } })),
      intentStep('add_document', 'k-w-docs-1', 5, { path: 'proposal.md', title: 'Proposal' }, { status: 'accepted', version: 6, documentId: 'doc_6' }),
      read('engagement', engagementId, { status: 'ok', state: { documents: [{ documentId: 'doc_6', path: 'proposal.md', title: 'Proposal' }] } }),
      appendStep('k-w-docs-2', 6, [{ type: 'engagement_changed', data: { folder: 'relative/dir' } }], invalid('events[0].data.folder', 'not_absolute')),
      {
        call: 'append_events',
        input: (results: Results, context: ScenarioContext) => ({
          subject: { kind: 'engagement', id: engagementId },
          version: 6,
          idempotencyKey: 'k-w-docs-3',
          events: [{ type: 'engagement_changed', data: { folder: `${context.folder}/./drafts` } }],
        }),
        expect: invalid('events[0].data.folder', 'not_normalized'),
      },
      intentStep('add_document', 'k-w-docs-4', 6, (results: Results, context: ScenarioContext) => ({ path: `${context.folder}/proposal.md`, title: 'Doc' }), invalid('path', 'absolute_path')),
      intentStep('add_document', 'k-w-docs-5', 6, { path: '../x.md', title: 'Doc' }, invalid('path', 'parent_segment')),
      intentStep('add_document', 'k-w-docs-6', 6, { path: 'notes//x.md', title: 'Doc' }, invalid('path', 'not_normalized')),
    ],
  },
  {
    name: 'a document needs a folder',
    domain: 'crm',
    steps: [...setUp('k-w-nofolder'), intentStep('add_document', 'k-w-nofolder-1', 5, { path: 'proposal.md', title: 'Proposal' }, invalid('path', 'no_folder'))],
  },
  {
    name: 'add_document keeps the write guarantees on both doors',
    domain: 'crm',
    folder: true,
    steps: [
      ...setUp('k-wg-doc', inFolder),
      ...guaranteeSteps({
        tool: 'add_document',
        key: 'k-wg-doc',
        version: 5,
        valid: { path: 'notes/summary.md', title: 'Meeting summary' },
        accepted: { status: 'accepted', version: 6, documentId: 'doc_6' },
        invalid: { input: { path: 'notes/./summary.md', title: 'Odd' }, field: 'path', rule: 'not_normalized' },
        limit: { input: { path: 'proposal.md', title: long(121) }, field: 'title', rule: 'too_long: 120' },
      }),
    ],
  },
  {
    name: 'change_document keeps the write guarantees on both doors',
    domain: 'crm',
    folder: true,
    steps: [
      ...setUp('k-wg-chdoc', inFolder),
      intentStep('add_document', 'k-wg-chdoc-doc', 5, { path: 'proposal.md', title: 'Proposal' }, { status: 'accepted', version: 6, documentId: 'doc_6' }),
      ...guaranteeSteps({
        tool: 'change_document',
        key: 'k-wg-chdoc',
        version: 6,
        valid: { documentId: 'doc_6', title: 'Proposal, sent' },
        accepted: { status: 'accepted', version: 7 },
        invalid: { input: { documentId: 'doc_999', title: 'Odd' }, field: 'documentId', rule: 'document_not_found' },
        limit: { input: { documentId: 'doc_6', title: long(121) }, field: 'title', rule: 'too_long: 120' },
      }),
      read('engagement', engagementId, { status: 'ok', state: { documents: [{ documentId: 'doc_6', path: 'proposal.md', title: 'Proposal, sent' }] } }),
    ],
  },
];

const contactSubject = { kind: 'contact', id: 'con_2' };
const engagementSubject = { kind: 'engagement', id: engagementId };

function checkStep(key: string, checks: { subject: Record<string, string>; version: number; channelIds: string[] }[], expect: Step['expect'], options: { case?: Case; as?: string } = {}): Step {
  return { call: 'mark_channel_checked', input: { idempotencyKey: key, checks }, expect, ...options };
}

const withMainChannel = (key: string): Step[] => [
  ...setUp(key),
  appendStep(`${key}-main`, 5, [{ type: 'channel_added', data: { name: 'slack', value: 'northwind' } }], { status: 'accepted', version: 6 }),
];

const both = (contactVersion: number, engagementVersion: number) => [
  { subject: contactSubject, version: contactVersion, channelIds: ['chn_3'] },
  { subject: engagementSubject, version: engagementVersion, channelIds: ['chn_6'] },
];

const channelScenarios: Scenario[] = [
  {
    name: 'mark a contact channel and the main channel as checked in one call',
    domain: 'crm',
    steps: [
      ...withMainChannel('k-w-chk'),
      checkStep('k-w-chk-1', both(3, 6), {
        status: 'accepted',
        events: [{ sequence: 7, type: 'channel_checked', data: { channelId: 'chn_3' } }, { sequence: 8, data: { channelId: 'chn_6' } }],
        versions: [{ subject: contactSubject, version: 7 }, { subject: engagementSubject, version: 8 }],
      }),
      read('contact', 'con_2', { status: 'ok', state: { channels: [{ channelId: 'chn_3', accessHint: null }] } }),
      checkStep('k-w-chk-2', both(7, 6), { status: 'rejected', reason: 'stale', index: 1, subject: engagementSubject, version: 8 }),
      checkStep('k-w-chk-3', [{ subject: contactSubject, version: 7, channelIds: ['chn_6'] }], invalid('checks[0].channelIds[0]', 'channel_not_found')),
      checkStep('k-w-chk-4', [{ subject: contactSubject, version: 7, channelIds: ['chn_3'] }, { subject: contactSubject, version: 7, channelIds: ['chn_3'] }], invalid('checks[1].subject', 'named_twice')),
    ],
  },
  {
    name: 'set an access hint, and the same hint is no_change',
    domain: 'crm',
    steps: [
      ...setUp('k-w-hint'),
      write('contact', 'con_2', 3, 'k-w-hint-1', [{ type: 'access_hint_set', data: { channelId: 'chn_3', accessHint: 'Personal email' } }], { status: 'accepted', version: 6 }),
      read('contact', 'con_2', { status: 'ok', state: { channels: [{ channelId: 'chn_3', value: 'ana@example.com', accessHint: 'Personal email' }] } }),
      write('contact', 'con_2', 6, 'k-w-hint-2', [{ type: 'access_hint_set', data: { channelId: 'chn_3', accessHint: 'Personal email' } }], invalid('events[0].data.accessHint', 'no_change')),
      write('contact', 'con_2', 6, 'k-w-hint-3', [{ type: 'access_hint_set', data: { channelId: 'chn_999', accessHint: 'Old' } }], invalid('events[0].data.channelId', 'channel_not_found')),
    ],
  },
  {
    name: 'mark_channel_checked keeps the write guarantees on both doors',
    domain: 'crm',
    steps: [
      ...withMainChannel('k-wg-chk'),
      checkStep('k-wg-chk-1', both(3, 6), { status: 'accepted', versions: [{ version: 7 }, { version: 8 }] }, { case: 'accepted', as: 'k-wg-chk-first' }),
      { ...checkStep('k-wg-chk-1', both(3, 6), (results: Results) => results['k-wg-chk-first'] as Record<string, unknown>), case: 'retry' },
      checkStep('k-wg-chk-2', both(3, 6), { status: 'rejected', reason: 'stale', index: 0, version: 7 }, { case: 'stale' }),
      checkStep('k-wg-chk-3', [{ subject: contactSubject, version: 7, channelIds: ['chn_3', 'chn_3'] }], invalid('checks[0].channelIds[1]', 'named_twice'), { case: 'invalid' }),
    ],
  },
];

export const workScenarios: Scenario[] = [
  ...taskScenarios,
  ...waitingScenarios,
  ...taskGuarantees,
  ...noteScenarios,
  ...logScenarios,
  ...documentScenarios,
  ...channelScenarios,
];
