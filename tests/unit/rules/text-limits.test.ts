import { describe, expect, test } from 'vitest';
import type { EventType } from '../../../src/core/events/event-type.ts';
import { shippedEventTypes } from '../../../src/core/events/shipped-event-types.ts';
import { textLimits } from '../../../src/core/work/limits.ts';

const workTypes = [
  'task_added',
  'task_changed',
  'task_closed',
  'task_dropped',
  'note_added',
  'note_retired',
  'log_entry_added',
  'document_added',
  'document_changed',
  'channel_checked',
  'access_hint_set',
];
const idFields = ['taskId', 'noteId', 'channelId', 'waitingOn', 'noteKind', 'documentId'];
const fr024: Record<string, number> = {
  'note_added.text': 280,
  'log_entry_added.text': 600,
  'task_added.title': 120,
  'task_changed.title': 120,
  'document_added.title': 120,
  'document_changed.title': 120,
  'channel_added.accessHint': 120,
  'access_hint_set.accessHint': 120,
  'engagement_created.folder': 500,
  'engagement_changed.folder': 500,
  'document_added.path': 500,
  'spend_added.source': 60,
  'spend_added.description': 120,
  'website_set.website': 200,
};

function limitIssues(registry: readonly EventType[], limits: typeof textLimits): string[] {
  const issues: string[] = [];
  for (const [typeName, fields] of Object.entries(limits)) {
    for (const field of Object.keys(fields)) {
      if (registry.find((type) => type.name === typeName)?.fields[field]?.kind !== 'text') issues.push(`${typeName}.${field}`);
    }
  }
  for (const type of registry.filter((candidate) => workTypes.includes(candidate.name))) {
    for (const [field, shape] of Object.entries(type.fields)) {
      if (shape.kind !== 'text' || idFields.includes(field)) continue;
      if (limits[type.name]?.[field] === undefined) issues.push(`${type.name}.${field}`);
    }
  }
  return issues;
}

describe('every limited field is registered and every free-text work field is limited (R7)', () => {
  test('the rule bites: an unlimited free-text field is reported', () => {
    const seeded = shippedEventTypes.map(
      (type): EventType => (type.name === 'task_added' ? { ...type, fields: { ...type.fields, summary: { kind: 'text', optional: true } } } : type),
    );
    expect(limitIssues(seeded, textLimits)).toEqual(['task_added.summary']);
  });

  test('the 11 work types are registered', () => {
    expect(workTypes.filter((name) => !shippedEventTypes.some((type) => type.name === name))).toEqual([]);
  });

  test('the real registry and limits report nothing', () => {
    expect(limitIssues(shippedEventTypes, textLimits)).toEqual([]);
  });

  test('the limits are FR-024\'s', () => {
    const flat = Object.fromEntries(Object.entries(textLimits).flatMap(([type, fields]) => Object.entries(fields).map(([field, limit]) => [`${type}.${field}`, limit])));
    expect(flat).toEqual(fr024);
  });
});
