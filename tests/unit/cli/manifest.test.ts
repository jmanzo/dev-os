import { mkdtempSync, readFileSync, realpathSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { buildWrites, parseManifest } from '../../../src/cli/manifest.ts';
import type { Manifest } from '../../../src/cli/manifest.ts';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const manifests = join(root, 'fixtures', 'import_manifest', 'manifests');
const valid = ['harbor-goods', 'harbor-goods-ads', 'maple-prospect', 'quiet-studio', 'invalid-middle', 'harbor-goods-ads.changed', 'harbor-goods-ads.bad-shared'];

function raw(name: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(manifests, `${name}.json`), 'utf8')) as Record<string, unknown>;
}

function problemsOf(value: unknown): string[] {
  const parsed = parseManifest(JSON.stringify(value));
  if (parsed.ok) throw new Error('expected problems');
  return parsed.problems.map((problem) => `${problem.path}: ${problem.rule}`);
}

function parsed(name: string): Manifest {
  const result = parseManifest(readFileSync(join(manifests, `${name}.json`), 'utf8'));
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.manifest;
}

const ids = { organizations: { 'harbor-goods': 'org_1', 'sample-studio': 'org_2' }, contacts: { 'rita-sample': 'con_3', 'bea-sample': 'con_4' } };

describe('parseManifest', () => {
  test.each(valid)('accepts the fixture %s', (name) => {
    expect(parseManifest(readFileSync(join(manifests, `${name}.json`), 'utf8')).ok).toBe(true);
  });

  test('rejects text that is not JSON', () => {
    const result = parseManifest('{');
    expect(result.ok).toBe(false);
  });

  test('rejects a missing required field', () => {
    const manifest = raw('harbor-goods');
    delete manifest.fichaUpdated;
    expect(problemsOf(manifest)).toEqual(['fichaUpdated: missing']);
  });

  test('rejects an unknown field, at the top and inside an item', () => {
    const manifest = raw('harbor-goods') as { notes: Record<string, unknown>[] } & Record<string, unknown>;
    manifest.extra = 1;
    (manifest.notes[0] as Record<string, unknown>).color = 'red';
    expect(problemsOf(manifest)).toEqual(['extra: not_defined', 'notes[contract-1].color: not_defined']);
  });

  test('rejects a manifest version other than 1', () => {
    expect(problemsOf({ ...raw('harbor-goods'), manifest: 2 })).toEqual(['manifest: one_of: 1']);
  });

  test('rejects a duplicate local ID', () => {
    const manifest = raw('harbor-goods') as { tasks: { id: string }[] };
    (manifest.tasks[1] as { id: string }).id = 'task-1';
    expect(problemsOf(manifest)).toEqual(['tasks[task-1].id: duplicate_id']);
  });

  test('rejects a client or a contact organization that names no organization', () => {
    const manifest = raw('harbor-goods') as { contacts: { organization: string }[] } & Record<string, unknown>;
    manifest.client = 'nobody';
    (manifest.contacts[0] as { organization: string }).organization = 'nowhere';
    expect(problemsOf(manifest)).toEqual(['client: not_found', 'contacts[rita-sample].organization: not_found']);
  });

  test('rejects a newValues that is not lists of text', () => {
    expect(problemsOf({ ...raw('harbor-goods'), newValues: { channelNames: 'Gmail', colors: [] } })).toEqual(['newValues.colors: not_defined', 'newValues.channelNames: wrong_kind']);
    expect(problemsOf({ ...raw('harbor-goods'), newValues: { sources: ['upwork', 3] } })).toEqual(['newValues.sources[1]: wrong_kind']);
  });

  test('rejects any waitingOn on a task', () => {
    const manifest = raw('harbor-goods') as { tasks: Record<string, unknown>[] };
    (manifest.tasks[0] as Record<string, unknown>).waitingOn = 'rita-sample';
    expect(problemsOf(manifest)).toEqual(['tasks[task-1].waitingOn: not_allowed']);
  });
});

describe('buildWrites', () => {
  const projects = join(root, 'fixtures', 'import_manifest', 'projects');

  test('builds the organization writes, the contact writes and one engagement write, each creating at version 0', () => {
    const writes = buildWrites(parsed('harbor-goods-ads'), projects, ids);
    expect(writes.organizations.map((entry) => entry.write.idempotencyKey)).toEqual(['import:org:harbor-goods', 'import:org:sample-studio']);
    expect(writes.contacts.map((entry) => entry.write.idempotencyKey)).toEqual(['import:contact:rita-sample', 'import:contact:bea-sample']);
    expect(writes.engagement.idempotencyKey).toBe('import:harbor-goods-ads');
    for (const write of [...writes.organizations.map((entry) => entry.write), ...writes.contacts.map((entry) => entry.write), writes.engagement]) {
      expect(write.version).toBe(0);
      expect(write.subject.id).toBeUndefined();
    }
    expect(writes.organizations[0]?.write.events).toEqual([{ type: 'organization_created', data: { name: 'Harbor Goods Example Co' } }]);
    expect(writes.contacts[0]?.write.events).toEqual([
      { type: 'contact_created', data: { organizationId: 'org_1', name: 'Rita Example' } },
      { type: 'channel_added', data: { name: 'Gmail', value: 'rita@example.com' } },
    ]);
    expect(writes.contacts[1]?.write.events).toEqual([{ type: 'contact_created', data: { organizationId: 'org_2', name: 'Bea Example' } }]);
  });

  test('the engagement events come in the fixed order, with the origin log entry last', () => {
    const writes = buildWrites(parsed('harbor-goods'), projects, ids);
    const { events } = writes.engagement;
    expect(events.map((event) => event.type)).toEqual([
      'engagement_created',
      'contact_linked',
      'channel_added',
      'note_added',
      'note_added',
      'note_added',
      'note_added',
      'task_added',
      'task_added',
      'task_added',
      'document_added',
      'log_entry_added',
    ]);
    expect(events[0]?.data).toEqual({
      organizationId: 'org_1',
      name: 'Harbor Goods Example Co, tienda',
      engagementType: 'ongoing',
      stage: 'active',
      serviceLine: 'shopify',
      source: 'referral',
      folder: join(projects, 'harbor-goods'),
    });
    expect(events[1]?.data).toEqual({ contactId: 'con_3', engagementRole: 'client' });
    expect(events[2]?.data).toEqual({ name: 'Slack', value: 'harbor workspace', accessHint: 'app' });
    expect(events[6]?.data).toEqual({ noteKind: 'recurring', text: 'Informe semanal cada viernes' });
    expect(events[7]?.data).toEqual({ title: 'Entregar el tema nuevo', dueDate: '2026-12-07', deadline: true, estimate: 30 });
    expect(events[8]?.data).toEqual({ title: 'Revisar la velocidad de la tienda' });
    expect(events[10]?.data).toEqual({ path: 'bitacora.md', title: 'Bitácora hasta el corte' });
    expect(events.at(-1)).toEqual({ type: 'log_entry_added', data: { text: 'Importado de bitacora.md; ficha actualizada el 2026-12-04' } });
    for (const event of events) expect(event.data).not.toHaveProperty('waitingOn');
  });

  test('the folder is absolute even from a relative projects folder', () => {
    const writes = buildWrites(parsed('harbor-goods'), 'fixtures/import_manifest/projects', ids);
    expect(writes.engagement.events[0]?.data.folder).toBe(join(projects, 'harbor-goods'));
  });

  test('a projects folder written another way, or through a link, gives the same folder', () => {
    const link = join(mkdtempSync(join(tmpdir(), 'devos-unit-')), 'projects');
    symlinkSync(projects, link);
    const folderOf = (dir: string) => buildWrites(parsed('harbor-goods'), dir, ids).engagement.events[0]?.data.folder;
    const expected = realpathSync(join(projects, 'harbor-goods'));
    expect(folderOf(`${projects}/`)).toBe(expected);
    expect(folderOf(join(projects, '..', 'projects'))).toBe(expected);
    expect(folderOf(link)).toBe(expected);
  });

  test('only a value listed in newValues carries its confirmation flag (FR-005)', () => {
    const manifest = { ...parsed('harbor-goods'), newValues: { channelNames: ['slack'], sources: ['Referral'] } };
    const writes = buildWrites(manifest, projects, ids);
    const [created, , slack] = writes.engagement.events;
    expect(created?.data).toMatchObject({ confirmNewSource: true });
    expect(created?.data).not.toHaveProperty('confirmNewServiceLine');
    expect(slack?.data).toMatchObject({ name: 'Slack', confirmNew: true });
    expect(writes.contacts[0]?.write.events[1]?.data).not.toHaveProperty('confirmNew');
  });

  test('two calls on the same manifest give byte-identical writes', () => {
    const manifest = parsed('harbor-goods-ads');
    expect(JSON.stringify(buildWrites(manifest, projects, ids))).toBe(JSON.stringify(buildWrites(manifest, projects, ids)));
  });

  test('a slug with no ID yet is an error', () => {
    expect(() => buildWrites(parsed('harbor-goods'), projects, { organizations: {}, contacts: {} })).toThrow(/harbor-goods/);
  });
});
