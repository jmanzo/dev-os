import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { EventType } from '../src/core/events/event-type.ts';
import { shippedEventTypes } from '../src/core/events/shipped-event-types.ts';
import { canonicalRecord, recordIssues } from '../src/core/events/shipped-record.ts';
import type { ShippedRecord } from '../src/core/events/shipped-record.ts';

const recordPath = fileURLToPath(new URL('../src/core/events/shipped-event-types.json', import.meta.url));

export function recordEventTypes(
  registry: readonly EventType[],
  record: ShippedRecord,
): { record: ShippedRecord; errors: string[] } {
  const errors = recordIssues(registry, record)
    .filter((issue) => issue.kind === 'breaking')
    .map((issue) => issue.message);
  if (errors.length > 0) return { record, errors };
  return { record: canonicalRecord(registry), errors: [] };
}

if (import.meta.main) {
  let current: ShippedRecord = {};
  try {
    current = JSON.parse(readFileSync(recordPath, 'utf8')) as ShippedRecord;
  } catch {
    current = {};
  }
  const result = recordEventTypes(shippedEventTypes, current);
  if (result.errors.length > 0) {
    for (const error of result.errors) console.error(error);
    process.exit(1);
  }
  writeFileSync(recordPath, JSON.stringify(result.record, null, 2) + '\n');
}
