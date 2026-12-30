import type { SubjectKind } from './subject.ts';

export type FieldKind = 'text' | 'integer' | 'boolean' | 'timestamp' | 'date';
export type Field = { kind: FieldKind; optional: boolean; nullable?: true; min?: number; max?: number };
export type EventType = {
  name: string;
  subjectKinds: readonly SubjectKind[];
  fields: Readonly<Record<string, Field>>;
};
export type DataRule = 'not_object' | 'missing' | 'wrong_kind' | 'not_defined' | 'too_large' | `out_of_range: ${string}`;
export type DataCheck = { ok: true } | { ok: false; field: string; rule: DataRule };

export const maxDataBytes = 262_144;

const timestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

function isValidTimestamp(value: string): boolean {
  if (!timestampPattern.test(value)) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.toISOString() === value;
}

const datePattern = /^\d{4}-\d{2}-\d{2}$/;

export function isValidDate(value: string): boolean {
  if (!datePattern.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function matchesKind(kind: FieldKind, value: unknown): boolean {
  switch (kind) {
    case 'text':
      return typeof value === 'string';
    case 'integer':
      return Number.isSafeInteger(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'timestamp':
      return typeof value === 'string' && isValidTimestamp(value);
    case 'date':
      return typeof value === 'string' && isValidDate(value);
  }
}

export function assertRegistry(registry: readonly EventType[]): void {
  for (const type of registry) {
    for (const [name, field] of Object.entries(type.fields)) {
      const ranged = field.min !== undefined || field.max !== undefined;
      if (!ranged) continue;
      if (field.kind !== 'integer' || field.min === undefined || field.max === undefined) {
        throw new Error(`${type.name}.${name}: min and max are allowed only together, on an integer field`);
      }
    }
  }
}

export function validateData(type: EventType, data: unknown): DataCheck {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return { ok: false, field: '', rule: 'not_object' };
  }
  const record = data as Record<string, unknown>;
  for (const name of Object.keys(record)) {
    if (!Object.hasOwn(type.fields, name)) return { ok: false, field: name, rule: 'not_defined' };
  }
  for (const [name, field] of Object.entries(type.fields)) {
    if (!Object.hasOwn(record, name)) {
      if (!field.optional) return { ok: false, field: name, rule: 'missing' };
      continue;
    }
    if (record[name] === null && field.nullable === true) continue;
    if (field.min !== undefined && field.max !== undefined) {
      const value = record[name];
      if (!Number.isSafeInteger(value) || (value as number) < field.min || (value as number) > field.max) {
        return { ok: false, field: name, rule: `out_of_range: ${String(field.min)}-${String(field.max)}` };
      }
      continue;
    }
    if (!matchesKind(field.kind, record[name])) return { ok: false, field: name, rule: 'wrong_kind' };
  }
  if (Buffer.byteLength(JSON.stringify(data)) > maxDataBytes) {
    return { ok: false, field: '', rule: 'too_large' };
  }
  return { ok: true };
}
