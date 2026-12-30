import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { createCrmDomain } from '../../../src/core/crm/index.ts';
import { shippedEventTypes } from '../../../src/core/events/index.ts';
import { withOwner } from '../../support/doors.ts';
import type { DoorClient } from '../../support/doors.ts';
import { runCli } from '../../support/run-cli.ts';

const folders: string[] = [];

afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function folder(): string {
  const dir = mkdtempSync(join(tmpdir(), 'devos-test-'));
  folders.push(dir);
  return dir;
}

async function accepted(call: DoorClient['call'], name: string, input: unknown): Promise<Record<string, unknown>> {
  const result = (await call(name, input)) as unknown as Record<string, unknown>;
  if (result.status !== 'accepted') throw new Error(`${name}: ${JSON.stringify(result)}`);
  return result;
}

type Created = { id: string; version: number };

async function created(call: DoorClient['call'], input: unknown): Promise<Created> {
  const result = await accepted(call, 'append_events', input);
  const events = result.events as { subject: { id: string } }[];
  return { id: events[0]?.subject.id ?? '', version: Number(result.version) };
}

async function engagement(call: DoorClient['call'], key: string, folderPath: string): Promise<Created> {
  const org = await created(call, { subject: { kind: 'organization' }, version: 0, idempotencyKey: `${key}-org`, events: [{ type: 'organization_created', data: { name: `Example ${key}` } }] });
  return created(call, {
    subject: { kind: 'engagement' },
    version: 0,
    idempotencyKey: `${key}-eng`,
    events: [{ type: 'engagement_created', data: { organizationId: org.id, name: `Engagement ${key}`, engagementType: 'scoped', folder: folderPath } }],
  });
}

describe('devos check-paths (FR-018a)', () => {
  test('lists every missing folder and document, then nothing once they exist', async () => {
    const present = folder();
    writeFileSync(join(present, 'proposal.md'), '# Proposal\n');
    const missingFolder = join(folder(), 'not-yet');
    await withOwner(
      async (doors) => {
        const call = doors.http.call.bind(doors.http);
        const firstEngagement = await engagement(call, 'k-cp-1', present);
        const secondEngagement = await engagement(call, 'k-cp-2', missingFolder);
        const first = firstEngagement.id;
        const second = secondEngagement.id;
        const doc = await accepted(call, 'add_document', { engagementId: first, version: firstEngagement.version, idempotencyKey: 'k-cp-doc-1', path: 'proposal.md', title: 'Proposal' });
        const missingDoc = await accepted(call, 'add_document', { engagementId: first, version: Number(doc.version), idempotencyKey: 'k-cp-doc-2', path: 'notes/plan.md', title: 'Plan' });

        const env = { DEVOS_SERVER_URL: `http://127.0.0.1:${String(doors.owner.port)}` };
        const run = await runCli(['check-paths'], env);
        expect(run.code).toBe(1);
        const lines = run.stdout.trim().split('\n');
        expect(lines).toContain(`${first} ${String(missingDoc.documentId)} ${join(present, 'notes/plan.md')}: does not exist`);
        expect(lines).toContain(`${second} folder ${missingFolder}: does not exist`);
        expect(lines.filter((line) => line.endsWith(': does not exist'))).toHaveLength(2);

        mkdirSync(join(present, 'notes'));
        writeFileSync(join(present, 'notes', 'plan.md'), '# Plan\n');
        mkdirSync(missingFolder);
        const again = await runCli(['check-paths'], env);
        expect(again.stdout.trim()).toBe('nothing is missing');
        expect(again.code).toBe(0);
      },
      { domain: createCrmDomain('America/Bogota'), registry: shippedEventTypes },
    );
  });

  test('an unreachable server exits 4', async () => {
    const run = await runCli(['check-paths'], { DEVOS_SERVER_URL: 'http://127.0.0.1:1' });
    expect(run.code).toBe(4);
  });
});
