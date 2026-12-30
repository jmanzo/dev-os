import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { copyImportFixtures, removeTempFolders, withImportOwner } from '../../support/import-setup.ts';
import { runCli } from '../../support/run-cli.ts';

afterEach(removeTempFolders);

describe('an invalid row leaves its whole manifest unwritten (non-negotiable)', () => {
  test('a manifest with an invalid note in the middle stores no event, loaded or checked', async () => {
    const tree = copyImportFixtures();
    await withImportOwner(async (owner) => {
      const before = owner.eventCount();
      const manifest = join(tree.manifests, 'invalid-middle.json');
      const loaded = await runCli(['import', manifest, '--projects', tree.projects], owner.env);
      expect(loaded.code).toBe(1);
      expect(loaded.stdout).toContain('notes[note-2].text: too_long');
      expect(owner.eventCount()).toBe(before);

      const checked = await runCli(['import', manifest, '--projects', tree.projects, '--check'], owner.env);
      expect(checked.code).toBe(1);
      expect(owner.eventCount()).toBe(before);
    });
  });

  test('a shape problem and a rule problem in two rows are both reported, and nothing is stored (FR-006)', async () => {
    const tree = copyImportFixtures();
    const manifest = join(tree.manifests, 'invalid-middle.json');
    const raw = JSON.parse(readFileSync(manifest, 'utf8')) as { notes: Record<string, unknown>[] };
    const first = raw.notes[0];
    if (first) first.color = 'azul';
    writeFileSync(manifest, JSON.stringify(raw));
    await withImportOwner(async (owner) => {
      const before = owner.eventCount();
      const loaded = await runCli(['import', manifest, '--projects', tree.projects], owner.env);
      expect(loaded.code).toBe(1);
      expect(loaded.stdout).toContain('2 problems');
      expect(loaded.stdout).toContain('notes[note-1].color: not_defined');
      expect(loaded.stdout).toContain('notes[note-2].text: too_long');
      expect(owner.eventCount()).toBe(before);
    });
  });

  test('--check on a valid manifest exits 0 and stores nothing', async () => {
    const tree = copyImportFixtures();
    await withImportOwner(async (owner) => {
      const before = owner.eventCount();
      const checked = await runCli(['import', join(tree.manifests, 'harbor-goods.json'), '--projects', tree.projects, '--check'], owner.env);
      expect(checked.code).toBe(0);
      expect(checked.stdout).toContain('Stage: active');
      expect(owner.eventCount()).toBe(before);
    });
  });

  test('a second engagement channel is refused by --check and by the load, and nothing is stored (GitHub #9)', async () => {
    const tree = copyImportFixtures();
    const manifest = join(tree.manifests, 'harbor-goods.json');
    const raw = JSON.parse(readFileSync(manifest, 'utf8')) as { channels: Record<string, unknown>[] };
    raw.channels.push({ id: 'ch-gmail', name: 'Gmail', value: 'orders inbox' });
    writeFileSync(manifest, JSON.stringify(raw));
    await withImportOwner(async (owner) => {
      const before = owner.eventCount();
      const checked = await runCli(['import', manifest, '--projects', tree.projects, '--check'], owner.env);
      expect(checked.code).toBe(1);
      expect(checked.stdout).toContain('channels[ch-gmail].name: main_channel_exists');
      const loaded = await runCli(['import', manifest, '--projects', tree.projects], owner.env);
      expect(loaded.code).toBe(1);
      expect(loaded.stdout).toContain('channels[ch-gmail].name: main_channel_exists');
      expect(owner.eventCount()).toBe(before);
    });
  });

  test('a repeated contact channel is refused by --check and by the load, and nothing is stored', async () => {
    const tree = copyImportFixtures();
    const manifest = join(tree.manifests, 'harbor-goods.json');
    const raw = JSON.parse(readFileSync(manifest, 'utf8')) as { contacts: { channels: Record<string, unknown>[] }[] };
    raw.contacts[0]?.channels.push({ id: 'ch-rita-email-2', name: 'Gmail', value: 'rita@example.com' });
    writeFileSync(manifest, JSON.stringify(raw));
    await withImportOwner(async (owner) => {
      const before = owner.eventCount();
      const checked = await runCli(['import', manifest, '--projects', tree.projects, '--check'], owner.env);
      expect(checked.code).toBe(1);
      expect(checked.stdout).toContain('contacts[rita-sample].channels[ch-rita-email-2].value: duplicate_channel');
      const loaded = await runCli(['import', manifest, '--projects', tree.projects], owner.env);
      expect(loaded.code).toBe(1);
      expect(loaded.stdout).toContain('contacts[rita-sample].channels[ch-rita-email-2].value: duplicate_channel');
      expect(owner.eventCount()).toBe(before);
    });
  });

  test('a repeated engagement channel is refused by --check and by the load, and nothing is stored', async () => {
    const tree = copyImportFixtures();
    const manifest = join(tree.manifests, 'harbor-goods.json');
    const raw = JSON.parse(readFileSync(manifest, 'utf8')) as { channels: Record<string, unknown>[] };
    raw.channels.push({ id: 'ch-slack-2', name: 'Slack', value: 'harbor workspace' });
    writeFileSync(manifest, JSON.stringify(raw));
    await withImportOwner(async (owner) => {
      const before = owner.eventCount();
      const checked = await runCli(['import', manifest, '--projects', tree.projects, '--check'], owner.env);
      expect(checked.code).toBe(1);
      expect(checked.stdout).toContain('channels[ch-slack-2].value: duplicate_channel');
      const loaded = await runCli(['import', manifest, '--projects', tree.projects], owner.env);
      expect(loaded.code).toBe(1);
      expect(loaded.stdout).toContain('channels[ch-slack-2].value: duplicate_channel');
      expect(owner.eventCount()).toBe(before);
    });
  });
});
