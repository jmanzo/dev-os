import { performance } from 'node:perf_hooks';
import { describe, expect } from 'vitest';
import type { AppendResult } from '../../../src/core/events/event-store.ts';
import { test, write } from '../../support/event-store-fixture.ts';
import { timingOff } from '../../support/timing.ts';

const subject = { kind: 'engagement' as const, id: 'eng-budget' };
const noted = (note: string): { type: string; data: Record<string, unknown> } => ({
  type: 'test_noted',
  data: { note },
});

function accepted(result: AppendResult): { version: number } {
  if (result.status !== 'accepted') throw new Error(`expected accepted, got ${JSON.stringify(result)}`);
  return result;
}

describe('with 10,000 events on one subject, every write is fast (SC-006)', () => {
  test.skipIf(timingOff)('the slowest of 60 writes takes under 50 ms', ({ eventStore }) => {
    const { store } = eventStore;
    let version = 0;
    for (let batch = 0; batch < 100; batch += 1) {
      const events = Array.from({ length: 100 }, (_, n) => noted(`evento ${String(batch * 100 + n)}`));
      version = accepted(store.append(write(subject, version, `k-budget-seed-${String(batch)}`, events))).version;
    }
    const first = store.read(subject).events.slice(0, 10).map((event) => event.sequence);
    version = accepted(
      store.append(
        write(
          subject,
          version,
          'k-budget-voids',
          first.map((sequence) => ({ type: 'event_voided', data: { reason: 'prueba' }, voids: sequence })),
        ),
      ),
    ).version;

    const timings: number[] = [];
    const time = (run: () => AppendResult, status: string): void => {
      const start = performance.now();
      const result = run();
      timings.push(performance.now() - start);
      expect(result.status).toBe(status);
    };

    for (let n = 0; n < 20; n += 1) {
      const cited = version;
      time(() => {
        const result = store.append(write(subject, cited, `k-budget-ok-${String(n)}`, [noted(`nuevo ${String(n)}`)]));
        if (result.status === 'accepted') version = result.version;
        return result;
      }, 'accepted');
    }
    for (let n = 0; n < 20; n += 1) {
      time(() => store.append(write(subject, version - 5, `k-budget-stale-${String(n)}`, [noted('tarde')])), 'rejected');
    }
    for (let n = 0; n < 10; n += 1) {
      time(() => store.append(write(subject, version, 'k-budget-voids', [noted('otro')])), 'rejected');
    }
    for (let n = 0; n < 10; n += 1) {
      const target = first[n] ?? 0;
      time(
        () =>
          store.append(
            write(subject, version, `k-budget-void-again-${String(n)}`, [
              { type: 'event_voided', data: { reason: 'otra vez' }, voids: target },
            ]),
          ),
        'rejected',
      );
    }

    expect(timings).toHaveLength(60);
    expect(Math.max(...timings)).toBeLessThan(50);
  });
});
