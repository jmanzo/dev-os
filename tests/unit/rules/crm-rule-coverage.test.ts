import { describe, expect, test } from 'vitest';
import { crmRules } from '../../../src/core/crm/rules.ts';
import { crmScenarios } from '../../parity/crm-scenarios.ts';
import { moneyScenarios } from '../../parity/money-scenarios.ts';
import { workScenarios } from '../../parity/work-scenarios.ts';
import type { Scenario } from '../../parity/scenario.ts';

function expectedRules(scenarios: readonly Scenario[]): Set<string> {
  const rules = new Set<string>();
  for (const step of scenarios.flatMap((scenario) => scenario.steps)) {
    if (typeof step.expect === 'function') continue;
    const rule = step.expect.rule;
    if (typeof rule === 'string') rules.add(rule.split(':')[0] ?? rule);
  }
  return rules;
}

function unexercisedRules(rules: readonly string[], scenarios: readonly Scenario[]): string[] {
  const exercised = expectedRules(scenarios);
  return rules.filter((rule) => !exercised.has(rule));
}

describe('every CRM rule is exercised by a parity scenario (R16, SC-003)', () => {
  test('the rule bites: a rule no scenario expects is reported', () => {
    expect(unexercisedRules([...crmRules, 'never_used'], [...crmScenarios, ...workScenarios, ...moneyScenarios])).toEqual(['never_used']);
  });

  test('every rule in crmRules is the expected rule of some step', () => {
    expect(unexercisedRules(crmRules, [...crmScenarios, ...workScenarios, ...moneyScenarios])).toEqual([]);
  });
});
