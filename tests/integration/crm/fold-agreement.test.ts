import { describe, expect } from 'vitest';
import { foldSubject } from '../../../src/core/crm/state.ts';
import { crmScenarios } from '../../parity/crm-scenarios.ts';
import { workScenarios } from '../../parity/work-scenarios.ts';
import { loadFixtures } from '../../support/crm-fixtures.ts';
import { replayScenario } from '../../support/crm-replay.ts';
import { appendNow, createEngagement, createOrganization, idOf, test } from '../../support/crm-store.ts';
import { checkFoldAgreement } from '../../support/fold-agreement.ts';
import type { Fold } from '../../support/fold-agreement.ts';

describe('the read is the fold of the events (SC-002, US3-2)', () => {
  test('after loading the fixtures', ({ crmStore }) => {
    loadFixtures(crmStore.store);
    expect(checkFoldAgreement(crmStore.db)).toEqual([]);
  });

  test.for([...crmScenarios, ...workScenarios].map((scenario) => [scenario.name, scenario] as const))('after scenario: %s', ([, scenario], { crmStore }) => {
    replayScenario(crmStore.store, crmStore.db, scenario);
    expect(checkFoldAgreement(crmStore.db)).toEqual([]);
  });

  test('the rule bites: a fold that ignores event_voided reports the subject', ({ crmStore }) => {
    const org = idOf(createOrganization(crmStore.store, 'Northwind Example Co', 'k-fa-1'));
    const id = idOf(createEngagement(crmStore.store, { organizationId: org, name: 'Store rebuild' }, 'k-fa-2'));
    const subject = { kind: 'engagement', id } as const;
    appendNow(crmStore.store, subject, 'k-fa-3', [{ type: 'stage_changed', data: { stage: 'contacted' } }]);
    const proposal = appendNow(crmStore.store, subject, 'k-fa-4', [{ type: 'stage_changed', data: { stage: 'proposal' } }]);
    if (proposal.status !== 'accepted') throw new Error('expected accepted');
    appendNow(crmStore.store, subject, 'k-fa-5', [{ type: 'event_voided', data: { reason: 'mistake' }, voids: proposal.version }]);
    const ignoresVoids: Fold = (kind, row, events) => foldSubject(kind, row, events.map((event) => ({ ...event, voidedBy: null })));
    expect(checkFoldAgreement(crmStore.db, ignoresVoids)).toEqual([`organization:${org}`, `engagement:${id}`]);
    expect(checkFoldAgreement(crmStore.db)).toEqual([]);
  });
});
