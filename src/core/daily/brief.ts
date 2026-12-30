import type Database from 'better-sqlite3';
import { contactState, engagementState, organizationState, versionOf } from '../crm/lookups.ts';
import { invalidResult } from '../events/domain.ts';
import type { Invalid } from '../events/domain.ts';
import { checkSubjectId } from '../events/subject.ts';
import { channelLine } from './blocks.ts';
import type { ChannelLine } from './blocks.ts';
import { calendarFor, dateIn } from './calendar.ts';
import { compact, toSecond } from './compact.ts';
import { compareByKey, followUpFrom, levelOf } from './day-list.ts';
import { shortenBrief } from './shorten.ts';

export type BriefResult = {
  status: 'ok';
  today: string;
  engagementId: string;
  version: number;
  name: string;
  shortened?: true;
  openTasks: unknown[];
  contacts: unknown[];
  notesInForce: unknown[];
  logEntries: unknown[];
  logEntriesLeftOut?: number;
  documents?: unknown[];
  documentsLeftOut?: number;
};

export type BriefContext = { now: () => Date; timeZone: string };

const logLimit = 10;
const documentLimit = 20;

export function engagementBrief(db: Database.Database, input: unknown, context: BriefContext): BriefResult | Invalid {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return invalidResult('input', 'not_object');
  const record = input as Record<string, unknown>;
  const extra = Object.keys(record).find((key) => key !== 'engagementId');
  if (extra !== undefined) return invalidResult(extra, 'not_defined');
  const id = record.engagementId;
  if (id === undefined) return invalidResult('engagementId', 'missing');
  if (!checkSubjectId(id)) return invalidResult('engagementId', 'wrong_kind');
  const state = engagementState(db, id);
  if (!state) return invalidResult('engagementId', 'not_found');
  if (state.createdInError) return invalidResult('engagementId', 'created_in_error');

  const { timeZone } = context;
  const calendar = calendarFor(context.now(), timeZone);
  const names = new Map<string, string>();
  const nameOf = (contactId: string): string => {
    let name = names.get(contactId);
    if (name === undefined) {
      name = contactState(db, contactId)?.name ?? '';
      names.set(contactId, name);
    }
    return name;
  };
  const open = state.tasks
    .filter((task) => task.status === 'open')
    .map((task) => ({ task, level: levelOf(task, state, calendar, timeZone) }))
    .sort((a, b) => compareByKey({ ...a.task, ...(a.level === undefined ? {} : { level: a.level }) }, { ...b.task, ...(b.level === undefined ? {} : { level: b.level }) }, calendar.today));
  const openTasks = open.map(({ task, level }) => ({
    taskId: task.taskId,
    title: task.title,
    level,
    dueDate: task.dueDate,
    deadline: task.deadline,
    estimate: task.estimate,
    waitingOn: task.waitingOn === null ? null : { contactId: task.waitingOn, name: nameOf(task.waitingOn) },
    followUpFrom: followUpFrom(task, timeZone),
  }));
  const contacts = state.links.flatMap((link) => {
    const contact = contactState(db, link.contactId);
    if (!contact || contact.createdInError) return [];
    return [
      {
        contactId: contact.id,
        name: contact.name,
        engagementRole: link.engagementRole,
        version: versionOf(db, { kind: 'contact', id: contact.id }),
        channels: contact.channels.map((channel): ChannelLine => channelLine(channel, toSecond)),
      },
    ];
  });
  const logEntries = state.logEntries
    .slice(-logLimit)
    .reverse()
    .map((entry) => ({ sequence: entry.sequence, text: entry.text, taskId: entry.taskId, date: dateIn(entry.storedAt, timeZone) }));
  const newestDocuments = [...state.documents].reverse();
  const documents = newestDocuments.slice(0, documentLimit).map((document) => ({ documentId: document.documentId, path: document.path, title: document.title }));
  const result = {
    status: 'ok',
    today: calendar.today,
    engagementId: state.id,
    version: versionOf(db, { kind: 'engagement', id: state.id }),
    name: state.name,
    organization: { organizationId: state.organizationId, name: organizationState(db, state.organizationId)?.name ?? '' },
    stage: state.stage,
    closeReason: state.closeReason,
    engagementType: state.engagementType,
    serviceLine: state.serviceLine,
    folder: state.folder,
    openTasks,
    contacts,
    mainChannel: state.mainChannel === null ? null : channelLine(state.mainChannel, toSecond),
    notesInForce: state.notesInForce,
    logEntries,
    documents,
    documentsLeftOut: newestDocuments.length > documents.length ? newestDocuments.length - documents.length : null,
  };
  const compacted = compact(result, { keep: ['openTasks', 'contacts', 'notesInForce', 'logEntries'] }) as unknown as BriefResult;
  return shortenBrief(compacted);
}
