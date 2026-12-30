import { describe, expect, test } from 'vitest';
import { maxBodyBytes } from '../../../src/server/limits.ts';
import type { OperationResult } from '../../../src/server/operations.ts';
import { withOwner } from '../../support/doors.ts';
import type { Doors } from '../../support/doors.ts';

type Sent = { result: OperationResult; status?: number; isError?: boolean; text?: string };

async function send(doors: Doors, door: 'http' | 'mcp', name: string, input: unknown): Promise<Sent> {
  if (door === 'http') {
    const response = await doors.http.post(`/operations/${name}`, JSON.stringify(input));
    return { result: JSON.parse(response.text) as OperationResult, status: response.status };
  }
  const output = await doors.mcp.callRaw(name, input);
  return {
    result: output.structuredContent as OperationResult,
    isError: output.isError ?? false,
    text: output.content[0]?.text,
  };
}

function expectFailureSignal(sent: Sent, status: number): void {
  if (sent.status !== undefined) expect(sent.status).toBe(status);
  else expect(sent.isError).toBe(true);
}

const subject = { kind: 'engagement', id: 'eng-001' };

function noted(version: number, key: string, note = 'hello') {
  return { subject, version, idempotencyKey: key, events: [{ type: 'test_noted', data: { note } }] };
}

describe.each(['http', 'mcp'] as const)('rejections over the %s door (US3)', (door) => {
  test('a stale write carries the current version, the events since and more (FR-012)', async () => {
    await withOwner(async (doors) => {
      await send(doors, door, 'append_events', noted(0, 'k-stale-1', 'one'));
      await send(doors, door, 'append_events', noted(1, 'k-stale-2', 'two'));
      const before = doors.snapshot();
      const stale = await send(doors, door, 'append_events', noted(1, 'k-stale-3', 'late'));
      expectFailureSignal(stale, 409);
      expect(stale.result).toMatchObject({ status: 'rejected', reason: 'stale', version: 2, more: false });
      expect((stale.result as { events: unknown[] }).events).toHaveLength(1);
      expect(doors.snapshot()).toEqual(before);
    });
  });

  test('an identical retry returns the original through either door and stores nothing (US3-2)', async () => {
    await withOwner(async (doors) => {
      const first = await send(doors, door, 'append_events', noted(0, 'k-retry-1'));
      await send(doors, door, 'append_events', noted(1, 'k-retry-2', 'next'));
      const before = doors.snapshot();
      const same = await send(doors, door, 'append_events', noted(0, 'k-retry-1'));
      const other = await send(doors, door === 'http' ? 'mcp' : 'http', 'append_events', noted(0, 'k-retry-1'));
      expect(same.result).toEqual(first.result);
      expect(other.result).toEqual(first.result);
      expect(doors.snapshot()).toEqual(before);
    });
  });

  test('a reused key with different content is a key conflict (US3-3)', async () => {
    await withOwner(async (doors) => {
      await send(doors, door, 'append_events', noted(0, 'k-conflict-1', 'a'));
      const before = doors.snapshot();
      const conflict = await send(doors, door, 'append_events', noted(1, 'k-conflict-1', 'b'));
      expectFailureSignal(conflict, 409);
      expect(conflict.result).toEqual({ status: 'rejected', reason: 'key_conflict' });
      expect(doors.snapshot()).toEqual(before);
    });
  });

  test('invalid input never touches stored records and the next request succeeds (US3-4)', async () => {
    await withOwner(async (doors) => {
      await send(doors, door, 'append_events', noted(0, 'k-valid-1'));
      const before = doors.snapshot();
      const unknownType = await send(doors, door, 'append_events', {
        ...noted(1, 'k-inv-1'),
        events: [{ type: 'nope', data: {} }],
      });
      expect(unknownType.result).toMatchObject({ status: 'rejected', reason: 'invalid', field: 'events[0].type' });
      const badField = await send(doors, door, 'append_events', { ...noted(1, 'k-inv-2'), version: 'one' });
      expect(badField.result).toMatchObject({ status: 'rejected', reason: 'invalid', field: 'version' });
      const unknownOperation = await send(doors, door, 'update_events', {});
      expectFailureSignal(unknownOperation, 400);
      expect(unknownOperation.result).toEqual({ status: 'rejected', reason: 'invalid', field: 'operation', rule: 'unknown' });
      if (door === 'http') {
        const notJson = await doors.http.post('/operations/append_events', '{not json');
        expect(notJson.status).toBe(400);
        expect(JSON.parse(notJson.text)).toEqual({ status: 'rejected', reason: 'invalid', field: 'body', rule: 'json' });
        const array = await send(doors, door, 'append_events', [1, 2]);
        expect(array.status).toBe(422);
        expect(array.result).toMatchObject({ status: 'rejected', reason: 'invalid', field: 'write', rule: 'not_object' });
      } else {
        const notJson = await doors.http.post('/mcp', '{not json');
        expect(notJson.status).toBe(400);
        expect(JSON.parse(notJson.text)).toEqual({ status: 'rejected', reason: 'invalid', field: 'body', rule: 'json' });
        const array = await send(doors, door, 'append_events', [1, 2]).catch(() => 'refused' as const);
        if (array !== 'refused') expect(array.result).toMatchObject({ status: 'rejected', reason: 'invalid' });
      }
      expect(doors.snapshot()).toEqual(before);
      const next = await send(doors, door, 'append_events', noted(1, 'k-valid-2', 'after'));
      expect(next.result).toMatchObject({ status: 'accepted', version: 2 });
    });
  });

  test('bad read arguments are invalid and name the field (US3-5)', async () => {
    await withOwner(async (doors) => {
      const bad = await send(doors, door, 'read_events', { subject: { kind: 'engagement', id: 'eng-001' }, after: -1 });
      expectFailureSignal(bad, 422);
      expect(bad.result).toEqual({ status: 'rejected', reason: 'invalid', field: 'after', rule: 'wrong_kind' });
    });
  });

  test('an oversized body is refused with body/max_bytes, nothing is stored and the owner keeps serving', async () => {
    await withOwner(async (doors) => {
      const before = doors.snapshot();
      const path = door === 'http' ? '/operations/append_events' : '/mcp';
      const response = await doors.http.post(path, 'x'.repeat(maxBodyBytes + 1));
      expect(response.status).toBe(413);
      expect(JSON.parse(response.text)).toEqual({ status: 'rejected', reason: 'invalid', field: 'body', rule: 'max_bytes' });
      expect(doors.snapshot()).toEqual(before);
      const next = await send(doors, door, 'append_events', noted(0, 'k-big-1'));
      expect(next.result.status).toBe('accepted');
    });
  }, 60_000);
});

describe('the MCP door keeps the whole result', () => {
  test('the text item parses to the same object as structuredContent', async () => {
    await withOwner(async (doors) => {
      await doors.mcp.call('append_events', noted(0, 'k-text-1'));
      const output = await doors.mcp.callRaw('append_events', noted(0, 'k-text-2', 'stale'));
      expect(output.isError).toBe(true);
      expect(JSON.parse(output.content[0]?.text ?? '')).toEqual(output.structuredContent);
    });
  });
});
