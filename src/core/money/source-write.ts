import type Database from 'better-sqlite3';
import { eventsOf } from '../crm/lookups.ts';
import { checkLimits, checkVocabulary, fieldPath, invalid, isAfterToday, normalizeEvent } from '../crm/rules.ts';
import type { Context } from '../crm/rules.ts';
import type { Invalid, Rejection } from '../events/domain.ts';
import type { StoredEvent } from '../events/event-store.ts';
import type { NewEvent } from '../events/validate-write.ts';
import { sourceSlug } from './source.ts';

export type SpendInEffect = { sequence: number; date: string; amountCents: number; source: string; description: string };

export function sourceState(events: readonly StoredEvent[]): SpendInEffect[] {
  return events
    .filter((event) => event.type === 'spend_added' && event.voidedBy === null)
    .map((event) => ({
      sequence: event.sequence,
      date: event.data.date as string,
      amountCents: event.data.amountCents as number,
      source: event.data.source as string,
      description: event.data.description as string,
    }));
}

function checkSpend(event: NewEvent, context: Context, spends: readonly SpendInEffect[]): Invalid | undefined {
  const limited = checkLimits(event, context);
  if (limited) return limited;
  const { date, source } = event.data;
  if (isAfterToday(date, context)) return invalid(fieldPath(context, 'date'), 'in_future');
  if (typeof source !== 'string') return undefined;
  const slug = sourceSlug(source);
  if (slug === '') return invalid(fieldPath(context, 'source'), 'empty');
  if (slug !== context.write.subject.id) return invalid(fieldPath(context, 'source'), 'other_source');
  if (spends.some((spend) => spend.source !== source)) return invalid(fieldPath(context, 'source'), 'other_source');
  return checkVocabulary(event, context);
}

export function applySourceWrite(
  write: Context['write'],
  db: Database.Database,
  firstSequence: number,
  now: Date,
  timeZone: string,
): { ok: true; events: NewEvent[] } | Rejection {
  let spends = sourceState(eventsOf(db, write.subject));
  const written: StoredEvent[] = [];
  const voided: number[] = [];
  const events: NewEvent[] = [];
  for (const [index, sent] of write.events.entries()) {
    if (sent.voids !== undefined) {
      voided.push(sent.voids);
      spends = spends.filter((spend) => spend.sequence !== sent.voids);
      events.push(sent);
      continue;
    }
    const event = normalizeEvent(sent);
    const context: Context = { db, write, index, written, voided, now, timeZone };
    const problem = checkSpend(event, context, spends);
    if (problem) return problem;
    const sequence = firstSequence + index;
    written.push({ sequence, subject: write.subject, type: event.type, data: event.data, storedAt: now.toISOString(), voids: null, voidedBy: null });
    spends = [...spends, ...sourceState(written.slice(-1))];
    events.push(event);
  }
  return { ok: true, events };
}
