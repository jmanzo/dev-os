import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect } from 'vitest';
import { appendNow } from '../../support/crm-store.ts';
import { addContactTo, addEngagement, addTask, call, makeWorld, nextKey, setStage } from '../../support/daily-setup.ts';
import { acceptedAny, callIntent } from '../../support/intents.ts';
import { test } from '../../support/work-folder.ts';
import type { DailyStore } from '../../support/crm-store.ts';

type Brief = Record<string, unknown> & {
  openTasks: { taskId: string; level?: number }[];
  contacts: { contactId: string; engagementRole: string; version: number; channels: unknown[] }[];
  logEntries: { sequence: number; text: string }[];
  documents?: { documentId: string; path: string; title: string }[];
  notesInForce: { noteKind: string }[];
};

const briefOf = (store: DailyStore, engagementId: unknown) => callIntent(store, 'engagement_brief', { engagementId }) as unknown as Brief;
const eventCount = (db: { prepare(sql: string): { get(): unknown } }) => (db.prepare('SELECT COUNT(*) AS count FROM event').get() as { count: number }).count;

describe('the engagement brief (US7)', () => {
  test('US7-1: state, version, tasks with levels, contacts with roles and versions, main channel and every kind of note', ({ dailyStore, workFolder }) => {
    const world = makeWorld(dailyStore);
    const engagement = addEngagement(world, 'Tienda Ejemplo', { stage: 'active', folder: workFolder.folder, channels: [{ name: 'slack', value: '#tienda' }] });
    const ana = addContactTo(world, engagement, 'Ana Example', [{ name: 'email', value: 'ana@example.com', accessHint: 'Bandeja' }]);
    const urgent = addTask(world, engagement, { title: 'Enviar cotización', dueDate: '2026-11-25', deadline: true, estimate: 30 });
    const later = addTask(world, engagement, { title: 'Preparar informe', dueDate: '2026-12-10' });
    const first = addTask(world, engagement, { title: 'Sin fecha' });
    acceptedAny(call(world, engagement, 'add_note', { noteKind: 'rule', text: 'Facturas en USD.' }));
    acceptedAny(call(world, engagement, 'add_note', { noteKind: 'recurring', text: 'Informe cada viernes.' }));
    const result = briefOf(dailyStore, engagement.id);
    expect(result).toMatchObject({
      status: 'ok',
      today: '2026-11-25',
      engagementId: engagement.id,
      version: dailyStore.store.read(engagement).version,
      name: 'Tienda Ejemplo',
      stage: 'active',
      engagementType: 'scoped',
      folder: workFolder.folder,
      organization: { name: 'Northwind Example Co' },
      mainChannel: { name: 'slack', value: '#tienda' },
    });
    expect(result.openTasks.map((task) => [task.taskId, task.level])).toEqual([
      [urgent, 1],
      [later, undefined],
      [first, undefined],
    ]);
    expect(result.contacts).toMatchObject([{ contactId: ana, engagementRole: 'client', channels: [{ name: 'email', accessHint: 'Bandeja' }] }]);
    expect(result.contacts[0]?.version).toBe(dailyStore.store.read({ kind: 'contact', id: ana }).version);
    expect(result.notesInForce.map((note) => note.noteKind)).toEqual(['rule', 'recurring']);
    expect(result).not.toHaveProperty('shortened');
  });

  test('US7-2: with 12 log entries, one voided, the 10 newest not voided come newest first, with their sequence', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const engagement = addEngagement(world, 'Tienda Ejemplo', { stage: 'active' });
    const sequences: number[] = [];
    for (let n = 1; n <= 12; n += 1) {
      const added = acceptedAny(call(world, engagement, 'add_log_entry', { text: `Entrada ${String(n)}` })) as { events: { sequence: number }[] };
      sequences.push(added.events[0]?.sequence ?? 0);
    }
    appendNow(dailyStore.store, engagement, nextKey(), [{ type: 'event_voided', data: { reason: 'wrong' }, voids: sequences[10] ?? 0 }]);
    const result = briefOf(dailyStore, engagement.id);
    expect(result.logEntries.map((entry) => entry.text)).toEqual(['Entrada 12', 'Entrada 10', 'Entrada 9', 'Entrada 8', 'Entrada 7', 'Entrada 6', 'Entrada 5', 'Entrada 4', 'Entrada 3', 'Entrada 2']);
    expect(result.logEntries[0]?.sequence).toBe(sequences[11]);
  });

  test('US7-3: with 25 documents, the 20 most recently registered come newest first, and 5 are left out', ({ dailyStore, workFolder }) => {
    const world = makeWorld(dailyStore);
    const engagement = addEngagement(world, 'Tienda Ejemplo', { stage: 'active', folder: workFolder.folder });
    for (let n = 1; n <= 25; n += 1) {
      writeFileSync(join(workFolder.folder, `doc-${String(n)}.md`), `# ${String(n)}\n`);
      acceptedAny(call(world, engagement, 'add_document', { path: `doc-${String(n)}.md`, title: `Documento ${String(n)}` }));
    }
    const result = briefOf(dailyStore, engagement.id);
    expect(result.documents).toHaveLength(20);
    expect(result.documents?.[0]?.title).toBe('Documento 25');
    expect(result.documents?.[19]?.title).toBe('Documento 6');
    expect(result.documentsLeftOut).toBe(5);
  });

  test('a corrected document appears once, with its ID, path and new title (spec 015)', ({ dailyStore, workFolder }) => {
    const world = makeWorld(dailyStore);
    const engagement = addEngagement(world, 'Tienda Ejemplo', { stage: 'active', folder: workFolder.folder });
    const { documentId } = acceptedAny(call(world, engagement, 'add_document', { path: 'proposal.md', title: 'Propuesta, sin enviar' })) as { documentId: string };
    acceptedAny(call(world, engagement, 'change_document', { documentId, title: 'Propuesta, enviada' }));
    expect(briefOf(dailyStore, engagement.id).documents).toEqual([{ documentId, path: 'proposal.md', title: 'Propuesta, enviada' }]);
  });

  test('a correction does not move a document into or within the 20 listed (spec 015)', ({ dailyStore, workFolder }) => {
    const world = makeWorld(dailyStore);
    const engagement = addEngagement(world, 'Tienda Ejemplo', { stage: 'active', folder: workFolder.folder });
    const ids: string[] = [];
    for (let n = 1; n <= 25; n += 1) {
      ids.push((acceptedAny(call(world, engagement, 'add_document', { path: `doc-${String(n)}.md`, title: `Documento ${String(n)}` })) as { documentId: string }).documentId);
    }
    acceptedAny(call(world, engagement, 'change_document', { documentId: ids[0], title: 'Primero corregido' }));
    acceptedAny(call(world, engagement, 'change_document', { documentId: ids[9], title: 'Décimo corregido' }));
    const result = briefOf(dailyStore, engagement.id);
    expect(result.documents).toHaveLength(20);
    expect(result.documentsLeftOut).toBe(5);
    expect(result.documents?.map((document) => document.documentId)).toEqual(ids.slice(5).reverse());
    expect(result.documents?.[15]).toEqual({ documentId: ids[9], path: 'doc-10.md', title: 'Décimo corregido' });
  });

  test('retired notes are not in notesInForce', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const engagement = addEngagement(world, 'Tienda Ejemplo', { stage: 'active' });
    const note = acceptedAny(call(world, engagement, 'add_note', { noteKind: 'rule', text: 'Vieja regla.' })) as { noteId: string };
    acceptedAny(call(world, engagement, 'retire_note', { noteId: note.noteId, replacement: 'Nueva regla.' }));
    expect(JSON.stringify(briefOf(dailyStore, engagement.id).notesInForce)).not.toContain('Vieja regla.');
    expect(JSON.stringify(briefOf(dailyStore, engagement.id).notesInForce)).toContain('Nueva regla.');
  });

  test('US7-4: a closed engagement is read with its stage and close reason', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const engagement = addEngagement(world, 'Terminado', { stage: 'active' });
    appendNow(dailyStore.store, engagement, nextKey(), [{ type: 'engagement_closed', data: { closeReason: 'completed' } }]);
    expect(briefOf(dailyStore, engagement.id)).toMatchObject({ status: 'ok', stage: 'closed', closeReason: 'completed' });
  });

  test('US7-5 and FR-025: created in error, not found, missing and the wrong kind are rejected', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const mistaken = addEngagement(world, 'Por Error');
    appendNow(dailyStore.store, mistaken, nextKey(), [{ type: 'created_in_error', data: { reason: 'duplicate' } }]);
    const invalid = (field: string, rule: string) => ({ status: 'rejected', reason: 'invalid', field, rule });
    expect(briefOf(dailyStore, mistaken.id)).toEqual(invalid('engagementId', 'created_in_error'));
    expect(briefOf(dailyStore, 'eng_999999')).toEqual(invalid('engagementId', 'not_found'));
    expect(callIntent(dailyStore, 'engagement_brief', {})).toEqual(invalid('engagementId', 'missing'));
    expect(briefOf(dailyStore, 42)).toEqual(invalid('engagementId', 'wrong_kind'));
    expect(callIntent(dailyStore, 'engagement_brief', { engagementId: mistaken.id, name: 'x' })).toEqual(invalid('name', 'not_defined'));
  });

  test('an engagement with no folder has no folder and no documents, and no error', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const engagement = addEngagement(world, 'Sin Carpeta', { stage: 'contacted' });
    const result = briefOf(dailyStore, engagement.id);
    expect(result.status).toBe('ok');
    expect(result).not.toHaveProperty('folder');
    expect(result).not.toHaveProperty('documents');
    expect(result).not.toHaveProperty('documentsLeftOut');
    setStage(world, engagement, 'active');
  });

  test('the read writes no event', ({ dailyStore }) => {
    const world = makeWorld(dailyStore);
    const engagement = addEngagement(world, 'Tienda Ejemplo', { stage: 'active' });
    const before = eventCount(dailyStore.db);
    briefOf(dailyStore, engagement.id);
    expect(eventCount(dailyStore.db)).toBe(before);
  });
});
