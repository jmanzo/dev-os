import { invalid, read, write } from './crm-scenarios.ts';
import type { Scenario } from './scenario.ts';
import { appendStep, guaranteeSteps, intentStep, setUp } from './work-scenarios.ts';

const now = '2026-12-03T14:00:00.000Z';
const upwork = { kind: 'source', id: 'upwork' };
const long = (count: number) => 'a'.repeat(count);

function spendInput(version: number, key: string, extra: Record<string, unknown> = {}) {
  return { source: 'upwork', version, idempotencyKey: key, date: '2026-12-01', amount: '14.99', description: '80 connects', ...extra };
}

export const moneyScenarios: Scenario[] = [
  {
    name: 'add_spend keeps the write guarantees on both doors',
    domain: 'crm',
    now,
    steps: [
      ...setUp('k-mg-spend', { source: 'upwork' }),
      { call: 'add_spend', input: spendInput(0, 'k-mg-spend-1'), expect: { status: 'accepted', version: 6, subject: upwork, events: [{ data: { amountCents: 1499 } }] }, case: 'accepted', as: 'first' },
      { call: 'add_spend', input: spendInput(0, 'k-mg-spend-1'), expect: (results) => results.first as Record<string, unknown>, case: 'retry' },
      { call: 'add_spend', input: spendInput(0, 'k-mg-spend-2'), expect: { status: 'rejected', reason: 'stale', version: 6 }, case: 'stale' },
      { call: 'add_spend', input: spendInput(6, 'k-mg-spend-3', { date: '2026-12-04' }), expect: invalid('date', 'in_future'), case: 'invalid' },
      { call: 'add_spend', input: spendInput(6, 'k-mg-spend-4', { description: long(121) }), expect: invalid('description', 'too_long: 120'), case: 'limit' },
      { call: 'add_spend', input: spendInput(0, 'k-mg-spend-5', { source: 'upwrok' }), expect: invalid('source', 'near_match', { nearMatches: ['upwork'] }) },
      { call: 'read_events', input: { subject: upwork }, expect: { status: 'ok', version: 6, events: [{ type: 'spend_added' }] } },
    ],
  },
  {
    name: 'add_payment keeps the write guarantees on both doors',
    domain: 'crm',
    now,
    steps: [
      ...setUp('k-mg-pay'),
      ...guaranteeSteps({
        tool: 'add_payment',
        key: 'k-mg-pay',
        version: 5,
        valid: { date: '2026-12-01', net: '460.00', gross: '520.00' },
        accepted: { status: 'accepted', version: 6, events: [{ type: 'payment_added', data: { date: '2026-12-01', netCents: 46000, grossCents: 52000 } }] },
        invalid: { input: { date: '2026-12-01', net: '520.00', gross: '460.00' }, field: 'gross', rule: 'gross_below_net' },
      }),
    ],
  },
  {
    name: 'spends and payments through append_events: other_source and voids',
    domain: 'crm',
    now,
    steps: [
      ...setUp('k-m-append'),
      write('source', 'upwork', 0, 'k-m-append-1', [{ type: 'spend_added', data: { date: '2026-12-01', amountCents: 500, source: 'ads', description: 'Ads' } }], invalid('events[0].data.source', 'other_source')),
      intentStep('add_payment', 'k-m-append-2', 5, { date: '2026-12-01', net: '10.00' }, { status: 'accepted', version: 6 }),
      appendStep('k-m-append-3', 6, [{ type: 'event_voided', data: { reason: 'wrong engagement' }, voids: 6 }], { status: 'accepted', version: 7 }),
      read('engagement', 'eng_4', { status: 'ok', version: 7 }),
    ],
  },
];

moneyScenarios.push({
  name: 'acquisition_report on both doors',
  domain: 'crm',
  now,
  steps: [
    ...setUp('k-m-report', { source: 'upwork', stage: 'active' }),
    { call: 'add_spend', input: spendInput(0, 'k-m-report-1'), expect: { status: 'accepted', version: 6 } },
    intentStep('add_payment', 'k-m-report-2', 5, { date: '2026-12-01', net: '460.00' }, { status: 'accepted', version: 7 }),
    {
      call: 'acquisition_report',
      input: {},
      expect: { status: 'ok', rows: [{ source: 'upwork', subject: upwork, version: 6, spend: '14.99', prospects: 1, acquisitions: 1, acquisitionCost: '14.99', netReceived: '460.00', roi: '29.7x' }] },
    },
    { call: 'acquisition_report', input: { from: '2026-10-01', to: '2026-09-30' }, expect: invalid('from', 'from_after_to') },
  ],
});

moneyScenarios.push({
  name: 'contract_date_set through append_events',
  domain: 'crm',
  now: '2026-11-24T14:00:00.000Z',
  steps: [
    ...setUp('k-m-contract', { stage: 'active' }),
    { ...appendStep('k-m-contract-1', 5, [{ type: 'contract_date_set', data: { date: '2026-11-25' } }], invalid('events[0].data.date', 'after_became_active')), at: now },
    appendStep('k-m-contract-2', 5, [{ type: 'contract_date_set', data: { date: '2026-12-04' } }], invalid('events[0].data.date', 'in_future')),
    appendStep('k-m-contract-3', 5, [{ type: 'contract_date_set', data: { date: '2026-08-12' } }], { status: 'accepted', version: 6 }),
    appendStep('k-m-contract-4', 6, [{ type: 'contract_date_set', data: { date: '2026-08-12' } }], invalid('events[0].data.date', 'no_change')),
    { call: 'acquisition_report', input: { from: '2026-08-12', to: '2026-08-12' }, expect: { status: 'ok', rows: [{ source: null, acquisitions: 1 }] } },
  ],
});
