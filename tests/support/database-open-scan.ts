import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const allowedAll = ['src/core/db/open-database.ts'];
const allowedOwned = ['src/server/owner.ts', 'src/cli/restore.ts'];
const opens = /\b(new\s+Database|openDatabase|openOwnedDatabase)\(/g;

function typescriptFiles(dir: string): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return [];
  }
  return entries.sort().flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return typescriptFiles(path);
    return path.endsWith('.ts') ? [path] : [];
  });
}

export function scanForDatabaseOpens(root: string): string[] {
  const found: { file: string; line: number }[] = [];
  for (const folder of ['src', 'tooling']) {
    for (const path of typescriptFiles(join(root, folder))) {
      const file = relative(root, path).split(sep).join('/');
      if (allowedAll.includes(file)) continue;
      const text = readFileSync(path, 'utf8');
      for (const match of text.matchAll(opens)) {
        if (match[1] === 'openOwnedDatabase' && allowedOwned.includes(file)) continue;
        found.push({ file, line: text.slice(0, match.index).split('\n').length });
      }
    }
  }
  return found
    .sort((a, b) => (a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1))
    .map((item) => `${item.file}:${String(item.line)}`);
}
