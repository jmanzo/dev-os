import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { normalize } from '../core/crm/vocabulary.ts';
import type { NewEvent, Write } from '../core/events/index.ts';

export type ManifestChannel = { id: string; name: string; value: string; accessHint?: string };
export type ManifestOrganization = { slug: string; name: string };
export type ManifestContact = { slug: string; name: string; organization: string; role: string; channels: ManifestChannel[] };
export type ManifestEngagement = { name: string; engagementType: string; stage: string; serviceLine?: string; source?: string };
export type ManifestNote = { id: string; kind: string; text: string };
export type ManifestTask = { id: string; title: string; dueDate?: string; deadline?: boolean; estimate?: number };
export type ManifestDocument = { id: string; path: string; title: string };
export type LeftOut = { source: string; text: string; reason: string };
export type NewValues = { channelNames?: string[]; serviceLines?: string[]; sources?: string[] };
export type VocabularyList = keyof NewValues;

export type Manifest = {
  manifest: 1;
  folder: string;
  fichaUpdated: string;
  organizations: ManifestOrganization[];
  client: string;
  contacts: ManifestContact[];
  engagement: ManifestEngagement;
  channels: ManifestChannel[];
  notes: ManifestNote[];
  tasks: ManifestTask[];
  documents: ManifestDocument[];
  leftOut?: LeftOut[];
  newValues?: NewValues;
};

export type Problem = { path: string; rule: string };
export type Salvaged = { manifest: Manifest; complete: boolean };
export type Parsed = { ok: true; manifest: Manifest } | { ok: false; problems: Problem[]; salvaged?: Salvaged };

type Kind = 'string' | 'number' | 'boolean';
type Fields = Readonly<Record<string, { kind: Kind; optional?: boolean }>>;

const text = { kind: 'string' } as const;
const optionalText = { kind: 'string', optional: true } as const;

const channelFields: Fields = { id: text, name: text, value: text, accessHint: optionalText };
const itemFields: Readonly<Record<string, Fields>> = {
  organizations: { slug: text, name: text },
  contacts: { slug: text, name: text, organization: text, role: text },
  channels: channelFields,
  notes: { id: text, kind: text, text },
  tasks: { id: text, title: text, dueDate: optionalText, deadline: { kind: 'boolean', optional: true }, estimate: { kind: 'number', optional: true } },
  documents: { id: text, path: text, title: text },
  leftOut: { source: text, text, reason: text },
};
const engagementFields: Fields = { name: text, engagementType: text, stage: text, serviceLine: optionalText, source: optionalText };
const topKeys = ['manifest', 'folder', 'fichaUpdated', 'organizations', 'client', 'contacts', 'engagement', 'channels', 'notes', 'tasks', 'documents', 'leftOut', 'newValues'];
const optionalTopKeys = ['leftOut', 'newValues'];
const vocabularyLists: readonly VocabularyList[] = ['channelNames', 'serviceLines', 'sources'];
const lists = ['organizations', 'contacts', 'channels', 'notes', 'tasks', 'documents', 'leftOut'];
const slugPattern = /^[a-z0-9-]{1,60}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function kindOf(value: unknown): string {
  return Array.isArray(value) ? 'array' : typeof value;
}

export function itemPath(list: string, item: unknown, index: number): string {
  const label = isRecord(item) ? (typeof item.id === 'string' ? item.id : typeof item.slug === 'string' ? item.slug : undefined) : undefined;
  return `${list}[${label ?? String(index)}]`;
}

function checkFields(value: Record<string, unknown>, fields: Fields, at: string, problems: Problem[], extra: readonly string[] = []): void {
  for (const key of Object.keys(value)) {
    if (!(key in fields) && !extra.includes(key)) problems.push({ path: `${at}.${key}`, rule: key === 'waitingOn' ? 'not_allowed' : 'not_defined' });
  }
  for (const [key, field] of Object.entries(fields)) {
    const inner = value[key];
    if (inner === undefined) {
      if (field.optional !== true) problems.push({ path: `${at}.${key}`, rule: 'missing' });
    } else if (kindOf(inner) !== field.kind) {
      problems.push({ path: `${at}.${key}`, rule: 'wrong_kind' });
    }
  }
}

export function parseManifest(json: string): Parsed {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return { ok: false, problems: [{ path: 'manifest', rule: 'not_json' }] };
  }
  if (!isRecord(value)) return { ok: false, problems: [{ path: 'manifest', rule: 'not_object' }] };
  const problems: Problem[] = [];
  for (const key of Object.keys(value)) if (!topKeys.includes(key)) problems.push({ path: key, rule: 'not_defined' });
  for (const key of topKeys) if (!optionalTopKeys.includes(key) && value[key] === undefined) problems.push({ path: key, rule: 'missing' });
  if (value.manifest !== undefined && value.manifest !== 1) problems.push({ path: 'manifest', rule: 'one_of: 1' });
  for (const key of ['folder', 'fichaUpdated', 'client']) {
    if (value[key] !== undefined && typeof value[key] !== 'string') problems.push({ path: key, rule: 'wrong_kind' });
  }
  if (typeof value.folder === 'string' && !slugPattern.test(value.folder)) problems.push({ path: 'folder', rule: 'not_a_folder_name' });
  if (value.engagement !== undefined) {
    if (isRecord(value.engagement)) checkFields(value.engagement, engagementFields, 'engagement', problems);
    else problems.push({ path: 'engagement', rule: 'wrong_kind' });
  }
  if (value.newValues !== undefined) checkNewValues(value.newValues, problems);
  const seen = new Set<string>();
  for (const list of lists) {
    const items = value[list];
    if (items === undefined) continue;
    if (!Array.isArray(items)) {
      problems.push({ path: list, rule: 'wrong_kind' });
      continue;
    }
    for (const [index, item] of (items as unknown[]).entries()) {
      const at = itemPath(list, item, index);
      if (!isRecord(item)) {
        problems.push({ path: at, rule: 'not_object' });
        continue;
      }
      checkFields(item, itemFields[list] ?? {}, at, problems, list === 'contacts' ? ['channels'] : []);
      if (list === 'contacts') checkContactChannels(item, at, problems, seen);
      const id = list === 'organizations' || list === 'contacts' ? item.slug : item.id;
      if (list === 'leftOut' || typeof id !== 'string') continue;
      if (list === 'organizations' || list === 'contacts') {
        if (!slugPattern.test(id)) problems.push({ path: `${at}.slug`, rule: 'not_a_slug' });
        const key = `${list}:${id}`;
        if (seen.has(key)) problems.push({ path: `${at}.slug`, rule: 'duplicate_id' });
        seen.add(key);
      } else {
        if (seen.has(id)) problems.push({ path: `${at}.id`, rule: 'duplicate_id' });
        seen.add(id);
      }
    }
  }
  if (Array.isArray(value.organizations) && (value.organizations as unknown[]).length === 0) problems.push({ path: 'organizations', rule: 'empty' });
  if (Array.isArray(value.documents) && (value.documents as unknown[]).length === 0) problems.push({ path: 'documents', rule: 'empty' });
  const organizations = new Set(Array.isArray(value.organizations) ? (value.organizations as unknown[]).flatMap((item) => (isRecord(item) && typeof item.slug === 'string' ? [item.slug] : [])) : []);
  if (typeof value.client === 'string' && !organizations.has(value.client)) problems.push({ path: 'client', rule: 'not_found' });
  if (Array.isArray(value.contacts)) {
    for (const [index, item] of (value.contacts as unknown[]).entries()) {
      if (isRecord(item) && typeof item.organization === 'string' && !organizations.has(item.organization)) {
        problems.push({ path: `${itemPath('contacts', item, index)}.organization`, rule: 'not_found' });
      }
    }
  }
  if (problems.length > 0) {
    const salvaged = salvage(value, problems);
    return salvaged === undefined ? { ok: false, problems } : { ok: false, problems, salvaged };
  }
  return { ok: true, manifest: value as Manifest };
}

const extraKeyRules = new Set(['not_defined', 'not_allowed']);

function within(path: string, at: string): boolean {
  return path === at || path.startsWith(`${at}.`);
}

function knownFields(item: Record<string, unknown>, fields: Fields, extra: readonly string[] = []): Record<string, unknown> {
  return Object.fromEntries(Object.entries(item).filter(([key]) => key in fields || extra.includes(key)));
}

function salvage(value: Record<string, unknown>, problems: readonly Problem[]): Salvaged | undefined {
  const dropping = problems.filter((problem) => !extraKeyRules.has(problem.rule));
  const itemPaths = lists.flatMap((list) => (Array.isArray(value[list]) ? (value[list] as unknown[]).map((item, index) => itemPath(list, item, index)) : []));
  const outsideRows = dropping.some((problem) => !itemPaths.some((at) => within(problem.path, at)));
  if (outsideRows || dropping.some((problem) => problem.path.startsWith('organizations['))) return undefined;
  let complete = true;
  const kept: Record<string, unknown> = { ...knownFields(value, Object.fromEntries(topKeys.map((key) => [key, text]))) };
  kept.engagement = knownFields(value.engagement as Record<string, unknown>, engagementFields);
  for (const list of lists) {
    const items = value[list];
    if (!Array.isArray(items)) continue;
    kept[list] = (items as unknown[]).flatMap((item, index) => {
      const at = itemPath(list, item, index);
      if (dropping.some((problem) => within(problem.path, at))) {
        complete = false;
        return [];
      }
      const record = item as Record<string, unknown>;
      const fields = knownFields(record, itemFields[list] ?? {}, list === 'contacts' ? ['channels'] : []);
      if (list === 'contacts') fields.channels = (record.channels as Record<string, unknown>[]).map((channel) => knownFields(channel, channelFields));
      return [fields];
    });
  }
  return { manifest: kept as Manifest, complete };
}

function checkNewValues(newValues: unknown, problems: Problem[]): void {
  if (!isRecord(newValues)) {
    problems.push({ path: 'newValues', rule: 'wrong_kind' });
    return;
  }
  for (const key of Object.keys(newValues)) if (!(vocabularyLists as readonly string[]).includes(key)) problems.push({ path: `newValues.${key}`, rule: 'not_defined' });
  for (const list of vocabularyLists) {
    const values = newValues[list];
    if (values === undefined) continue;
    if (!Array.isArray(values)) {
      problems.push({ path: `newValues.${list}`, rule: 'wrong_kind' });
      continue;
    }
    for (const [index, entry] of (values as unknown[]).entries()) if (typeof entry !== 'string') problems.push({ path: `newValues.${list}[${String(index)}]`, rule: 'wrong_kind' });
  }
}

const bitacoraName = /^bitacora(-.+)?\.md$/;

export function isBitacora(path: string): boolean {
  return bitacoraName.test(basename(path));
}

export function bitacorasIn(folder: string): string[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((name) => bitacoraName.test(name) && statSync(join(folder, name)).isFile())
    .sort();
}

export function isNewValue(manifest: Manifest, list: VocabularyList, value: string): boolean {
  return (manifest.newValues?.[list] ?? []).some((listed) => normalize(listed) === normalize(value));
}

function confirmed(flag: string, yes: boolean): Record<string, true> {
  return yes ? { [flag]: true } : {};
}

function checkContactChannels(contact: Record<string, unknown>, at: string, problems: Problem[], seen: Set<string>): void {
  const channels = contact.channels;
  if (channels === undefined) {
    problems.push({ path: `${at}.channels`, rule: 'missing' });
    return;
  }
  if (!Array.isArray(channels)) {
    problems.push({ path: `${at}.channels`, rule: 'wrong_kind' });
    return;
  }
  for (const [index, channel] of (channels as unknown[]).entries()) {
    const path = `${at}.${itemPath('channels', channel, index)}`;
    if (!isRecord(channel)) {
      problems.push({ path, rule: 'not_object' });
      continue;
    }
    checkFields(channel, channelFields, path, problems);
    if (typeof channel.id === 'string') {
      if (seen.has(channel.id)) problems.push({ path: `${path}.id`, rule: 'duplicate_id' });
      seen.add(channel.id);
    }
  }
}

export type Ids = { organizations: Readonly<Record<string, string>>; contacts: Readonly<Record<string, string>> };
export type SlugWrite = { slug: string; write: Write };
export type Writes = { organizations: SlugWrite[]; contacts: SlugWrite[]; engagement: Write };

function idFor(map: Readonly<Record<string, string>>, slug: string): string {
  const id = map[slug];
  if (id === undefined) throw new Error(`no ID for ${slug}`);
  return id;
}

function channelEvent(manifest: Manifest, channel: ManifestChannel): NewEvent {
  return {
    type: 'channel_added',
    data: {
      name: channel.name,
      value: channel.value,
      ...(channel.accessHint === undefined ? {} : { accessHint: channel.accessHint }),
      ...confirmed('confirmNew', isNewValue(manifest, 'channelNames', channel.name)),
    },
  };
}

function creation(kind: 'organization' | 'contact' | 'engagement', idempotencyKey: string, events: NewEvent[]): Write {
  return { subject: { kind }, version: 0, idempotencyKey, events };
}

export function organizationWrites(manifest: Manifest): SlugWrite[] {
  return manifest.organizations.map((organization) => ({
    slug: organization.slug,
    write: creation('organization', `import:org:${organization.slug}`, [{ type: 'organization_created', data: { name: organization.name } }]),
  }));
}

export function contactWrites(manifest: Manifest, organizationIds: Readonly<Record<string, string>>): SlugWrite[] {
  return manifest.contacts.map((contact) => ({
    slug: contact.slug,
    write: creation('contact', `import:contact:${contact.slug}`, [
      { type: 'contact_created', data: { organizationId: idFor(organizationIds, contact.organization), name: contact.name } },
      ...contact.channels.map((channel) => channelEvent(manifest, channel)),
    ]),
  }));
}

export function engagementFolder(projectsDir: string, folder: string): string {
  const path = resolve(projectsDir, folder);
  return existsSync(path) ? realpathSync(path) : path;
}

export function originText(manifest: Manifest): string {
  return `Importado de bitacora.md; ficha actualizada el ${manifest.fichaUpdated}`;
}

export function engagementWrite(manifest: Manifest, projectsDir: string, ids: Ids): Write {
  const { engagement } = manifest;
  const events: NewEvent[] = [
    {
      type: 'engagement_created',
      data: {
        organizationId: idFor(ids.organizations, manifest.client),
        name: engagement.name,
        engagementType: engagement.engagementType,
        stage: engagement.stage,
        ...(engagement.serviceLine === undefined ? {} : { serviceLine: engagement.serviceLine }),
        ...(engagement.source === undefined ? {} : { source: engagement.source }),
        folder: engagementFolder(projectsDir, manifest.folder),
        ...confirmed('confirmNewServiceLine', engagement.serviceLine !== undefined && isNewValue(manifest, 'serviceLines', engagement.serviceLine)),
        ...confirmed('confirmNewSource', engagement.source !== undefined && isNewValue(manifest, 'sources', engagement.source)),
      },
    },
    ...manifest.contacts.map((contact) => ({ type: 'contact_linked', data: { contactId: idFor(ids.contacts, contact.slug), engagementRole: contact.role } })),
    ...manifest.channels.map((channel) => channelEvent(manifest, channel)),
    ...manifest.notes.map((note) => ({ type: 'note_added', data: { noteKind: note.kind, text: note.text } })),
    ...manifest.tasks.map((task) => ({
      type: 'task_added',
      data: {
        title: task.title,
        ...(task.dueDate === undefined ? {} : { dueDate: task.dueDate }),
        ...(task.deadline === undefined ? {} : { deadline: task.deadline }),
        ...(task.estimate === undefined ? {} : { estimate: task.estimate }),
      },
    })),
    ...manifest.documents.map((document) => ({ type: 'document_added', data: { path: document.path, title: document.title } })),
    { type: 'log_entry_added', data: { text: originText(manifest) } },
  ];
  return creation('engagement', `import:${manifest.folder}`, events);
}

export function buildWrites(manifest: Manifest, projectsDir: string, ids: Ids): Writes {
  return {
    organizations: organizationWrites(manifest),
    contacts: contactWrites(manifest, ids.organizations),
    engagement: engagementWrite(manifest, projectsDir, ids),
  };
}
