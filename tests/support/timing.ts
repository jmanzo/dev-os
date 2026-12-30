import { expect } from 'vitest';

// `pnpm check --no-timing` sets DEVOS_TIMING=off for every stage (spec 012, R2).
// Time limits then hold only on the Mac, where the full check runs.
export const timingOff: boolean = process.env['DEVOS_TIMING'] === 'off';

export function expectFasterThan(elapsedMs: number, limitMs: number): void {
  if (!timingOff) expect(elapsedMs).toBeLessThan(limitMs);
}
