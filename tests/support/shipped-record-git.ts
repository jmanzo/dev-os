import { execFileSync } from 'node:child_process';
import { isAcceptedRemoval } from '../../src/core/events/shipped-record.ts';
import type { ShippedRecord } from '../../src/core/events/shipped-record.ts';

export function recordOnMain(cwd: string): ShippedRecord | undefined {
  try {
    const text = execFileSync('git', ['show', 'main:src/core/events/shipped-event-types.json'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return JSON.parse(text) as ShippedRecord;
  } catch {
    return undefined;
  }
}

export function checkRecordGrows(mainRecord: ShippedRecord | undefined, workingRecord: ShippedRecord): string[] {
  if (!mainRecord) return [];
  const problems: string[] = [];
  for (const [name, onMain] of Object.entries(mainRecord)) {
    const working = workingRecord[name];
    if (!working) {
      problems.push(name);
      continue;
    }
    if (onMain.subjectKinds.some((kind) => !working.subjectKinds.includes(kind) && !isAcceptedRemoval(name, kind))) problems.push(name);
    for (const [fieldName, field] of Object.entries(onMain.fields)) {
      const current = working.fields[fieldName];
      if (current?.kind !== field.kind || current.optional !== field.optional) problems.push(`${name}.${fieldName}`);
    }
  }
  return problems;
}
