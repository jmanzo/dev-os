import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';
import { originText, parseManifest } from '../../src/cli/manifest.ts';
import type { Manifest } from '../../src/cli/manifest.ts';
import { crmDomain } from '../../src/core/crm/index.ts';
import { normalize } from '../../src/core/crm/vocabulary.ts';
import { shippedEventTypes } from '../../src/core/events/index.ts';
import { readConfig } from '../../src/server/config.ts';
import { startOwner } from '../../src/server/owner.ts';
import type { Owner } from '../../src/server/owner.ts';
import type { OperationResult } from '../../src/server/operations.ts';
import { withOwner } from './doors.ts';
import type { Doors } from './doors.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const fixtures = join(root, 'fixtures', 'import_manifest');
const temporary: string[] = [];

export type ImportTree = { root: string; projects: string; manifests: string };

export function tempFolder(): string {
  const dir = mkdtempSync(join(tmpdir(), 'devos-test-'));
  temporary.push(dir);
  return dir;
}

export function removeTempFolders(): void {
  for (const dir of temporary.splice(0)) rmSync(dir, { recursive: true, force: true });
}

export function copyImportFixtures(): ImportTree {
  const dir = tempFolder();
  cpSync(fixtures, dir, { recursive: true });
  return { root: dir, projects: join(dir, 'projects'), manifests: join(dir, 'manifests') };
}

export function readManifest(path: string): Manifest {
  const parsed = parseManifest(readFileSync(path, 'utf8'));
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.problems));
  return parsed.manifest;
}

export type Call = (name: string, input: unknown) => Promise<OperationResult & Record<string, unknown>>;

export type ImportOwner = {
  port: number;
  env: Record<string, string>;
  backupDir: string;
  dataDir: string;
  call: Call;
  doors: Doors;
  eventCount(): number;
};

function callerFor(port: number): Call {
  return async (name, input) => {
    const response = await fetch(`http://127.0.0.1:${String(port)}/operations/${name}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    return (await response.json()) as OperationResult & Record<string, unknown>;
  };
}

export function cliEnv(port: number, dataDir: string, backupDir: string): Record<string, string> {
  return { DEVOS_HOST: '127.0.0.1', DEVOS_PORT: String(port), DEVOS_DATA_DIR: dataDir, DEVOS_BACKUP_DIR: backupDir };
}

export async function withImportOwner<T>(fn: (owner: ImportOwner) => T | Promise<T>, options: { now?: () => Date; backupDir?: string } = {}): Promise<T> {
  const backupDir = options.backupDir ?? join(tempFolder(), 'backups');
  return withOwner(
    (doors) =>
      fn({
        port: doors.owner.port,
        env: cliEnv(doors.owner.port, doors.dataDir, backupDir),
        backupDir,
        dataDir: doors.dataDir,
        call: callerFor(doors.owner.port),
        doors,
        eventCount: () => doors.snapshot().maxSequence,
      }),
    { domain: crmDomain, registry: shippedEventTypes, backupDir, ...(options.now === undefined ? {} : { now: options.now }) },
  );
}

export type StartedOwner = { owner: Owner; port: number; env: Record<string, string>; call: Call; stop(): Promise<void> };

export async function startImportOwner(options: { dataDir: string; backupDir: string; now?: () => Date }): Promise<StartedOwner> {
  const config = readConfig({ DEVOS_DATA_DIR: options.dataDir, DEVOS_PORT: '0', DEVOS_BACKUP_DIR: options.backupDir }, root);
  const owner = await startOwner(config, {
    domain: crmDomain,
    registry: shippedEventTypes,
    logRejection: () => undefined,
    ...(options.now === undefined ? {} : { now: options.now }),
  });
  return { owner, port: owner.port, env: cliEnv(owner.port, options.dataDir, options.backupDir), call: callerFor(owner.port), stop: () => owner.stop() };
}

type Brief = {
  stage?: string;
  contacts: { name: string; engagementRole: string; channels?: { name: string; value: string; accessHint?: string }[] }[];
  mainChannel?: { name: string; value: string; accessHint?: string };
  notesInForce: { noteKind: string; text: string }[];
  openTasks: { title: string; dueDate?: string; deadline?: boolean; estimate?: number; waitingOn?: unknown }[];
  documents?: { path: string; title: string }[];
  logEntries: { text: string }[];
};

export function expectBriefMatches(manifest: Manifest, result: unknown): void {
  const brief = result as Brief;
  expect(brief.stage).toBe(manifest.engagement.stage);
  const contacts = (list: { name: string; role: string; channels: { name: string; value: string; accessHint?: string }[] }[]) =>
    list.map((contact) => ({ name: contact.name, role: contact.role, channels: contact.channels })).sort((a, b) => a.name.localeCompare(b.name));
  expect(contacts(brief.contacts.map((contact) => ({
    name: contact.name,
    role: contact.engagementRole,
    channels: (contact.channels ?? []).map((channel) => ({ name: channel.name, value: channel.value, ...(channel.accessHint === undefined ? {} : { accessHint: channel.accessHint }) })),
  })))).toEqual(contacts(manifest.contacts.map((contact) => ({
    name: contact.name,
    role: contact.role,
    channels: contact.channels.map((channel) => ({ name: normalize(channel.name), value: channel.value, ...(channel.accessHint === undefined ? {} : { accessHint: channel.accessHint }) })),
  }))));
  const main = manifest.channels[0];
  expect(brief.mainChannel === undefined ? undefined : { name: brief.mainChannel.name, value: brief.mainChannel.value, accessHint: brief.mainChannel.accessHint }).toEqual(
    main === undefined ? undefined : { name: normalize(main.name), value: main.value, accessHint: main.accessHint },
  );
  const notes = (list: { kind: string; text: string }[]) => [...list].sort((a, b) => `${a.kind} ${a.text}`.localeCompare(`${b.kind} ${b.text}`));
  expect(notes(brief.notesInForce.map((note) => ({ kind: note.noteKind, text: note.text })))).toEqual(notes(manifest.notes.map((note) => ({ kind: note.kind, text: note.text }))));
  const tasks = (list: { title: string; dueDate: string | null; deadline: boolean; estimate: number | null }[]) => [...list].sort((a, b) => a.title.localeCompare(b.title));
  for (const task of brief.openTasks) expect(task.waitingOn).toBeUndefined();
  expect(tasks(brief.openTasks.map((task) => ({ title: task.title, dueDate: task.dueDate ?? null, deadline: task.deadline ?? false, estimate: task.estimate ?? null })))).toEqual(
    tasks(manifest.tasks.map((task) => ({ title: task.title, dueDate: task.dueDate ?? null, deadline: task.deadline ?? false, estimate: task.estimate ?? null }))),
  );
  const documents = (list: { path: string; title: string }[]) => [...list].sort((a, b) => a.path.localeCompare(b.path));
  expect(documents((brief.documents ?? []).map((document) => ({ path: document.path, title: document.title })))).toEqual(
    documents(manifest.documents.map((document) => ({ path: document.path, title: document.title }))),
  );
  expect(brief.logEntries[0]?.text).toBe(originText(manifest));
}
