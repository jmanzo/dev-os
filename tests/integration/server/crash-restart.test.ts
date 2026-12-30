import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { callOperation, noteWrite, readNotes } from '../../support/http-calls.ts';
import { killOwnerProcesses, startOwnerProcess } from '../../support/owner-process.ts';

let dataDir: string;
const repetitions = 10;

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'devos-test-'));
});

afterEach(() => {
  killOwnerProcesses();
  rmSync(dataDir, { recursive: true, force: true });
});

describe('a stop or a crash loses nothing that was accepted (US1-3, US1-4)', () => {
  test('after a normal stop a new owner serves what was written', async () => {
    const owner = await startOwnerProcess({ dataDir, testTypes: true });
    const written = await callOperation(owner.port, 'append_events', noteWrite('eng-001', 0, 'k-stop-1', ['before stop']));
    expect(written.result.status).toBe('accepted');
    expect(await owner.stop()).toBe(0);
    const next = await startOwnerProcess({ dataDir, testTypes: true });
    expect(await readNotes(next.port, 'eng-001')).toEqual(['before stop']);
  });

  test('SIGINT stops the owner the same way and exits 0', async () => {
    const owner = await startOwnerProcess({ dataDir, testTypes: true });
    await callOperation(owner.port, 'append_events', noteWrite('eng-001', 0, 'k-int-1', ['before interrupt']));
    process.kill(owner.pid, 'SIGINT');
    expect(await owner.exited).toBe(0);
    const next = await startOwnerProcess({ dataDir, testTypes: true });
    expect(await readNotes(next.port, 'eng-001')).toEqual(['before interrupt']);
  });

  test('after kill -9 a new owner starts with no cleanup and serves all 20 events', async () => {
    const owner = await startOwnerProcess({ dataDir, testTypes: true });
    let version = 0;
    for (let index = 1; index <= 20; index += 1) {
      const { result } = await callOperation(
        owner.port,
        'append_events',
        noteWrite('eng-001', version, `k-kill-${String(index)}`, [`n-${String(index)}`]),
      );
      if (result.status !== 'accepted' || !('version' in result)) throw new Error(JSON.stringify(result));
      version = result.version;
    }
    await owner.kill();
    const next = await startOwnerProcess({ dataDir, testTypes: true });
    expect(await readNotes(next.port, 'eng-001')).toHaveLength(20);
  });

  test.each(Array.from({ length: repetitions }, (_, index) => index + 1))(
    'kill -9 during 1,000 writes loses no accepted write (SC-007), repetition %i',
    async () => {
      const owner = await startOwnerProcess({ dataDir, testTypes: true });
      const killAfter = 100 + Math.floor(Math.random() * 801);
      const accepted: string[] = [];
      let version = 0;
      let killing: Promise<void> | undefined;
      let inFlight: string | undefined;
      for (let index = 1; index <= 1000; index += 1) {
        const note = `n-${String(index)}`;
        if (accepted.length === killAfter) {
          killing = owner.kill();
          inFlight = note;
        }
        try {
          const { result } = await callOperation(
            owner.port,
            'append_events',
            noteWrite('eng-crash', version, `k-crash-${String(index)}`, [note]),
          );
          if (result.status !== 'accepted' || !('version' in result)) break;
          accepted.push(note);
          version = result.version;
        } catch {
          break;
        }
      }
      await killing;
      const next = await startOwnerProcess({ dataDir, testTypes: true });
      const stored = await readNotes(next.port, 'eng-crash');
      expect(stored.slice(0, accepted.length)).toEqual(accepted);
      const extra = stored.slice(accepted.length);
      expect(extra.length).toBeLessThanOrEqual(1);
      if (extra[0] !== undefined) expect(extra[0]).toBe(inFlight);
      await next.stop();
    },
    60_000,
  );

  test('SIGTERM during a stream of writes stores every accepted write whole (FR-027)', async () => {
    const owner = await startOwnerProcess({ dataDir, testTypes: true });
    const chains = Array.from({ length: 5 }, (_, chain) => `eng-term-${String(chain)}`);
    const accepted = new Map<string, number>(chains.map((id) => [id, 0]));
    let stopping = false;
    const run = async (subjectId: string): Promise<void> => {
      let version = 0;
      for (let round = 1; round <= 500 && !stopping; round += 1) {
        try {
          const { result } = await callOperation(
            owner.port,
            'append_events',
            noteWrite(subjectId, version, `k-${subjectId}-${String(round)}`, ['a', 'b', 'c']),
          );
          if (result.status !== 'accepted' || !('version' in result)) return;
          version = result.version;
          accepted.set(subjectId, (accepted.get(subjectId) ?? 0) + 1);
        } catch {
          return;
        }
      }
    };
    const streams = chains.map(run);
    await new Promise((resolve) => setTimeout(resolve, 150));
    stopping = true;
    expect(await owner.stop()).toBe(0);
    await Promise.all(streams);
    const next = await startOwnerProcess({ dataDir, testTypes: true });
    for (const subjectId of chains) {
      const stored = await readNotes(next.port, subjectId);
      expect(stored.length % 3, subjectId).toBe(0);
      expect(stored.length / 3, subjectId).toBeGreaterThanOrEqual(accepted.get(subjectId) ?? 0);
    }
  });
});
