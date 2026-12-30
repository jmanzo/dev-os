import type Database from 'better-sqlite3';
import { describe, expect } from 'vitest';
import { test } from '../../support/temp-database.ts';

const columns = (db: Database.Database, table: string) => db.prepare<[], { name: string }>(`PRAGMA table_info(${table})`).all().map((column) => column.name);

function seed(db: Database.Database): void {
  const event = db.prepare(
    "INSERT INTO event (sequence, subject_kind, subject_id, event_type, data, stored_at, idempotency_key, write_fingerprint) VALUES (?, ?, ?, ?, '{}', '2026-11-20T00:00:00.000Z', 'k', 'f')",
  );
  for (let sequence = 1; sequence <= 12; sequence += 1) event.run(sequence, 'engagement', 'eng_3', 'seed');
  db.prepare("INSERT INTO organization (id, created_by, name) VALUES ('org_1', 1, 'Northwind Example Co')").run();
  db.prepare("INSERT INTO contact (id, created_by, organization_id, name) VALUES ('con_2', 2, 'org_1', 'Ana Example')").run();
  db.prepare(
    "INSERT INTO engagement (id, created_by, organization_id, name, engagement_type, stage) VALUES ('eng_3', 3, 'org_1', 'Store rebuild', 'scoped', 'identified')",
  ).run();
}

const insertTask = (db: Database.Database, values: Partial<Record<'id' | 'created_by' | 'engagement_id' | 'due_date' | 'deadline' | 'waiting_on', unknown>> = {}) =>
  db
    .prepare('INSERT INTO task (id, created_by, engagement_id, title, due_date, deadline, waiting_on) VALUES (@id, @created_by, @engagement_id, @title, @due_date, @deadline, @waiting_on)')
    .run({ id: 'tsk_4', created_by: 4, engagement_id: 'eng_3', title: 'Send the proposal', due_date: null, deadline: 0, waiting_on: null, ...values });
const insertNote = (db: Database.Database, values: Partial<Record<'created_by' | 'engagement_id' | 'note_kind', unknown>> = {}) =>
  db
    .prepare('INSERT INTO note (id, created_by, engagement_id, note_kind, text) VALUES (@id, @created_by, @engagement_id, @note_kind, @text)')
    .run({ id: 'nte_5', created_by: 5, engagement_id: 'eng_3', note_kind: 'rule', text: 'Facturas en USD.', ...values });
const insertDocument = (db: Database.Database, values: Partial<Record<'created_by' | 'engagement_id', unknown>> = {}) =>
  db
    .prepare('INSERT INTO document (id, created_by, engagement_id, path, title) VALUES (@id, @created_by, @engagement_id, @path, @title)')
    .run({ id: 'doc_6', created_by: 6, engagement_id: 'eng_3', path: 'proposal.md', title: 'Proposal', ...values });

describe('0004_work.sql (R12)', () => {
  test('the three tables and the two columns exist', ({ tempDatabase }) => {
    const { db } = tempDatabase;
    expect(columns(db, 'task')).toEqual(['id', 'created_by', 'engagement_id', 'title', 'due_date', 'deadline', 'waiting_on', 'estimate']);
    expect(columns(db, 'note')).toEqual(['id', 'created_by', 'engagement_id', 'note_kind', 'text']);
    expect(columns(db, 'document')).toEqual(['id', 'created_by', 'engagement_id', 'path', 'title']);
    expect(columns(db, 'engagement')).toContain('folder');
    expect(columns(db, 'channel')).toContain('access_hint');
  });

  test('the checks refuse a bad date, a bad deadline and an unknown note kind', ({ tempDatabase }) => {
    const { db } = tempDatabase;
    seed(db);
    expect(() => insertTask(db, { due_date: '2026-02-30' })).toThrow(/CHECK/);
    expect(() => insertTask(db, { deadline: 2 })).toThrow(/CHECK/);
    expect(() => insertNote(db, { note_kind: 'idea' })).toThrow(/CHECK/);
    insertTask(db, { due_date: '2026-11-23', deadline: 1, waiting_on: 'con_2' });
    insertNote(db);
    insertDocument(db);
  });

  test('every reference refuses an unknown target', ({ tempDatabase }) => {
    const { db } = tempDatabase;
    seed(db);
    expect(() => insertTask(db, { created_by: 999 })).toThrow(/FOREIGN KEY/);
    expect(() => insertTask(db, { engagement_id: 'eng_999' })).toThrow(/FOREIGN KEY/);
    expect(() => insertTask(db, { waiting_on: 'con_999' })).toThrow(/FOREIGN KEY/);
    expect(() => insertNote(db, { created_by: 999 })).toThrow(/FOREIGN KEY/);
    expect(() => insertNote(db, { engagement_id: 'eng_999' })).toThrow(/FOREIGN KEY/);
    expect(() => insertDocument(db, { created_by: 999 })).toThrow(/FOREIGN KEY/);
    expect(() => insertDocument(db, { engagement_id: 'eng_999' })).toThrow(/FOREIGN KEY/);
  });


  test('update and delete are refused on each new table', ({ tempDatabase }) => {
    const { db } = tempDatabase;
    seed(db);
    insertTask(db);
    insertNote(db);
    insertDocument(db);
    for (const table of ['task', 'note', 'document']) {
      expect(() => db.prepare(`UPDATE ${table} SET id = id`).run()).toThrow(`${table} is append-only`);
      expect(() => db.prepare(`DELETE FROM ${table}`).run()).toThrow(`${table} is append-only`);
    }
  });
});
