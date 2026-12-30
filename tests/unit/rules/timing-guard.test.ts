import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const importsTiming = /from\s+['"](?:\.\.\/)+support\/timing\.ts['"]/;

function testFiles(dir: string): string[] {
  return readdirSync(dir).sort().flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return testFiles(path);
    return path.endsWith('.test.ts') ? [path] : [];
  });
}

function unguarded(files: Readonly<Record<string, string>>): string[] {
  return Object.entries(files)
    .filter(([, text]) => text.includes('performance.now(') && !importsTiming.test(text))
    .map(([file]) => file);
}

function integrationFiles(): Record<string, string> {
  const folder = join(root, 'tests/integration');
  return Object.fromEntries(testFiles(folder).map((path) => [relative(root, path).split(sep).join('/'), readFileSync(path, 'utf8')]));
}

describe('a timing test is behind the timing switch (spec 012, R2)', () => {
  test('the rule bites: a file that times with performance.now() and does not import support/timing.ts is reported by name', () => {
    expect(
      unguarded({
        'tests/integration/x/slow.test.ts': "const start = performance.now();\nexpect(performance.now() - start).toBeLessThan(50);\n",
        'tests/integration/x/guarded.test.ts': "import { timingOff } from '../../support/timing.ts';\nconst start = performance.now();\n",
        'tests/integration/x/untimed.test.ts': "expect(1).toBe(1);\n",
      }),
    ).toEqual(['tests/integration/x/slow.test.ts']);
  });

  test('every integration test file that calls performance.now() imports support/timing.ts', () => {
    expect(unguarded(integrationFiles())).toEqual([]);
  });
});
