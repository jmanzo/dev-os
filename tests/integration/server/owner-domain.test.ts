import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { callOperation } from '../../support/http-calls.ts';
import { killOwnerProcesses, startOwnerProcess } from '../../support/owner-process.ts';

let dataDir: string;

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'devos-test-'));
});

afterEach(() => {
  killOwnerProcesses();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('the real entry point installs the CRM domain (R1)', () => {
  test('a stage change to a missing engagement is not_found, and a creation gets org_1', async () => {
    const owner = await startOwnerProcess({ dataDir });
    const missing = await callOperation(owner.port, 'append_events', {
      subject: { kind: 'engagement', id: 'eng_999' },
      version: 0,
      idempotencyKey: 'k-owner-domain-1',
      events: [{ type: 'stage_changed', data: { stage: 'contacted' } }],
    });
    expect(missing.result).toEqual({ status: 'rejected', reason: 'invalid', field: 'subject.id', rule: 'not_found' });
    const created = await callOperation(owner.port, 'append_events', {
      subject: { kind: 'organization' },
      version: 0,
      idempotencyKey: 'k-owner-domain-2',
      events: [{ type: 'organization_created', data: { name: 'Northwind Example Co' } }],
    });
    expect(created.result).toMatchObject({ status: 'accepted', events: [{ subject: { kind: 'organization', id: 'org_1' } }] });
  });
});
