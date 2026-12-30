import { join } from 'node:path';
import { channelAddedProblem } from '../core/crm/channel-rules.ts';
import type { ChannelOwner, ChannelValue } from '../core/crm/channel-rules.ts';
import { nearMatches, normalize } from '../core/crm/vocabulary.ts';
import { idPrefixes, isRecordKind } from '../core/crm/event-types.ts';
import { domainEnums } from '../core/enums.ts';
import { isValidDate } from '../core/events/event-type.ts';
import { shippedEventTypes } from '../core/events/shipped-event-types.ts';
import { validateWrite } from '../core/events/validate-write.ts';
import type { NewEvent, SubjectKind, Write } from '../core/events/index.ts';
import { checkText, textLimits } from '../core/work/limits.ts';
import { checkDocumentOnMac, checkFolderOnMac } from './paths.ts';
import { bitacorasIn, buildWrites, engagementFolder, isBitacora, isNewValue, parseManifest } from './manifest.ts';
import type { Ids, Manifest, Problem, VocabularyList } from './manifest.ts';
import { compareWithReceipts } from './receipt.ts';
import type { Comparison, FolderReceipt } from './receipt.ts';

export type CheckProblem = Problem & { message?: string };
export type CheckOptions = { projectsDir: string; receipts: readonly FolderReceipt[]; hash: string; others?: readonly Manifest[]; complete?: boolean };
export type CheckResult = { ok: true; report: string; comparison: Comparison } | { ok: false; problems: CheckProblem[] };
export type TextCheckResult = (Extract<CheckResult, { ok: true }> & { manifest: Manifest }) | Extract<CheckResult, { ok: false }>;

type Site = { path: string; fields: Readonly<Record<string, string>> };
type Checked = { write: Write; path: string; sites: Site[] };

const maxEvents = 100;
const openStages = (domainEnums.stage ?? []).filter((stage) => stage !== 'closed');
const creationKinds: Readonly<Record<string, SubjectKind>> = {
  organization_created: 'organization',
  contact_created: 'contact',
  engagement_created: 'engagement',
};
const limitLabels: Readonly<Record<string, string>> = {
  'note_added.text': 'A note',
  'log_entry_added.text': 'A log entry',
  'task_added.title': 'A task title',
  'document_added.title': 'A document title',
  'document_added.path': 'A document path',
  'channel_added.accessHint': 'An access hint',
  'engagement_created.folder': 'An engagement folder',
};
const requiredText: Readonly<Record<string, readonly string[]>> = {
  organization_created: ['name'],
  contact_created: ['name'],
  engagement_created: ['name', 'engagementType'],
  channel_added: ['name', 'value'],
};
const enumFields: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  engagement_created: { stage: openStages, engagementType: domainEnums.engagement_type ?? [] },
  contact_linked: { engagementRole: domainEnums.engagement_role ?? [] },
  note_added: { noteKind: domainEnums.note_kind ?? [] },
};

function item(list: string, id: string): string {
  return `${list}[${id}]`;
}

function placeholderIds(manifest: Manifest): Ids {
  return {
    organizations: Object.fromEntries(manifest.organizations.map((organization, index) => [organization.slug, `${idPrefixes.organization}_${String(index)}`])),
    contacts: Object.fromEntries(manifest.contacts.map((contact, index) => [contact.slug, `${idPrefixes.contact}_${String(index)}`])),
  };
}

function channelSite(at: string): Site {
  return { path: at, fields: { name: `${at}.name`, value: `${at}.value`, accessHint: `${at}.accessHint`, confirmNew: at } };
}

function writesWithSites(manifest: Manifest, projectsDir: string): Checked[] {
  const writes = buildWrites(manifest, projectsDir, placeholderIds(manifest));
  const organizations = writes.organizations.map(({ slug, write }) => {
    const at = item('organizations', slug);
    return { write, path: at, sites: [{ path: at, fields: { name: `${at}.name` } }] };
  });
  const contacts = writes.contacts.map(({ slug, write }, index) => {
    const at = item('contacts', slug);
    const contact = manifest.contacts[index];
    return {
      write,
      path: at,
      sites: [{ path: at, fields: { organizationId: `${at}.organization`, name: `${at}.name` } }, ...(contact?.channels ?? []).map((channel) => channelSite(`${at}.${item('channels', channel.id)}`))],
    };
  });
  const engagementSites: Site[] = [
    {
      path: 'engagement',
      fields: {
        organizationId: 'client',
        folder: 'folder',
        name: 'engagement.name',
        engagementType: 'engagement.engagementType',
        stage: 'engagement.stage',
        serviceLine: 'engagement.serviceLine',
        source: 'engagement.source',
        confirmNewServiceLine: 'engagement',
        confirmNewSource: 'engagement',
      },
    },
    ...manifest.contacts.map((contact) => {
      const at = item('contacts', contact.slug);
      return { path: at, fields: { contactId: at, engagementRole: `${at}.role` } };
    }),
    ...manifest.channels.map((channel) => channelSite(item('channels', channel.id))),
    ...manifest.notes.map((note) => {
      const at = item('notes', note.id);
      return { path: at, fields: { noteKind: `${at}.kind`, text: `${at}.text` } };
    }),
    ...manifest.tasks.map((task) => {
      const at = item('tasks', task.id);
      return { path: at, fields: { title: `${at}.title`, dueDate: `${at}.dueDate`, deadline: `${at}.deadline`, estimate: `${at}.estimate` } };
    }),
    ...manifest.documents.map((document) => {
      const at = item('documents', document.id);
      return { path: at, fields: { path: `${at}.path`, title: `${at}.title` } };
    }),
    { path: 'fichaUpdated', fields: { text: 'fichaUpdated' } },
  ];
  return [...organizations, ...contacts, { write: writes.engagement, path: 'engagement', sites: engagementSites }];
}

function fieldPath(site: Site, field: string): string {
  return site.fields[field] ?? `${site.path}.${field}`;
}

function eventProblems(event: NewEvent, site: Site, folderOk: { value: boolean }): CheckProblem[] {
  const problems: CheckProblem[] = [];
  const { data } = event;
  for (const field of requiredText[event.type] ?? []) {
    const value = data[field];
    if (typeof value === 'string' && checkText(value, Number.MAX_SAFE_INTEGER) === 'empty') problems.push({ path: fieldPath(site, field), rule: 'empty' });
  }
  for (const [field, limit] of Object.entries(textLimits[event.type] ?? {})) {
    const value = data[field];
    if (typeof value !== 'string') continue;
    const problem = checkText(value, limit);
    if (problem === undefined) continue;
    const label = limitLabels[`${event.type}.${field}`];
    const tooLong = problem !== 'empty';
    problems.push({
      path: fieldPath(site, field),
      rule: tooLong ? 'too_long' : 'empty',
      ...(tooLong && label !== undefined ? { message: `${label} MUST NOT exceed ${String(limit)} characters` } : {}),
    });
  }
  for (const [field, values] of Object.entries(enumFields[event.type] ?? {})) {
    const value = data[field];
    if (typeof value === 'string' && !values.includes(value)) problems.push({ path: fieldPath(site, field), rule: `one_of: ${values.join(', ')}` });
  }
  if (event.type === 'task_added' && data.dueDate !== undefined && !(typeof data.dueDate === 'string' && isValidDate(data.dueDate))) problems.push({ path: fieldPath(site, 'dueDate'), rule: 'not_a_date' });
  if (event.type === 'engagement_created' && typeof data.folder === 'string') {
    const problem = checkFolderOnMac(data.folder);
    if (problem !== undefined) {
      folderOk.value = false;
      problems.push({ path: 'folder', rule: problem });
    }
  }
  return problems;
}

function documentProblem(event: NewEvent, site: Site, folder: string): CheckProblem | undefined {
  if (event.type !== 'document_added' || typeof event.data.path !== 'string') return undefined;
  const problem = isBitacora(event.data.path) ? checkDocumentOnMac(folder, event.data.path) : 'not_a_bitacora';
  return problem === undefined ? undefined : { path: fieldPath(site, 'path'), rule: problem };
}

function isFilled(text: unknown): text is string {
  return typeof text === 'string' && checkText(text, Number.MAX_SAFE_INTEGER) !== 'empty';
}

function isChannelOwner(kind: SubjectKind): kind is ChannelOwner {
  return kind !== 'organization';
}

function writeProblems(checked: Checked, folder: string): CheckProblem[] {
  const { write, sites } = checked;
  const problems: CheckProblem[] = [];
  const reported = new Set<string>();
  const add = (problem: CheckProblem) => {
    if (reported.has(problem.path)) return;
    reported.add(problem.path);
    problems.push(problem);
  };
  const folderOk = { value: true };
  const seen: ChannelValue[] = [];
  if (write.events.length > maxEvents) add({ path: checked.path, rule: `too_many_events: ${String(maxEvents)}` });
  for (const [index, event] of write.events.entries()) {
    const site = sites[index] ?? { path: checked.path, fields: {} };
    for (const problem of eventProblems(event, site, folderOk)) add(problem);
    if (folderOk.value) {
      const problem = documentProblem(event, site, folder);
      if (problem) add(problem);
    }
    const { name, value } = event.data;
    if (event.type === 'channel_added' && isChannelOwner(write.subject.kind) && isFilled(name) && isFilled(value)) {
      const problem = channelAddedProblem(write.subject.kind, seen, { name, value });
      if (problem) add({ path: fieldPath(site, problem.field), rule: problem.rule });
      seen.push({ name, value });
    }
    const single = validateWrite({ subject: { kind: write.subject.kind, id: isRecordKind(write.subject.kind) ? `${idPrefixes[write.subject.kind]}_0` : 'x' }, version: 0, idempotencyKey: write.idempotencyKey, events: [event] }, shippedEventTypes);
    if (!single.ok) {
      const field = /^events\[0\]\.data\.(.+)$/.exec(single.field)?.[1];
      add({ path: field === undefined ? site.path : fieldPath(site, field), rule: single.rule });
    }
  }
  const whole = validateWrite(write, shippedEventTypes, (type) => creationKinds[type]);
  if (!whole.ok && problems.length === 0) add({ path: checked.path, rule: whole.rule });
  return problems;
}

type VocabularyValue = { list: VocabularyList; value: string; path: string };

function vocabularyOf(manifest: Manifest): VocabularyValue[] {
  const { serviceLine, source } = manifest.engagement;
  return [
    ...manifest.contacts.flatMap((contact) => contact.channels.map((channel) => ({ list: 'channelNames' as const, value: channel.name, path: `${item('contacts', contact.slug)}.${item('channels', channel.id)}.name` }))),
    ...manifest.channels.map((channel) => ({ list: 'channelNames' as const, value: channel.name, path: `${item('channels', channel.id)}.name` })),
    ...(serviceLine === undefined ? [] : [{ list: 'serviceLines' as const, value: serviceLine, path: 'engagement.serviceLine' }]),
    ...(source === undefined ? [] : [{ list: 'sources' as const, value: source, path: 'engagement.source' }]),
  ];
}

function folderVocabulary(manifests: readonly Manifest[], list: VocabularyList): string[] {
  const values = manifests.flatMap((manifest) => vocabularyOf(manifest).filter((entry) => entry.list === list).map((entry) => normalize(entry.value)));
  return [...new Set(values)].sort();
}

function vocabularyProblems(manifest: Manifest, others: readonly Manifest[]): CheckProblem[] {
  const all = [manifest, ...others];
  return vocabularyOf(manifest).flatMap(({ list, value, path }) => {
    if (isNewValue(manifest, list, value)) return [];
    const near = nearMatches(normalize(value), folderVocabulary(all, list));
    return near.length === 0 ? [] : [{ path, rule: 'near_match', message: `near ${near.join(', ')}` }];
  });
}

function receiptProblems(comparison: Comparison): CheckProblem[] {
  if (comparison.status === 'changed_after_load') return [{ path: 'folder', rule: 'changed_after_load', message: `loaded on ${comparison.receipt.loadedAt} as ${comparison.receipt.engagementId} from another version of this manifest` }];
  if (comparison.status !== 'shared_facts_differ') return [];
  return comparison.differences.map((difference) => ({
    path: `${difference.kind === 'contact' ? 'contacts' : 'organizations'}[${difference.slug}].${difference.fact}`,
    rule: 'shared_facts_differ',
    message: `differs from ${difference.folder}`,
  }));
}

export function checkManifest(manifest: Manifest, options: CheckOptions): CheckResult {
  const folder = engagementFolder(options.projectsDir, manifest.folder);
  const problems = writesWithSites(manifest, options.projectsDir).flatMap((checked) => writeProblems(checked, folder));
  if (!isValidDate(manifest.fichaUpdated)) problems.push({ path: 'fichaUpdated', rule: 'not_a_date' });
  problems.push(...vocabularyProblems(manifest, options.others ?? []));
  const comparison = compareWithReceipts(manifest, options.hash, options.receipts);
  if (options.complete !== false) {
    if (manifest.engagement.stage !== 'identified' && !manifest.contacts.some((contact) => contact.role === 'client')) problems.push({ path: 'contacts', rule: 'no_client' });
    const registered = new Set(manifest.documents.map((document) => document.path));
    for (const name of bitacorasIn(folder)) {
      if (!registered.has(name)) problems.push({ path: 'documents', rule: 'bitacora_not_registered', ...(name === 'bitacora.md' ? {} : { message: name }) });
    }
    problems.push(...receiptProblems(comparison));
  }
  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, report: report(manifest, comparison, options.others ?? []), comparison };
}

export function checkManifestText(json: string, options: CheckOptions): TextCheckResult {
  const parsed = parseManifest(json);
  if (parsed.ok) {
    const checked = checkManifest(parsed.manifest, options);
    return checked.ok ? { ...checked, manifest: parsed.manifest } : checked;
  }
  if (parsed.salvaged === undefined) return { ok: false, problems: parsed.problems };
  const shaped = new Set(parsed.problems.map((problem) => problem.path));
  const rules = checkManifest(parsed.salvaged.manifest, { ...options, complete: parsed.salvaged.complete });
  const more = rules.ok ? [] : rules.problems.filter((problem) => !shaped.has(problem.path));
  return { ok: false, problems: [...parsed.problems, ...more] };
}

// The approved manifests have the Spanish title.
const followUpTitles = ['Follow up with ', 'Seguimiento a '];
const vocabularyLabels: Readonly<Record<VocabularyList, string>> = { channelNames: 'Channels', serviceLines: 'Service lines', sources: 'Sources' };

function vocabularyLines(manifest: Manifest, all: readonly Manifest[]): string[] {
  const lines = Object.entries(vocabularyLabels).map(([list, label]) => {
    const values = folderVocabulary(all, list as VocabularyList);
    return `  ${label}: ${values.length === 0 ? '(none)' : values.join(', ')}`;
  });
  const listed = Object.values(manifest.newValues ?? {}).flat().map(normalize);
  return listed.length === 0 ? lines : [...lines, `  New on purpose: ${[...new Set(listed)].sort().join(', ')}`];
}

function report(manifest: Manifest, comparison: Comparison, others: readonly Manifest[]): string {
  const organizationName = new Map(manifest.organizations.map((organization) => [organization.slug, organization.name]));
  const all = [manifest, ...others];
  const lines: string[] = [
    `Manifest ${manifest.folder} (ficha updated on ${manifest.fichaUpdated})`,
    `Engagement: ${manifest.engagement.name}, for ${organizationName.get(manifest.client) ?? manifest.client} (${manifest.engagement.engagementType})`,
    `Stage: ${manifest.engagement.stage}`,
  ];
  if (manifest.engagement.serviceLine !== undefined) lines.push(`Service line: ${manifest.engagement.serviceLine}`);
  if (manifest.engagement.source !== undefined) lines.push(`Source: ${manifest.engagement.source}`);
  lines.push('', 'Contacts:');
  if (manifest.contacts.length === 0) lines.push('  (none)');
  for (const contact of manifest.contacts) {
    lines.push(`  - ${contact.name} (${contact.role}), ${organizationName.get(contact.organization) ?? contact.organization}`);
    for (const channel of contact.channels) lines.push(`      ${channel.name}: ${channel.value}${channel.accessHint === undefined ? '' : ` (access: ${channel.accessHint})`}`);
  }
  lines.push('', 'Engagement channels:');
  if (manifest.channels.length === 0) lines.push('  (none)');
  for (const channel of manifest.channels) lines.push(`  - ${channel.name}: ${channel.value}${channel.accessHint === undefined ? '' : ` (access: ${channel.accessHint})`}`);
  lines.push('', 'Notes:');
  if (manifest.notes.length === 0) lines.push('  (none)');
  for (const kind of domainEnums.note_kind ?? []) {
    const notes = manifest.notes.filter((note) => note.kind === kind);
    if (notes.length === 0) continue;
    lines.push(`  ${kind}:`, ...notes.map((note) => `    - ${note.text}`));
  }
  lines.push('', 'Tasks:');
  if (manifest.tasks.length === 0) lines.push('  (none)');
  const tasks = [...manifest.tasks].sort((a, b) => (a.dueDate ?? '9999') .localeCompare(b.dueDate ?? '9999'));
  for (const task of tasks) {
    const flags = `${task.deadline === true ? ' [deadline]' : ''}${followUpTitles.some((start) => task.title.startsWith(start)) ? ' [follow-up]' : ''}${task.estimate === undefined ? '' : ` (${String(task.estimate)} min)`}`;
    lines.push(`  - ${task.dueDate ?? 'no date'} ${task.title}${flags}`);
  }
  lines.push('', 'Documents:', ...manifest.documents.map((document) => `  - ${document.path}: ${document.title}`));
  lines.push('', 'Left out of the import:');
  const leftOut = manifest.leftOut ?? [];
  if (leftOut.length === 0) lines.push('  (nothing)');
  for (const row of leftOut) lines.push(`  - ${row.text} (${row.source}): ${row.reason}`);
  lines.push(
    '',
    'Vocabulary of the folder:',
    ...vocabularyLines(manifest, all),
    '',
    comparison.status === 'already_loaded' ? 'Status: already imported' : 'Status: new',
  );
  return lines.join('\n');
}

export function manifestPathsIn(dir: string, names: readonly string[]): string[] {
  return names.filter((name) => name.endsWith('.json') && !name.endsWith('.loaded.json')).map((name) => join(dir, name));
}
