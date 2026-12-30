import type Database from 'better-sqlite3';
import { perDatabase } from '../db/per-database.ts';
import { currentWebsites, liveEngagementsOf, organizationState, versionOf } from './lookups.ts';
import type { Invalid } from '../events/domain.ts';
import { codePoints } from '../work/limits.ts';
import { websiteDomain } from './website.ts';

export type OpenEngagementSummary = { engagementId: string; name: string; stage: string; serviceLine: string | null };
export type MatchedBy = 'website' | 'channel' | 'name';
export type Candidate = {
  organizationId: string;
  name: string;
  website: string | null;
  doNotContact: boolean;
  version: number;
  matchedBy: MatchedBy;
  contacts: { contactId: string; name: string; matchedChannel: string | null }[];
  openEngagements: OpenEngagementSummary[];
};
export type SearchResult = { status: 'ok'; candidates: Candidate[]; more: number };

const maxText = 200;
const maxCandidates = 10;

const inEffect = (alias: string) => `NOT EXISTS (SELECT 1 FROM event v WHERE v.voids = ${alias}.sequence)`;
const markedSql = (kind: string, id: string) =>
  `EXISTS (SELECT 1 FROM event m WHERE m.subject_kind = '${kind}' AND m.subject_id = ${id} AND m.event_type = 'created_in_error' AND ${inEffect('m')})`;
const latestSql = (kind: string, id: string, type: string, field: string, extra = '') =>
  `(SELECT json_extract(e.data, '$.${field}') FROM event e WHERE e.subject_kind = '${kind}' AND e.subject_id = ${id} AND e.event_type = '${type}' AND json_extract(e.data, '$.${field}') IS NOT NULL ${extra} AND ${inEffect('e')} ORDER BY e.sequence DESC LIMIT 1)`;

type OrganizationEntry = { id: string; name: string; marked: number };
type ContactEntry = { id: string; organization_id: string; name: string; marked: number };
type ChannelEntry = { contact_id: string; name: string; value: string; retired: number };

const statements = perDatabase((db: Database.Database) => ({
  organizations: db.prepare<[], OrganizationEntry>(
    `SELECT o.id, COALESCE(${latestSql('organization', 'o.id', 'organization_changed', 'name')}, o.name) AS name, ${markedSql('organization', 'o.id')} AS marked FROM organization o`,
  ),
  contacts: db.prepare<[], ContactEntry>(
    `SELECT c.id, COALESCE(${latestSql('contact', 'c.id', 'contact_changed', 'organizationId')}, c.organization_id) AS organization_id, COALESCE(${latestSql('contact', 'c.id', 'contact_changed', 'name')}, c.name) AS name, ${markedSql('contact', 'c.id')} AS marked FROM contact c`,
  ),
  channels: db.prepare<[], ChannelEntry>(
    `SELECT ch.contact_id, ch.name, COALESCE(${latestSql('contact', 'ch.contact_id', 'channel_changed', 'value', "AND json_extract(e.data, '$.channelId') = ch.id")}, ch.value) AS value, EXISTS (SELECT 1 FROM event r WHERE r.subject_kind = 'contact' AND r.subject_id = ch.contact_id AND r.event_type = 'channel_retired' AND json_extract(r.data, '$.channelId') = ch.id AND ${inEffect('r')}) AS retired FROM channel ch WHERE ch.contact_id IS NOT NULL`,
  ),
}));

export function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

type Match = { rank: number; matchedBy: MatchedBy; contacts: Map<string, { name: string; matchedChannel: string | null }> };

function invalid(field: string, rule: string): Invalid {
  return { status: 'rejected', reason: 'invalid', field, rule };
}

export function checkSearch(input: unknown): Invalid | { text: string } {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return invalid('input', 'not_object');
  const extra = Object.keys(input).find((key) => key !== 'text');
  if (extra !== undefined) return invalid(extra, 'not_defined');
  const { text } = input as { text?: unknown };
  if (text === undefined) return invalid('text', 'missing');
  if (typeof text !== 'string') return invalid('text', 'wrong_kind');
  const trimmed = text.trim();
  if (trimmed === '') return invalid('text', 'empty');
  if (codePoints(trimmed) > maxText) return invalid('text', `too_long: ${String(maxText)}`);
  return { text: trimmed };
}

function openEngagementsOf(db: Database.Database, organizationId: string): OpenEngagementSummary[] {
  return liveEngagementsOf(db, organizationId)
    .filter((engagement) => engagement.stage !== 'closed')
    .map((engagement) => ({ engagementId: engagement.id, name: engagement.name, stage: engagement.stage, serviceLine: engagement.serviceLine }));
}

function nameRank(name: string, text: string, folded: string): number | undefined {
  if (!fold(name).includes(folded)) return undefined;
  if (name.toLowerCase().startsWith(text.toLowerCase())) return 1;
  return fold(name).startsWith(folded) ? 2 : 3;
}

export function search(db: Database.Database, input: unknown): SearchResult | Invalid {
  const checked = checkSearch(input);
  if ('status' in checked) return checked;
  const { text } = checked;
  const folded = fold(text);
  const lower = text.toLowerCase();
  const domain = websiteDomain(text);
  const found = statements(db);
  const organizations = new Map(found.organizations.all().filter((entry) => entry.marked === 0).map((entry) => [entry.id, entry]));
  const matches = new Map<string, Match>();
  const note = (organizationId: string, rank: number, matchedBy: MatchedBy) => {
    const current = matches.get(organizationId) ?? { rank, matchedBy, contacts: new Map() };
    if (rank < current.rank) Object.assign(current, { rank, matchedBy });
    matches.set(organizationId, current);
    return current;
  };

  for (const organization of organizations.values()) {
    const rank = nameRank(organization.name, text, folded);
    if (rank !== undefined) note(organization.id, rank, 'name');
  }
  if (domain !== undefined) {
    for (const [organizationId, website] of currentWebsites(db)) {
      if (organizations.has(organizationId) && websiteDomain(website) === domain) note(organizationId, 0, 'website');
    }
  }
  const contacts = new Map(found.contacts.all().filter((entry) => entry.marked === 0 && organizations.has(entry.organization_id)).map((entry) => [entry.id, entry]));
  for (const contact of contacts.values()) {
    const rank = nameRank(contact.name, text, folded);
    if (rank !== undefined) note(contact.organization_id, rank, 'name').contacts.set(contact.id, { name: contact.name, matchedChannel: null });
  }
  for (const channel of found.channels.all()) {
    const contact = contacts.get(channel.contact_id);
    if (!contact || channel.retired !== 0 || channel.value.trim().toLowerCase() !== lower) continue;
    note(contact.organization_id, 0, 'channel').contacts.set(contact.id, { name: contact.name, matchedChannel: channel.name });
  }

  const ranked = [...matches.entries()].sort(([a, left], [b, right]) => {
    if (left.rank !== right.rank) return left.rank - right.rank;
    const byName = fold(organizations.get(a)?.name ?? '').localeCompare(fold(organizations.get(b)?.name ?? ''));
    return byName !== 0 ? byName : a.localeCompare(b);
  });
  const candidates = ranked.slice(0, maxCandidates).flatMap(([organizationId, match]): Candidate[] => {
    const state = organizationState(db, organizationId);
    if (!state) return [];
    return [
      {
        organizationId,
        name: state.name,
        website: state.website,
        doNotContact: state.doNotContact,
        version: versionOf(db, { kind: 'organization', id: organizationId }),
        matchedBy: match.matchedBy,
        contacts: [...match.contacts].map(([contactId, contact]) => ({ contactId, ...contact })),
        openEngagements: openEngagementsOf(db, organizationId),
      },
    ];
  });
  return { status: 'ok', candidates, more: Math.max(0, ranked.length - maxCandidates) };
}
