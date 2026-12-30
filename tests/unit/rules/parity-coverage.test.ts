import { describe, expect, test } from 'vitest';
import { operations } from '../../../src/server/operations.ts';
import { crmScenarios } from '../../parity/crm-scenarios.ts';
import { workScenarios } from '../../parity/work-scenarios.ts';
import { scenarios } from '../../parity/scenarios.ts';
import type { Scenario } from '../../parity/scenario.ts';
import { findUncoveredOperations } from '../../support/operation-rules.ts';

const seeded: Scenario[] = [
  { name: 'calls only the first', steps: [{ call: 'fake_thing', input: {}, expect: { status: 'ok' } }] },
];

describe('parity coverage (FR-023)', () => {
  test('an operation no scenario step calls is reported by name', () => {
    expect(findUncoveredOperations([{ name: 'fake_thing' }, { name: 'other_thing' }], seeded)).toEqual(['other_thing']);
  });

  test('an operation called by a step is not reported', () => {
    expect(findUncoveredOperations([{ name: 'fake_thing' }], seeded)).toEqual([]);
  });

  test('the real operations and the real scenarios report nothing', () => {
    expect(findUncoveredOperations(operations, [...scenarios, ...crmScenarios, ...workScenarios])).toEqual([]);
  });
});
