import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { operations } from '../../../src/server/operations.ts';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const folders: string[] = [];
const kindPatterns = [/SubjectKind\s*=.*'agent'/, /subjectKinds[^=]*=.*'agent'/, /kind\s*===\s*'agent'/, /subjectKinds:\s*\[[^\]]*'agent'/];

function files(dir: string): string[] {
  return readdirSync(dir)
    .sort()
    .flatMap((entry) => {
      const path = join(dir, entry);
      return statSync(path).isDirectory() ? files(path) : path.endsWith('.ts') ? [path] : [];
    });
}

function agentInSource(base: string): string[] {
  return files(join(base, 'src')).flatMap((path) =>
    readFileSync(path, 'utf8')
      .split('\n')
      .flatMap((line, index) => (kindPatterns.some((pattern) => pattern.test(line)) ? [`${relative(base, path).split(sep).join('/')}:${String(index + 1)}`] : [])),
  );
}

function agentInSchemas(entries: readonly { name: string; inputSchema: unknown }[]): string[] {
  const found: string[] = [];
  const walk = (value: unknown, path: string): void => {
    if (Array.isArray(value)) {
      value.forEach((item, index) => {
        walk(item, `${path}[${String(index)}]`);
      });
      return;
    }
    if (typeof value !== 'object' || value === null) return;
    for (const [key, inner] of Object.entries(value)) {
      if (key === 'enum' && Array.isArray(inner) && inner.includes('agent') && path.endsWith('.kind')) found.push(`${path}.enum`);
      else walk(inner, key === 'properties' ? path : `${path}.${key}`);
    }
  };
  for (const entry of entries) walk(entry.inputSchema, entry.name);
  return found;
}

function agentInRecord(text: string): string[] {
  const record = JSON.parse(text) as Record<string, { subjectKinds: string[] }>;
  return Object.entries(record)
    .filter(([, type]) => type.subjectKinds.includes('agent'))
    .map(([name]) => `shipped-event-types.json: ${name}`);
}

afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('no agent subject kind (FR-025)', () => {
  test('the rule bites: an agent kind in a seeded source file, schema and record is reported', () => {
    const dir = mkdtempSync(join(tmpdir(), 'devos-unit-'));
    folders.push(dir);
    mkdirSync(dirname(join(dir, 'src/subject.ts')), { recursive: true });
    writeFileSync(join(dir, 'src/subject.ts'), "export type SubjectKind = 'engagement' | 'agent';\n");
    expect(agentInSource(dir)).toEqual(['src/subject.ts:1']);
    expect(agentInSchemas([{ name: 'read_events', inputSchema: { properties: { subject: { properties: { kind: { enum: ['contact', 'agent'] } } } } } }])).toEqual([
      'read_events.subject.kind.enum',
    ]);
    expect(agentInRecord('{"event_voided":{"subjectKinds":["agent","contact"]}}')).toEqual(['shipped-event-types.json: event_voided']);
  });

  test('src, the operation schemas and the shipped record name no agent kind', () => {
    expect(agentInSource(root)).toEqual([]);
    expect(agentInSchemas(operations)).toEqual([]);
    expect(agentInRecord(readFileSync(join(root, 'src/core/events/shipped-event-types.json'), 'utf8'))).toEqual([]);
  });
});
