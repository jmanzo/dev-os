import { describe, expect } from 'vitest';
import { test } from '../../support/crm-store.ts';
import { callIntent } from '../../support/intents.ts';

const rejected = (field: string, rule: string) => ({ status: 'rejected', reason: 'invalid', field, rule });

describe('acquisition_report input (spec 009)', () => {
  test('bad input is rejected with its field and rule', ({ crmStore }) => {
    expect(callIntent(crmStore, 'acquisition_report', { from: '2026-10-01', to: '2026-09-30' })).toEqual(rejected('from', 'from_after_to'));
    expect(callIntent(crmStore, 'acquisition_report', { from: '2026-02-30' })).toEqual(rejected('from', 'wrong_kind'));
    expect(callIntent(crmStore, 'acquisition_report', { to: 'soon' })).toEqual(rejected('to', 'wrong_kind'));
    expect(callIntent(crmStore, 'acquisition_report', { source: 'upwork' })).toEqual(rejected('source', 'not_defined'));
    expect(callIntent(crmStore, 'acquisition_report', 'all')).toEqual(rejected('input', 'not_object'));
  });

  test('either bound alone, or none, is accepted', ({ crmStore }) => {
    expect(callIntent(crmStore, 'acquisition_report', { from: '2026-07-01' })).toEqual({ status: 'ok', period: { from: '2026-07-01', to: null }, rows: [] });
    expect(callIntent(crmStore, 'acquisition_report', { to: '2026-09-30' })).toEqual({ status: 'ok', period: { from: null, to: '2026-09-30' }, rows: [] });
    expect(callIntent(crmStore, 'acquisition_report', undefined)).toEqual({ status: 'ok', period: { from: null, to: null }, rows: [] });
  });
});
