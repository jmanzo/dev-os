import { describe, expect, test } from 'vitest';
import { operations } from '../../../src/server/operations.ts';
import type { Scenario } from '../../parity/scenario.ts';
import { crmScenarios } from '../../parity/crm-scenarios.ts';
import { moneyScenarios } from '../../parity/money-scenarios.ts';
import { workScenarios } from '../../parity/work-scenarios.ts';

const baseOperations = ['append_events', 'read_events', 'read_subject', 'standup', 'engagement_brief', 'acquisition_report', 'search'];
const withoutText = ['mark_channel_checked', 'add_payment'];

function missingCases(names: readonly string[], scenarios: readonly Scenario[]): string[] {
  const seen = new Set(scenarios.flatMap((scenario) => scenario.steps.flatMap((step) => (step.case === undefined ? [] : [`${step.call}: ${step.case}`]))));
  return names.flatMap((name) => {
    const cases = ['accepted', 'retry', 'stale', 'invalid', ...(withoutText.includes(name) ? [] : ['limit'])];
    return cases.map((entry) => `${name}: ${entry}`).filter((entry) => !seen.has(entry));
  });
}

describe('each intent tool keeps the guarantees on both doors (SC-001, US3-6)', () => {
  test('the rule bites: a missing stale step is reported', () => {
    const seeded: Scenario[] = [
      {
        name: 'seeded',
        steps: ['accepted', 'retry', 'invalid', 'limit'].map((entry) => ({ call: 'add_task', input: {}, expect: {}, case: entry as 'accepted' })),
      },
    ];
    expect(missingCases(['add_task'], seeded)).toEqual(['add_task: stale']);
  });

  test('every intent operation has accepted, retry, stale, invalid and, when it takes text, limit steps', () => {
    const intents = operations.map((operation) => operation.name).filter((name) => !baseOperations.includes(name));
    expect(intents.length).toBeGreaterThan(0);
    expect(missingCases(intents, [...workScenarios, ...moneyScenarios, ...crmScenarios])).toEqual([]);
  });
});
