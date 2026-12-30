import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';

type FixtureRecord = Record<string, unknown>;

const root = fileURLToPath(new URL('../../..', import.meta.url));
const folders: string[] = [];
const reservedDomains = ['example.com', 'example.org', 'example.net'];
const reservedPhone = /^\+155501\d{2}$/;

function readTable(dir: string, table: string): FixtureRecord[] {
  const path = join(dir, `${table}.json`);
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as FixtureRecord[]) : [];
}

function labelOf(record: FixtureRecord): string {
  const id = record['id'];
  if (typeof id === 'string') return id;
  return `${String(record['engagement_id'])}/${String(record['contact_id'])}`;
}

function stringValues(value: unknown, key = ''): string[] {
  if (typeof value === 'string') return key === 'id' || key.endsWith('_id') ? [] : [value];
  if (Array.isArray(value)) return value.flatMap((item) => stringValues(item, key));
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value).flatMap(([name, item]) => stringValues(item, name));
  }
  return [];
}

function emailIsReserved(value: string): boolean {
  const domain = (value.split('@').at(-1) ?? '').toLowerCase();
  return reservedDomains.includes(domain) || domain.endsWith('.test');
}

function looksLikePhone(value: string): boolean {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return value.replace(/\D/g, '').length >= 7;
}

function findFixtureDataViolations(dir: string, realNames: readonly string[]): string[] {
  const violations: string[] = [];
  const tables = readdirSync(dir)
    .filter((fileName) => fileName.endsWith('.json'))
    .map((fileName) => fileName.slice(0, -'.json'.length));
  const ids = (table: string) => new Set(readTable(dir, table).map(labelOf));
  const organizations = ids('organization');
  const contacts = ids('contact');
  const engagements = ids('engagement');

  for (const table of ['organization', 'contact', 'engagement']) {
    if (readTable(dir, table).length === 0) violations.push(`${table}.json: no ${table}`);
  }

  const references: [string, string, Set<string>][] = [
    ['organization_id', 'organization', organizations],
    ['contact_id', 'contact', contacts],
    ['engagement_id', 'engagement', engagements],
  ];
  const excluded = realNames.map((name) => name.trim().toLowerCase()).filter(Boolean);

  for (const table of tables) {
    for (const record of readTable(dir, table)) {
      const label = labelOf(record);
      for (const [key, , known] of references) {
        const value = record[key];
        if (typeof value === 'string' && !known.has(value)) violations.push(`${table}.json: ${label} ${key} ${value}`);
      }
      for (const value of stringValues(record)) {
        if (value.includes('@') && !emailIsReserved(value)) violations.push(`${table}.json: ${label} ${value}`);
        if (!value.includes('@') && looksLikePhone(value) && !reservedPhone.test(value.replace(/[\s-]/g, ''))) {
          violations.push(`${table}.json: ${label} ${value}`);
        }
      }
      const name = record['name'];
      if (typeof name === 'string' && excluded.includes(name.trim().toLowerCase())) {
        violations.push(`${table}.json: ${label} ${name}`);
      }
    }
  }
  return violations;
}

function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .sort()
    .flatMap((entry) => {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) return filesUnder(path);
      return path.endsWith('.json') || path.endsWith('.md') ? [path] : [];
    });
}

function textViolations(label: string, text: string, excluded: readonly string[]): string[] {
  const violations: string[] = [];
  for (const match of text.matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g)) {
    if (!emailIsReserved(match[0])) violations.push(`${label} ${match[0]}`);
  }
  const withoutDates = text.replace(/\d{4}-\d{2}-\d{2}/g, ' ');
  for (const match of withoutDates.matchAll(/\+?\d[\d ().-]{5,}\d/g)) {
    const phone = match[0];
    if (phone.replace(/\D/g, '').length < 7) continue;
    if (!reservedPhone.test(phone.replace(/[\s().-]/g, ''))) violations.push(`${label} ${phone}`);
  }
  const lower = text.toLowerCase();
  for (const name of excluded) if (lower.includes(name)) violations.push(`${label} ${name}`);
  return violations;
}

function findTreeDataViolations(dir: string, realNames: readonly string[]): string[] {
  const excluded = realNames.map((name) => name.trim().toLowerCase()).filter(Boolean);
  return filesUnder(dir).flatMap((path) => {
    const label = relative(dir, path).split(sep).join('/');
    const raw = readFileSync(path, 'utf8');
    const text = path.endsWith('.json') ? stringValues(JSON.parse(raw)).join('\n') : raw;
    return textViolations(label, text, excluded);
  });
}

function seedTree(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'devos-unit-'));
  folders.push(dir);
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), contents);
  }
  return dir;
}

function realNamesFromFile(): string[] {
  const path = process.env['DEVOS_REAL_NAMES_FILE'] ?? join(homedir(), '.config', 'devos', 'real-names.txt');
  return existsSync(path) ? readFileSync(path, 'utf8').split('\n') : [];
}

function seed(files: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), 'devos-unit-'));
  folders.push(dir);
  for (const [table, records] of Object.entries(files)) writeFileSync(join(dir, `${table}.json`), JSON.stringify(records));
  return dir;
}

const valid = {
  organization: [{ id: 'org-1', name: 'Northwind Example Co' }],
  contact: [{ id: 'contact-1', organization_id: 'org-1', name: 'Ana Example', channels: [] }],
  engagement: [{ id: 'eng-1', organization_id: 'org-1', name: 'Store rebuild' }],
};

afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('fixture data uses only made-up values', () => {
  test('accepts a clean seeded set', () => {
    expect(findFixtureDataViolations(seed(valid), [])).toEqual([]);
  });

  test('reports an email on a real domain', () => {
    const contact = [{ ...valid.contact[0], channels: [{ name: 'email', value: 'ana@gmail.com' }] }];
    expect(findFixtureDataViolations(seed({ ...valid, contact }), [])).toEqual([
      'contact.json: contact-1 ana@gmail.com',
    ]);
  });

  test('reports a phone outside +1 555 0100-0199', () => {
    const contact = [{ ...valid.contact[0], channels: [{ name: 'whatsapp', value: '+1 555 0200' }] }];
    expect(findFixtureDataViolations(seed({ ...valid, contact }), [])).toEqual([
      'contact.json: contact-1 +1 555 0200',
    ]);
  });

  test('reports a reference that resolves to nothing', () => {
    const contact = [{ ...valid.contact[0], organization_id: 'org-missing' }];
    expect(findFixtureDataViolations(seed({ ...valid, contact }), [])).toEqual([
      'contact.json: contact-1 organization_id org-missing',
    ]);
  });

  test('reports a missing core entity', () => {
    const rest = { organization: valid.organization, contact: valid.contact };
    expect(findFixtureDataViolations(seed(rest), [])).toEqual(['engagement.json: no engagement']);
  });

  test('reports a name on the exclusion list', () => {
    expect(findFixtureDataViolations(seed(valid), ['  ana example ', ''])).toEqual([
      'contact.json: contact-1 Ana Example',
    ]);
  });

  test('the real fixtures are clean', () => {
    expect(findFixtureDataViolations(join(root, 'fixtures'), realNamesFromFile())).toEqual([]);
  });
});

describe('the import manifest tree uses only made-up values', () => {
  test('accepts made-up emails, phones and dates', () => {
    const dir = seedTree({
      'manifests/a.json': JSON.stringify({ contacts: [{ name: 'Rita Example', channels: [{ value: 'rita@example.com' }, { value: '+1 555 0142' }] }] }),
      'projects/a/bitacora.md': '# A\n- 2026-12-04: llamada al +1 555 0101\n',
    });
    expect(findTreeDataViolations(dir, [])).toEqual([]);
  });

  test('reports a real email, a real phone and a real name in any file, recursively', () => {
    const dir = seedTree({
      'manifests/a.json': JSON.stringify({ contacts: [{ name: 'Carla Real', channels: [{ value: 'carla@gmail.com' }] }] }),
      'projects/a/bitacora.md': 'Llamar al +57 300 123 4567\n',
    });
    expect(findTreeDataViolations(dir, ['carla real'])).toEqual([
      'manifests/a.json carla@gmail.com',
      'manifests/a.json carla real',
      'projects/a/bitacora.md +57 300 123 4567',
    ]);
  });

  test('the real import manifest fixtures are clean', () => {
    expect(findTreeDataViolations(join(root, 'fixtures', 'import_manifest'), realNamesFromFile())).toEqual([]);
  });
});
