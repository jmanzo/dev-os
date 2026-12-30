import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

const root = fileURLToPath(new URL('../..', import.meta.url));

test('the fast check finishes in under 12 seconds (SC-003)', { retry: 1 }, () => {
  const started = performance.now();
  const result = spawnSync(process.execPath, ['tooling/check.ts', '--fast'], {
    cwd: root,
    stdio: 'ignore',
  });
  const elapsed = performance.now() - started;
  expect(result.status).toBe(0);
  expect(elapsed).toBeLessThan(12_000);
});
