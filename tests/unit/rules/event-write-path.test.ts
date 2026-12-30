import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { domainTables, scanDailyModules, scanForDomainWrites } from '../../support/event-write-scan.ts';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const folders: string[] = [];

function seeded(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'devos-unit-'));
  folders.push(dir);
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), contents);
  }
  return dir;
}

afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('only the write path touches a domain table (FR-016, R13)', () => {
  test('the scan covers event, the five CRM tables, the three work tables and lead', () => {
    expect(domainTables()).toEqual(['event', 'organization', 'contact', 'engagement', 'engagement_contact', 'channel', 'task', 'note', 'document', 'lead']);
  });

  test('an insert into a CRM table outside the projection is reported', () => {
    const dir = seeded({ 'src/x.ts': "db.prepare('INSERT INTO contact (id) VALUES (?)');\n" });
    expect(scanForDomainWrites(dir)).toEqual(['src/x.ts:1']);
  });

  test('an insert into a CRM table in the projection is allowed, an update there is not', () => {
    const dir = seeded({
      'src/core/crm/project.ts': ["db.prepare('INSERT INTO channel (id) VALUES (?)');", "db.prepare('UPDATE engagement SET name = 1');"].join('\n'),
      'src/core/events/event-store.ts': "db.prepare('INSERT INTO contact (id) VALUES (?)');",
    });
    expect(scanForDomainWrites(dir)).toEqual(['src/core/crm/project.ts:2', 'src/core/events/event-store.ts:1']);
  });

  test('an insert into a work table outside the work projection is reported', () => {
    const dir = seeded({
      'src/core/crm/rules.ts': "db.prepare('INSERT INTO task (id) VALUES (?)');\n",
      'src/core/work/project.ts': "db.prepare('INSERT INTO note (id) VALUES (?)');\n",
    });
    expect(scanForDomainWrites(dir)).toEqual(['src/core/crm/rules.ts:1']);
  });

  test('an insert outside the write path is reported with file and line', () => {
    const dir = seeded({ 'src/core/other.ts': "db.prepare('INSERT INTO event (data) VALUES (?)');\n" });
    expect(scanForDomainWrites(dir)).toEqual(['src/core/other.ts:1']);
  });

  test('an insert inside the write path is allowed, an update or delete there is not', () => {
    const dir = seeded({
      'src/core/events/event-store.ts': [
        "db.prepare('INSERT INTO event (data) VALUES (?)');",
        "db.prepare('DELETE FROM event');",
      ].join('\n'),
    });
    expect(scanForDomainWrites(dir)).toEqual(['src/core/events/event-store.ts:2']);
  });

  test('replace, update, delete and odd spacing are all reported, in tooling too', () => {
    const dir = seeded({
      'tooling/x.ts': [
        'INSERT OR REPLACE INTO event (a) VALUES (1)',
        'update   "event"  set a = 1',
        'DELETE\nFROM event',
      ].join('\n'),
    });
    expect(scanForDomainWrites(dir)).toEqual(['tooling/x.ts:1', 'tooling/x.ts:2', 'tooling/x.ts:3']);
  });

  test('other tables and other folders are ignored', () => {
    const dir = seeded({
      'src/core/a.ts': "db.prepare('INSERT INTO event_other (a) VALUES (1)');\nconst event = 1;",
      'tests/x.ts': "db.prepare('INSERT INTO event (a) VALUES (1)');",
      'src/core/readme.md': 'INSERT INTO event',
    });
    expect(scanForDomainWrites(dir)).toEqual([]);
  });

  test('the real repository has no stray write to event', () => {
    expect(scanForDomainWrites(root)).toEqual([]);
  });
});

describe('the daily module never writes (spec 006)', () => {
  test('an append call, an INSERT or an import of the event store in src/core/daily is reported', () => {
    const dir = seeded({
      'src/core/daily/bad.ts': "import { x } from '../events/event-store.ts';\nstore.append(write);\nstore.appendBatch(batch);\n",
      'src/core/daily/good.ts': 'export const ok = 1;\n',
    });
    expect(scanDailyModules(dir)).toEqual(['src/core/daily/bad.ts:1', 'src/core/daily/bad.ts:2', 'src/core/daily/bad.ts:3']);
  });

  test('the real src/core/daily is clean', () => {
    expect(scanDailyModules(root)).toEqual([]);
  });
});
