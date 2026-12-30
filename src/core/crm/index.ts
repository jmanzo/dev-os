import type { Domain } from '../events/domain.ts';
import { creationTypes, idPrefixes, isRecordKind } from './event-types.ts';
import { eventAt, stateOf } from './lookups.ts';
import { projectRows } from './project.ts';
import { applyWrite, invalid } from './rules.ts';
import { isRetiredType } from '../lead/event-types.ts';
import { applySourceWrite } from '../money/source-write.ts';

const notFound = invalid('subject.id', 'not_found');
const marked = invalid('subject.id', 'created_in_error');

export function createCrmDomain(timeZone: string): Domain {
  return {
    creationKind: (type) => creationTypes[type],
    isRetired: isRetiredType,
    idPrefix: (kind) => (isRecordKind(kind) ? idPrefixes[kind] : undefined),
    checkSubject(write, db) {
      const { kind, id } = write.subject;
      if (id === undefined || !isRecordKind(kind)) return undefined;
      const found = stateOf(db, kind, id);
      if (!found) return notFound;
      if (!found.state.createdInError) return undefined;
      const [only, ...rest] = write.events;
      if (rest.length > 0 || only?.voids === undefined) return marked;
      const target = eventAt(db, only.voids);
      const voidsTheMark =
        target?.type === 'created_in_error' && target.subject.kind === kind && target.subject.id === id && target.voidedBy === null;
      return voidsTheMark ? undefined : marked;
    },
    apply: (write, db, firstSequence, now) =>
      write.subject.kind === 'source' ? applySourceWrite(write, db, firstSequence, now, timeZone) : applyWrite(write, db, firstSequence, now, timeZone),
    project: projectRows,
  };
}

export const crmDomain = createCrmDomain('America/Bogota');
