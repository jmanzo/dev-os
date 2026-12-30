import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const folders: string[] = [];

// Built from parts, so this file passes its own rule. The name may stay only in the copyright line of the license.
const ownerName = new RegExp(['j', 'ean'].join(''), 'i');
const license = 'LICENSE';

type Hit = { file: string; line: number };

function hitsIn(base: string, files: readonly string[]): Hit[] {
  return files.flatMap((file) => {
    const inPath: Hit[] = ownerName.test(file) ? [{ file, line: 0 }] : [];
    let text: string;
    try {
      text = readFileSync(join(base, file), 'utf8');
    } catch {
      return inPath;
    }
    return [...inPath, ...text
      .split('\n')
      .map((line, index) => ({ line, number: index + 1 }))
      .filter(({ line }) => ownerName.test(file === license ? line.replace(/Copyright \(c\) \d{4} .*$/, '') : line))
      .map(({ number }) => ({ file, line: number }))];
  });
}

function trackedFiles(base: string): string[] {
  return execFileSync('git', ['ls-files'], { cwd: base, encoding: 'utf8' }).split('\n').filter(Boolean);
}

function seeded(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'devos-unit-'));
  folders.push(dir);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("the owner's name stays out of the repository (spec 022, FR-004)", () => {
  test('the rule bites: the name is reported in any case, in text and in a path, and the license keeps only its copyright line', () => {
    const name = ['J', 'ean'].join('');
    const dir = seeded({
      'docs/a.md': `Written for ${name}.\nClean line.\n`,
      'docs/b.md': `Ask ${name.toUpperCase()} first.\n`,
      [`skills/${name.toLowerCase()}.md`]: 'Clean.\n',
      LICENSE: `MIT License\n\nCopyright (c) 2026 ${name} Owner\n\nThe owner shares it.\n`,
    });
    expect(hitsIn(dir, ['docs/a.md', 'docs/b.md', `skills/${name.toLowerCase()}.md`, 'LICENSE'])).toEqual([
      { file: 'docs/a.md', line: 1 },
      { file: 'docs/b.md', line: 1 },
      { file: `skills/${name.toLowerCase()}.md`, line: 0 },
    ]);
  });

  test('the rule bites: a name inside the license outside its copyright line is reported', () => {
    const dir = seeded({ LICENSE: `Copyright (c) 2026 Someone\n\nAsk ${['J', 'ean'].join('')} first.\n` });
    expect(hitsIn(dir, ['LICENSE'])).toEqual([{ file: 'LICENSE', line: 3 }]);
  });

  test('no tracked file holds the name, except the copyright line of the license', () => {
    expect(hitsIn(root, trackedFiles(root))).toEqual([]);
  });
});
