import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import type { Field } from '../../../src/core/events/event-type.ts';
import type { ShippedRecord } from '../../../src/core/events/shipped-record.ts';
import { recordOnMain } from '../../support/shipped-record-git.ts';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const newFields = ['task_added.estimate', 'task_changed.estimate'];
const newTypes = [
  'spend_added',
  'payment_added',
  'contract_date_set',
  'website_set',
  'do_not_contact_set',
  'lead_added',
  'touch_added',
  'follow_up_set',
  'lead_contact_changed',
  'lead_note_added',
  'lead_note_retired',
  'lead_converted',
  'lead_dropped',
  'lead_created_in_error',
  'document_changed',
];
const widenedKinds: Readonly<Record<string, readonly string[]>> = { event_voided: ['source'] };
const estimate: Field = { kind: 'integer', optional: true, min: 5, max: 480 };

function unexpectedDifferences(onMain: ShippedRecord, working: ShippedRecord): string[] {
  const problems: string[] = [];
  for (const name of new Set([...Object.keys(onMain), ...Object.keys(working)])) {
    const before = onMain[name];
    const after = working[name];
    if (!before && after && newTypes.includes(name)) continue;
    if (!before || !after) {
      problems.push(name);
      continue;
    }
    const added = after.subjectKinds.filter((kind) => !before.subjectKinds.includes(kind));
    const kept = before.subjectKinds.every((kind) => after.subjectKinds.includes(kind));
    if (!kept || added.some((kind) => !(widenedKinds[name] ?? []).includes(kind))) problems.push(`${name}.subjectKinds`);
    for (const field of new Set([...Object.keys(before.fields), ...Object.keys(after.fields)])) {
      if (JSON.stringify(before.fields[field]) === JSON.stringify(after.fields[field])) continue;
      if (!before.fields[field] && newFields.includes(`${name}.${field}`)) continue;
      problems.push(`${name}.fields.${field}`);
    }
  }
  return problems;
}

describe('the record differs from main only by spec 006, 009, 010 and 015 additions (FR-009, FR-010)', () => {
  const onMain = recordOnMain(root);
  const working = JSON.parse(readFileSync(join(root, 'src/core/events/shipped-event-types.json'), 'utf8')) as ShippedRecord;

  test('the rule bites: a changed bound is reported by path', () => {
    const base: ShippedRecord = { task_added: { subjectKinds: ['engagement'], fields: {} } };
    const changed: ShippedRecord = { task_added: { subjectKinds: ['engagement'], fields: { estimate: { ...estimate, min: 10 } } } };
    expect(unexpectedDifferences(base, changed)).toEqual([]);
    const seeded: ShippedRecord = { task_added: { subjectKinds: ['engagement'], fields: { estimate: { kind: 'integer', optional: true, min: 10, max: 480 } }, } };
    const recordedBefore: ShippedRecord = { task_added: { subjectKinds: ['engagement'], fields: { estimate } } };
    expect(unexpectedDifferences(recordedBefore, seeded)).toEqual(['task_added.fields.estimate']);
  });

  test.runIf(onMain !== undefined)('the working record against main', () => {
    const added = (name: string) => working[name]?.fields.estimate;
    expect(added('task_added')).toEqual(estimate);
    expect(added('task_changed')).toEqual({ ...estimate, nullable: true });
    expect(unexpectedDifferences(onMain ?? {}, working)).toEqual([]);
  });
});
