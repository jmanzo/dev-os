import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { describeOperation, operations } from '../../src/server/operations.ts';
import { withOwner } from '../support/doors.ts';
import { compareLists } from '../support/operation-rules.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    return statSync(path).isDirectory() ? sources(path) : path.endsWith('.ts') ? [path] : [];
  });
}

describe('the two doors list the same operations (FR-008, FR-022, FR-024)', () => {
  test('both lists equal the operation list, in order', async () => {
    const expected = operations.map(describeOperation);
    await withOwner(async ({ http, mcp }) => {
      expect(await http.list()).toEqual(expected);
      expect(await mcp.list()).toEqual(expected);
    });
  });

  test('compareLists reports a missing operation and a differing description', () => {
    const one = { name: 'read_events', description: 'a', inputSchema: {} };
    const two = { name: 'append_events', description: 'b', inputSchema: {} };
    expect(compareLists([one, two], [two])).toEqual(['operation read_events missing on door mcp']);
    expect(compareLists([two], [one, two])).toEqual(['operation read_events missing on door http']);
    expect(compareLists([{ ...one, name: 'x' }], [{ ...one, name: 'x', description: 'z' }])).toEqual([
      'operation x differs on description',
    ]);
  });

  test('a write on one door is read on the other, with the same version', async () => {
    await withOwner(async ({ http, mcp }) => {
      const subject = { kind: 'engagement', id: 'eng-001' };
      const accepted = await http.call('append_events', {
        subject,
        version: 0,
        idempotencyKey: 'k-cross-1',
        events: [{ type: 'test_noted', data: { note: 'via http' } }],
      });
      const readOnMcp = await mcp.call('read_events', { subject });
      expect(readOnMcp).toMatchObject({ status: 'ok', version: (accepted as { version: number }).version });
      const second = await mcp.call('append_events', {
        subject,
        version: 1,
        idempotencyKey: 'k-cross-2',
        events: [{ type: 'test_noted', data: { note: 'via mcp' } }],
      });
      const readOnHttp = await http.call('read_events', { subject });
      expect(readOnHttp).toMatchObject({ status: 'ok', version: (second as { version: number }).version });
    });
  });

  test('no operation is named update_, delete_ or read_all_ (FR-010)', () => {
    expect(operations.filter((operation) => /^(update|delete|read_all)_/.test(operation.name))).toEqual([]);
  });

  test('the doors direct no agent (FR-017)', async () => {
    await withOwner(({ mcp }) => {
      expect(Object.keys(mcp.capabilities() ?? {}).sort()).toEqual(['prompts', 'tools']);
    });
    const offenders = sources(join(root, 'src/server')).flatMap((path) =>
      readFileSync(path, 'utf8')
        .split('\n')
        .flatMap((line, index) =>
          /from\s+['"](?:node:)?(?:child_process|worker_threads)['"]/.test(line)
            ? [`${relative(root, path)}:${String(index + 1)}`]
            : [],
        ),
    );
    expect(offenders).toEqual([]);
  });
});
