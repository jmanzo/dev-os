import { describe, expect, test } from 'vitest';
import type { OperationResult } from '../../../src/server/operations.ts';
import { mcpClient, withOwner } from '../../support/doors.ts';
import type { DoorClient } from '../../support/doors.ts';

function noted(id: string, version: number, key: string, note: string) {
  return {
    subject: { kind: 'engagement', id },
    version,
    idempotencyKey: key,
    events: [{ type: 'test_noted', data: { note } }],
  };
}

type Readable = Extract<OperationResult, { status: 'ok' | 'accepted'; events: unknown; version: number }>;

describe('two callers at once never break the store (US4, SC-003)', () => {
  test('100 pairs of competing writes, one per door: exactly one is accepted in every pair', async () => {
    await withOwner(async ({ http, mcp }) => {
      for (let pair = 0; pair < 100; pair += 1) {
        const id = `eng-${String(pair)}`;
        const [fromHttp, fromMcp] = await Promise.all([
          http.call('append_events', noted(id, 0, `k-pair-${String(pair)}-h`, 'http')),
          mcp.call('append_events', noted(id, 0, `k-pair-${String(pair)}-m`, 'mcp')),
        ]);
        const results = [fromHttp, fromMcp];
        const winners = results.filter((result) => result.status === 'accepted');
        const losers = results.filter((result) => result.status === 'rejected' && result.reason === 'stale');
        expect(winners, id).toHaveLength(1);
        expect(losers, id).toHaveLength(1);
        const winner = winners[0] as Readable;
        expect(losers[0]).toMatchObject({ reason: 'stale', events: winner.events });
        const stored = await http.call('read_events', { subject: { kind: 'engagement', id } });
        expect(stored).toMatchObject({ status: 'ok', events: winner.events });
      }
    });
  }, 60_000);

  test('50 pairs of competing writes from two MCP clients: exactly one is accepted in every pair', async () => {
    await withOwner(async ({ owner, mcp }) => {
      const second = await mcpClient(owner.port);
      try {
        for (let pair = 0; pair < 50; pair += 1) {
          const id = `eng-two-${String(pair)}`;
          const results = await Promise.all([
            mcp.call('append_events', noted(id, 0, `k-two-${String(pair)}-a`, 'a')),
            second.call('append_events', noted(id, 0, `k-two-${String(pair)}-b`, 'b')),
          ]);
          expect(results.filter((result) => result.status === 'accepted'), id).toHaveLength(1);
          expect(results.filter((result) => result.status === 'rejected' && result.reason === 'stale'), id).toHaveLength(1);
        }
      } finally {
        await second.close();
      }
    });
  }, 60_000);

  test('mixed load: 20 subjects with 10 writers each and 50 concurrent reads stay consistent', async () => {
    await withOwner(async ({ http, mcp }) => {
      let inFlight = 0;
      const waiting: (() => void)[] = [];
      const limited = (client: DoorClient): DoorClient => ({
        ...client,
        async call(name, input) {
          while (inFlight >= 40) await new Promise<void>((resolve) => waiting.push(resolve));
          inFlight += 1;
          try {
            return await client.call(name, input);
          } finally {
            inFlight -= 1;
            waiting.shift()?.();
          }
        },
      });
      const clients: DoorClient[] = [limited(http), limited(mcp)];
      const subjects = Array.from({ length: 20 }, (_, index) => `eng-mix-${String(index)}`);
      const acceptedSequences = new Map<string, number[]>(subjects.map((id) => [id, []]));
      const readVersions: { id: string; version: number }[] = [];

      async function writer(id: string, number: number): Promise<void> {
        const client = clients[number % 2] as DoorClient;
        for (let attempt = 0; attempt < 20; attempt += 1) {
          const read = (await client.call('read_events', { subject: { kind: 'engagement', id } })) as Readable;
          readVersions.push({ id, version: read.version });
          const result = await client.call(
            'append_events',
            noted(id, read.version, `k-mix-${id}-${String(number)}-${String(attempt)}`, `w${String(number)}`),
          );
          if (result.status === 'accepted') {
            acceptedSequences.get(id)?.push(...result.events.map((event) => event.sequence));
            return;
          }
          if (result.status !== 'rejected' || result.reason !== 'stale') throw new Error(JSON.stringify(result));
        }
        throw new Error(`writer ${String(number)} on ${id} never got through`);
      }

      const readers = Array.from({ length: 50 }, async (_, index) => {
        const id = subjects[index % subjects.length] ?? '';
        const read = (await (clients[index % 2] as DoorClient).call('read_events', {
          subject: { kind: 'engagement', id },
        })) as Readable;
        readVersions.push({ id, version: read.version });
      });
      const writers = subjects.flatMap((id) => Array.from({ length: 10 }, (_, number) => writer(id, number)));
      await Promise.all([...writers, ...readers]);

      for (const id of subjects) {
        const stored = (await http.call('read_events', { subject: { kind: 'engagement', id } })) as Readable;
        const sequences = stored.events.map((event) => event.sequence);
        expect(sequences, id).toHaveLength(10);
        expect(sequences, id).toEqual([...sequences].sort((a, b) => a - b));
        expect(new Set(sequences).size, id).toBe(10);
        expect([...(acceptedSequences.get(id) ?? [])].sort((a, b) => a - b), id).toEqual(sequences);
        for (const seen of readVersions.filter((entry) => entry.id === id)) {
          expect(seen.version === 0 || sequences.includes(seen.version), `${id} version ${String(seen.version)}`).toBe(true);
        }
      }
    });
  }, 60_000);
});
