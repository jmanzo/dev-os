import type Database from 'better-sqlite3';
import type { AppendResult, StoredEvent } from './event-store.ts';
import type { SubjectKind } from './subject.ts';
import type { NewEvent, Write } from './validate-write.ts';

export type Rejection = Extract<AppendResult, { status: 'rejected' }>;
export type Invalid = Extract<AppendResult, { reason: 'invalid' }>;

export type Domain = {
  creationKind(type: string): SubjectKind | undefined;
  isRetired?(type: string): boolean;
  idPrefix(kind: SubjectKind): string | undefined;
  checkSubject(write: Write, db: Database.Database): Rejection | undefined;
  apply(
    write: Write & { subject: { id: string } },
    db: Database.Database,
    firstSequence: number,
    now: Date,
  ): { ok: true; events: NewEvent[] } | Rejection;
  project(events: StoredEvent[], db: Database.Database): void;
};

export function invalidResult(field: string, rule: string, extra: Partial<Invalid> = {}): Invalid {
  return { status: 'rejected', reason: 'invalid', field, rule, ...extra };
}
