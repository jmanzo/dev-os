import { describe, expect } from 'vitest';
import { crmDomain } from '../../../src/core/crm/index.ts';
import { createEventStore, shippedEventTypes } from '../../../src/core/events/index.ts';
import { crmScenarios } from '../../parity/crm-scenarios.ts';
import { workScenarios } from '../../parity/work-scenarios.ts';
import { loadFixtures } from '../../support/crm-fixtures.ts';
import { replayScenario } from '../../support/crm-replay.ts';
import { test } from '../../support/crm-store.ts';
import { checkRowAgreement } from '../../support/row-agreement.ts';

const tables = ['organization', 'contact', 'engagement', 'engagement_contact', 'channel', 'task', 'note', 'document'];

describe('rows agree with their creation event (R3)', () => {
  test('after loading the fixtures', ({ crmStore }) => {
    const ids = loadFixtures(crmStore.store);
    expect(ids.size).toBeGreaterThan(0);
    expect(checkRowAgreement(crmStore.db, tables)).toEqual([]);
  });

  test.for([...crmScenarios, ...workScenarios].map((scenario) => [scenario.name, scenario] as const))('after scenario: %s', ([, scenario], { crmStore }) => {
    replayScenario(crmStore.store, crmStore.db, scenario);
    expect(checkRowAgreement(crmStore.db, tables)).toEqual([]);
  });

  test('the rule bites: a creation event with no row is reported', ({ tempDatabase }) => {
    const { db } = tempDatabase;
    const store = createEventStore({ db, registry: shippedEventTypes, logRejection: () => undefined, domain: crmDomain });
    db.exec('DROP TRIGGER engagement_contact_no_delete');
    loadFixtures(store);
    db.exec('DELETE FROM engagement_contact');
    expect(checkRowAgreement(db, tables)).toEqual([expect.stringMatching(/^engagement_contact\.lnk_\d+: no row$/)]);
  });

  test('the rule bites: a row column that differs from its creation event is reported', ({ tempDatabase }) => {
    const { db } = tempDatabase;
    const store = createEventStore({ db, registry: shippedEventTypes, logRejection: () => undefined, domain: crmDomain });
    loadFixtures(store);
    db.exec('DROP TRIGGER engagement_no_update');
    const { id } = db.prepare<[], { id: string }>('SELECT id FROM engagement ORDER BY created_by LIMIT 1').get() ?? { id: '' };
    db.prepare("UPDATE engagement SET name = 'mapped wrong' WHERE id = ?").run(id);
    expect(checkRowAgreement(db, tables)).toEqual([`engagement.${id}.name`]);
  });

  test('the rule bites: a task row whose title differs from its event is reported', ({ tempDatabase }) => {
    const { db } = tempDatabase;
    const store = createEventStore({ db, registry: shippedEventTypes, logRejection: () => undefined, domain: crmDomain });
    loadFixtures(store);
    db.exec('DROP TRIGGER task_no_update');
    const { id } = db.prepare<[], { id: string }>('SELECT id FROM task ORDER BY created_by LIMIT 1').get() ?? { id: '' };
    db.prepare("UPDATE task SET title = 'mapped wrong' WHERE id = ?").run(id);
    expect(checkRowAgreement(db, tables)).toEqual([`task.${id}.title`]);
  });
});
