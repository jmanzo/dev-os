import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const entryPoint = /(['"])(?:src\/cli\/main\.ts|src\/server\/main\.ts|tests\/support\/owner-main\.ts)\1/;

function typescriptFiles(dir: string): string[] {
  return readdirSync(dir).sort().flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return typescriptFiles(path);
    return path.endsWith('.ts') ? [path] : [];
  });
}

function leaks(files: Readonly<Record<string, string>>): string[] {
  return Object.entries(files)
    .filter(([path, text]) => {
      const spawnsWithShell = entryPoint.test(text) && !text.includes('childEnv(');
      const copiesShell = path.startsWith('tests/support/') && path !== 'tests/support/child-env.ts' && text.includes('...process.env');
      return spawnsWithShell || copiesShell;
    })
    .map(([path]) => path)
    .sort();
}

function testTree(): Record<string, string> {
  const folder = join(root, 'tests');
  return Object.fromEntries(typescriptFiles(folder).map((path) => [relative(root, path).split(sep).join('/'), readFileSync(path, 'utf8')]));
}

describe('a DevOS process a test starts gets its environment from childEnv (spec 013, R5)', () => {
  test('the rule bites: a spawn without childEnv and a support file that copies process.env are reported by name', () => {
    expect(
      leaks({
        'tests/integration/x/bare.test.ts': "spawn(process.execPath, ['src/cli/main.ts'], { env: process.env });\n",
        'tests/integration/x/guarded.test.ts': "spawn(process.execPath, [\"src/server/main.ts\"], { env: childEnv({}) });\n",
        'tests/integration/x/import.test.ts': "import { main } from '../../../src/cli/main.ts';\n",
        'tests/support/copier.ts': 'const env = { ...process.env, A: "1" };\n',
        'tests/support/child-env.ts': 'return { ...process.env };\n',
      }),
    ).toEqual(['tests/integration/x/bare.test.ts', 'tests/support/copier.ts']);
  });

  test('no file under tests/ starts a DevOS process with the shell environment', () => {
    expect(leaks(testTree())).toEqual([]);
  });
});
