import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { freezeFile } from '../../../src/cli/freeze.ts';

const folders: string[] = [];

function file(contents: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'devos-unit-'));
  folders.push(dir);
  const path = join(dir, 'bitacora.md');
  writeFileSync(path, contents);
  return path;
}

afterEach(() => {
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('freezeFile', () => {
  test('adds the banner as the first line and keeps the original bytes after it', () => {
    const original = '# Tienda - Bitácora\n\n## Ficha\n- Estado: Activo\n';
    const path = file(original);
    expect(freezeFile(path, '2026-12-05')).toBe('frozen');
    expect(readFileSync(path).equals(Buffer.concat([Buffer.from('CONGELADA 2026-12-05: la fuente es DevOS\n'), Buffer.from(original)]))).toBe(true);
  });

  test('leaves no write bit for anyone', () => {
    const path = file('x\n');
    chmodSync(path, 0o666);
    freezeFile(path, '2026-12-05');
    expect(statSync(path).mode & 0o222).toBe(0);
  });

  test('a second call changes nothing and says already', () => {
    const path = file('x\n');
    freezeFile(path, '2026-12-05');
    const bytes = readFileSync(path);
    const mode = statSync(path).mode;
    expect(freezeFile(path, '2026-12-06')).toBe('already');
    expect(readFileSync(path).equals(bytes)).toBe(true);
    expect(statSync(path).mode).toBe(mode);
  });

  test('a file whose first line is other text is frozen normally', () => {
    const path = file('CONGELADA por error\nresto\n');
    expect(freezeFile(path, '2026-12-05')).toBe('frozen');
    expect(readFileSync(path, 'utf8')).toBe('CONGELADA 2026-12-05: la fuente es DevOS\nCONGELADA por error\nresto\n');
  });
});
