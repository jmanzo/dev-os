import { readFileSync } from 'node:fs';

const termLine = /^\*\*(.+?)\*\*:(.*)$/;
const plainValue = /^[a-z][a-z0-9_]*$/;

export function readDomainNames(glossaryPath: string): ReadonlySet<string> {
  const names = new Set<string>();
  let inDefinition = false;
  for (const line of readFileSync(glossaryPath, 'utf8').split('\n')) {
    const term = termLine.exec(line);
    if (term) {
      names.add((term[1] ?? '').toLowerCase().replace(/[\s-]+/g, '_'));
      inDefinition = true;
      addValues(term[2] ?? '', names);
    } else if (line.startsWith('#')) {
      inDefinition = false;
    } else if (inDefinition) {
      addValues(line, names);
    }
  }
  return names;
}

function addValues(text: string, names: Set<string>): void {
  for (const match of text.matchAll(/`([^`]+)`/g)) {
    const value = match[1] ?? '';
    if (plainValue.test(value)) names.add(value);
  }
}
