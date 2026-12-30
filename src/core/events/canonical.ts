import { createHash } from 'node:crypto';
import type { SubjectKind } from './subject.ts';

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(record)
        .sort()
        .map((key) => [key, sortKeys(record[key])]),
    );
  }
  return value;
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

export function writeFingerprint(write: {
  subject: { kind: SubjectKind; id?: string };
  version: number;
  events: { type: string; data: Record<string, unknown>; voids?: number }[];
}): string {
  const canonical = canonicalJson({
    subject: write.subject,
    version: write.version,
    events: write.events.map((event) => ({ type: event.type, data: event.data, voids: event.voids ?? null })),
  });
  return createHash('sha256').update(canonical).digest('hex');
}
