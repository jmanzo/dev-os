import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { rawRequest } from '../../support/http-calls.ts';
import { withOwner } from '../../support/doors.ts';

const subject = { kind: 'engagement', id: 'eng-001' };
const marker = 'MARKER-7f3a';

function noted(version: number, key: string) {
  return { subject, version, idempotencyKey: key, events: [{ type: 'test_noted', data: { note: marker } }] };
}

describe.each(['http', 'mcp'] as const)('the rejection log over the %s door (R14)', (door) => {
  test('a stale write yields exactly one line, the core\'s', async () => {
    await withOwner(async (doors) => {
      await doors[door].call('append_events', noted(0, 'k-log-1'));
      await doors[door].call('append_events', noted(0, 'k-log-2'));
      const lines = doors.logLines();
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({ reason: 'stale', idempotencyKey: 'k-log-2', eventTypes: ['test_noted'] });
    });
  });

  test('a body that does not parse, an unknown operation and a bad read each yield one line', async () => {
    await withOwner(async (doors) => {
      const path = door === 'http' ? '/operations/append_events' : '/mcp';
      await doors.http.post(path, `{"x": ${marker}`);
      expect(doors.logLines()).toHaveLength(1);
      await doors[door].call('update_events', { note: marker });
      expect(doors.logLines()).toHaveLength(2);
      await doors[door].call('read_events', { subject: { kind: 'engagement', id: 'eng-001' }, after: -1 });
      const lines = doors.logLines();
      expect(lines).toHaveLength(3);
      for (const line of lines) {
        expect(line).toMatchObject({ reason: 'invalid', eventTypes: [], idempotencyKey: null });
      }
      expect(lines.map((line) => line.detail)).toEqual(['body: json', 'operation: unknown', 'after: wrong_kind']);
    });
  });

  test('no line contains a value from a request body, and guard refusals log nothing', async () => {
    await withOwner(async (doors) => {
      await doors[door].call('append_events', noted(0, 'k-log-3'));
      await doors[door].call('append_events', noted(0, 'k-log-4'));
      await doors[door].call('update_events', { note: marker });
      const path = door === 'http' ? '/operations/append_events' : '/mcp';
      const body = JSON.stringify(noted(0, 'k-log-5'));
      const before = doors.logLines().length;
      await rawRequest({ port: doors.owner.port, method: 'POST', path, body, headers: { 'content-type': 'application/json', origin: 'https://example.com' } });
      await rawRequest({ port: doors.owner.port, method: 'POST', path, body, host: 'evil.example:1', headers: { 'content-type': 'application/json' } });
      await rawRequest({ port: doors.owner.port, method: 'POST', path, body, headers: { 'content-type': 'text/plain' } });
      expect(doors.logLines()).toHaveLength(before);
      expect(readFileSync(join(doors.dataDir, 'devos.log'), 'utf8')).not.toContain(marker);
    });
  });
});
