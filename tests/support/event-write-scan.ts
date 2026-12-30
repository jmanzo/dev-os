import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { infrastructureTables } from './infrastructure-tables.ts';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const eventWritePath = 'src/core/events/event-store.ts';
const crmWritePath = 'src/core/crm/project.ts';
const workWritePath = 'src/core/work/project.ts';
const workTables = ['task', 'note', 'document'];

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

export function domainTables(): string[] {
  const migrations = join(repoRoot, 'migrations');
  const names: string[] = [];
  for (const fileName of readdirSync(migrations).filter((name) => name.endsWith('.sql')).sort()) {
    const sql = readFileSync(join(migrations, fileName), 'utf8');
    for (const match of sql.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?"?(\w+)"?|ALTER\s+TABLE\s+"?(\w+)"?\s+RENAME\s+TO\s+"?(\w+)"?/gi)) {
      const [, created, from, to] = match;
      if (created !== undefined) names.push(created);
      else if (from !== undefined && to !== undefined) names.splice(names.indexOf(from), 1, ...(names.includes(to) ? [] : [to]));
    }
  }
  return names.filter((name) => !infrastructureTables.includes(name));
}

function allowedInsertFile(table: string): string {
  if (table === 'event') return eventWritePath;
  return workTables.includes(table) ? workWritePath : crmWritePath;
}

export function scanForDomainWrites(root: string, tables: readonly string[] = domainTables()): string[] {
  const found: { file: string; line: number }[] = [];
  const patterns = tables.map((table) => ({
    table,
    insert: new RegExp(String.raw`\bINSERT\s+(?:OR\s+\w+\s+)?INTO\s+"?${table}"?[\s(]`, 'gi'),
    edits: [
      new RegExp(String.raw`\bUPDATE\s+"?${table}"?\s+SET\b`, 'gi'),
      new RegExp(String.raw`\bDELETE\s+FROM\s+"?${table}"?(?![\w])`, 'gi'),
    ],
  }));
  for (const folder of ['src', 'tooling']) {
    for (const path of typescriptFiles(join(root, folder))) {
      const file = relative(root, path).split(sep).join('/');
      const text = readFileSync(path, 'utf8');
      for (const pattern of patterns) {
        const checks = file === allowedInsertFile(pattern.table) ? pattern.edits : [pattern.insert, ...pattern.edits];
        for (const check of checks) {
          for (const match of text.matchAll(check)) {
            found.push({ file, line: text.slice(0, match.index).split('\n').length });
          }
        }
      }
    }
  }
  return found
    .sort((a, b) => (a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1))
    .map((item) => `${item.file}:${String(item.line)}`);
}

export function scanDailyModules(root: string): string[] {
  const found: string[] = [];
  const dir = join(root, 'src/core/daily');
  for (const path of typescriptFiles(dir)) {
    const file = relative(root, path).split(sep).join('/');
    const lines = readFileSync(path, 'utf8').split('\n');
    for (const [index, line] of lines.entries()) {
      if (/\.(append|appendBatch)\(|\bappend(Batch)?\(|\bINSERT\b|event-store\.ts/.test(line)) found.push(`${file}:${String(index + 1)}`);
    }
  }
  return found;
}
