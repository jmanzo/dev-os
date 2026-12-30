import { describe, expect } from 'vitest';
import type { Accepted } from '../../../src/core/events/index.ts';
import { appendNow, createOrganization, idOf, test } from '../../support/crm-store.ts';

type Step = (earlier: Accepted[]) => unknown;

function organizationStep(name: string): Step {
  return () => ({ subject: { kind: 'organization' }, version: 0, events: [{ type: 'organization_created', data: { name } }] });
}

function contactStep(name: string): Step {
  return (earlier) => ({
    subject: { kind: 'contact' },
    version: 0,
    events: [{ type: 'contact_created', data: { organizationId: earlier[0]?.events[0]?.subject.id, name } }],
  });
}

function renameStep(name: string, version?: number): Step {
  return (earlier) => ({
    subject: { kind: 'organization', id: earlier[0]?.events[0]?.subject.id },
    version: version ?? earlier[0]?.version,
    events: [{ type: 'organization_changed', data: { name } }],
  });
}

const steps = (): Step[] => [organizationStep('Acme Studio'), contactStep('Ana Prueba'), renameStep('Acme Studio SAS')];

describe('appendSteps runs one-subject writes in one transaction (ADR 0020)', () => {
  test('later steps use the IDs and versions of earlier ones', ({ crmStore }) => {
    const result = crmStore.store.appendSteps('k-steps', steps());
    if (result.status !== 'accepted') throw new Error(JSON.stringify(result));
    expect(result.steps).toHaveLength(3);
    const organizationId = result.steps[0]?.events[0]?.subject.id;
    expect(organizationId).toMatch(/^org_/);
    expect(result.steps[1]?.events[0]?.data.organizationId).toBe(organizationId);
    expect(result.steps[2]?.events[0]?.subject.id).toBe(organizationId);
    expect(result.steps[2]?.version).toBe(result.steps[2]?.events[0]?.sequence);
  });

  test('the same call again returns the same events and stores nothing', ({ crmStore }) => {
    const first = crmStore.store.appendSteps('k-steps', steps());
    const before = crmStore.snapshot();
    const again = crmStore.store.appendSteps('k-steps', steps());
    expect(again).toEqual(first);
    expect(crmStore.snapshot()).toEqual(before);
  });

  test('the same key with a different step is key_conflict', ({ crmStore }) => {
    crmStore.store.appendSteps('k-steps', steps());
    const other = [organizationStep('Acme Studio'), contactStep('Otra Persona'), renameStep('Acme Studio SAS')];
    expect(crmStore.store.appendSteps('k-steps', other)).toMatchObject({ status: 'rejected', reason: 'key_conflict' });
  });

  test('a rejected step stores nothing at all and names the step', ({ crmStore }) => {
    const before = crmStore.snapshot();
    const result = crmStore.store.appendSteps('k-steps', [organizationStep('Acme Studio'), contactStep('Ana Prueba'), renameStep('  ')]);
    expect(result).toMatchObject({ status: 'rejected', reason: 'invalid', field: 'events[0].data.name', rule: 'empty', step: 2 });
    expect(crmStore.snapshot()).toEqual(before);
  });

  test('a step citing an old version is stale with its step and subject', ({ crmStore }) => {
    const before = crmStore.snapshot();
    const result = crmStore.store.appendSteps('k-steps', [organizationStep('Acme Studio'), renameStep('Acme Studio SAS', 0)]);
    expect(result).toMatchObject({ status: 'rejected', reason: 'stale', step: 1, subject: { kind: 'organization' } });
    expect(crmStore.snapshot()).toEqual(before);
  });

  test('each step stores its events under the key <key>/<n>', ({ crmStore }) => {
    crmStore.store.appendSteps('k-steps', steps());
    const keys = crmStore.db.prepare('SELECT idempotency_key AS key FROM event ORDER BY sequence').all() as { key: string }[];
    expect(keys.map((entry) => entry.key)).toEqual(['k-steps/0', 'k-steps/1', 'k-steps/2']);
  });

  test('a key longer than 120 characters is rejected', ({ crmStore }) => {
    const result = crmStore.store.appendSteps('k'.repeat(121), steps());
    expect(result).toMatchObject({ status: 'rejected', reason: 'invalid', field: 'idempotencyKey', rule: 'wrong_kind' });
    expect(crmStore.snapshot().event).toEqual([]);
  });
});

const blocked = { status: 'rejected', reason: 'invalid', field: 'organization.id', rule: 'do_not_contact' } as const;

describe('appendSteps can check the store before the first step', () => {
  test('the check runs once, before the first step and in the same transaction', ({ crmStore }) => {
    const seen: { events: number; inTransaction: boolean }[] = [];
    const check = () => {
      const { count } = crmStore.db.prepare('SELECT COUNT(*) AS count FROM event').get() as { count: number };
      seen.push({ events: count, inTransaction: crmStore.db.inTransaction });
      return undefined;
    };
    expect(crmStore.store.appendSteps('k-steps', steps(), { check })).toMatchObject({ status: 'accepted' });
    expect(seen).toEqual([{ events: 0, inTransaction: true }]);
  });

  test('its rejection comes back as it is, stores nothing and is logged once', ({ crmStore }) => {
    const before = crmStore.snapshot();
    expect(crmStore.store.appendSteps('k-steps', steps(), { check: () => blocked })).toEqual(blocked);
    expect(crmStore.snapshot()).toEqual(before);
    expect(crmStore.logLines().map((line) => [line.detail, line.idempotencyKey])).toEqual([['organization.id: do_not_contact', 'k-steps']]);
  });

  test('a cited subject with an old version is stale, with its version and the events since', ({ crmStore }) => {
    const created = createOrganization(crmStore.store, 'Acme Studio', 'k-org');
    const subject = { kind: 'organization' as const, id: idOf(created) };
    if (created.status !== 'accepted') throw new Error('not created');
    const renamed = appendNow(crmStore.store, subject, 'k-rename', [{ type: 'organization_changed', data: { name: 'Acme SAS' } }]);
    if (renamed.status !== 'accepted') throw new Error('not renamed');
    const before = crmStore.snapshot();
    const result = crmStore.store.appendSteps('k-steps', [organizationStep('Otra')], { cited: { subject, version: created.version } });
    expect(result).toEqual({ status: 'rejected', reason: 'stale', subject, version: renamed.version, events: renamed.events, more: false });
    expect(crmStore.snapshot()).toEqual(before);
    expect(crmStore.logLines().map((line) => [line.reason, line.subject])).toEqual([['stale', subject]]);
  });

  test('the check is reported before an old version', ({ crmStore }) => {
    const subject = { kind: 'organization' as const, id: idOf(createOrganization(crmStore.store, 'Acme Studio', 'k-org')) };
    expect(crmStore.store.appendSteps('k-steps', [organizationStep('Otra')], { check: () => blocked, cited: { subject, version: 0 } })).toEqual(blocked);
  });

  test('both are skipped once the key is stored: a retry returns the first result, other content is key_conflict', ({ crmStore }) => {
    const subject = { kind: 'organization' as const, id: idOf(createOrganization(crmStore.store, 'Acme Studio', 'k-org')) };
    const version = crmStore.store.read(subject).version;
    const first = crmStore.store.appendSteps('k-steps', [organizationStep('Otra')], { check: () => undefined, cited: { subject, version } });
    expect(first).toMatchObject({ status: 'accepted' });
    appendNow(crmStore.store, subject, 'k-rename', [{ type: 'organization_changed', data: { name: 'Acme SAS' } }]);
    const before = crmStore.snapshot();
    const late = { check: () => blocked, cited: { subject, version } };
    expect(crmStore.store.appendSteps('k-steps', [organizationStep('Otra')], late)).toEqual(first);
    expect(crmStore.store.appendSteps('k-steps', [organizationStep('Distinta')], late)).toEqual({ status: 'rejected', reason: 'key_conflict', step: 0 });
    expect(crmStore.snapshot()).toEqual(before);
  });
});
