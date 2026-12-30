import type { EventType, Field } from './event-type.ts';

export type ShippedRecord = Record<string, { subjectKinds: string[]; fields: Record<string, Field> }>;
export type RecordIssue = { kind: 'breaking' | 'unrecorded'; message: string };

export const acceptedRemovals: readonly { type: string; subjectKind: string; adr: string }[] = [{ type: 'event_voided', subjectKind: 'agent', adr: '0013' }];

export function isAcceptedRemoval(type: string, subjectKind: string): boolean {
  return acceptedRemovals.some((removal) => removal.type === type && removal.subjectKind === subjectKind);
}

export function recordIssues(registry: readonly EventType[], record: ShippedRecord): RecordIssue[] {
  const issues: RecordIssue[] = [];
  const breaking = (message: string): void => {
    issues.push({ kind: 'breaking', message });
  };
  const unrecorded = (message: string): void => {
    issues.push({ kind: 'unrecorded', message });
  };

  for (const [name, recorded] of Object.entries(record)) {
    const type = registry.find((candidate) => candidate.name === name);
    if (!type) {
      breaking(`${name}: recorded but no longer registered`);
      continue;
    }
    const kinds: readonly string[] = type.subjectKinds;
    const gone = recorded.subjectKinds.filter((kind) => !kinds.includes(kind) && !isAcceptedRemoval(name, kind));
    if (gone.length > 0) breaking(`${name}: recorded subject kinds no longer allowed: ${gone.join(', ')}`);
    for (const [fieldName, field] of Object.entries(recorded.fields)) {
      const current = type.fields[fieldName];
      if (!current) breaking(`${name}.${fieldName}: recorded field is gone`);
      else if (
        current.kind !== field.kind ||
        current.optional !== field.optional ||
        (current.nullable === true) !== (field.nullable === true) ||
        current.min !== field.min ||
        current.max !== field.max
      ) {
        breaking(`${name}.${fieldName}: recorded kind, optional, nullable, min or max changed`);
      }
    }
    for (const [fieldName, field] of Object.entries(type.fields)) {
      if (Object.hasOwn(recorded.fields, fieldName)) continue;
      if (field.optional) unrecorded(`${name}.${fieldName}: unrecorded field`);
      else breaking(`${name}.${fieldName}: a field added to a recorded type must be optional`);
    }
    const added = type.subjectKinds.filter((kind) => !recorded.subjectKinds.includes(kind));
    if (added.length > 0) unrecorded(`${name}: unrecorded subject kinds: ${added.join(', ')}`);
  }

  for (const type of registry) {
    if (!Object.hasOwn(record, type.name)) unrecorded(`${type.name}: unrecorded type`);
  }
  return issues;
}

export function compareWithRecord(registry: readonly EventType[], record: ShippedRecord): string[] {
  return recordIssues(registry, record).map((issue) => issue.message);
}

export function canonicalRecord(registry: readonly EventType[]): ShippedRecord {
  const record: ShippedRecord = {};
  for (const type of [...registry].sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const fields: Record<string, Field> = {};
    for (const name of Object.keys(type.fields).sort()) {
      const field = type.fields[name];
      if (field) {
        fields[name] = {
          kind: field.kind,
          optional: field.optional,
          ...(field.nullable === true ? { nullable: true as const } : {}),
          ...(field.min !== undefined && field.max !== undefined ? { min: field.min, max: field.max } : {}),
        };
      }
    }
    record[type.name] = { subjectKinds: [...type.subjectKinds].sort(), fields };
  }
  return record;
}
