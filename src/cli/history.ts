import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { crmEnums } from '../core/crm/enums.ts';
import { dateIn, todayIn } from '../core/daily/calendar.ts';
import { isValidDate } from '../core/events/event-type.ts';
import { maxCents, parseDollars } from '../core/money/amounts.ts';
import { sourceSlug } from '../core/money/source.ts';
import { checkText } from '../core/work/limits.ts';
import { readConfig, timeZone } from '../server/config.ts';
import { callOperation, localServer } from './http-client.ts';
import type { ServerAddress } from './http-client.ts';
import { UsageError } from './main.ts';
import type { Env } from './main.ts';
import { repoRoot } from './repo-root.ts';

type Row = Record<string, unknown> & { id: string };
type Sections = { spends: Row[]; pastEngagements: Row[]; sources: Row[]; contractDates: Row[]; payments: Row[] };
export type HistoryList = { history: 1 } & Sections;
export type HistoryCheck = { ok: true; list: HistoryList; report: string } | { ok: false; problems: string[] };

const sectionNames = ['spends', 'pastEngagements', 'sources', 'contractDates', 'payments'] as const;
type SectionName = (typeof sectionNames)[number];

type FieldRule = { name: string; optional?: true; check(value: unknown, row: Record<string, unknown>): string | undefined };

const engagementIdPattern = /^eng_\d+$/;
const organizationIdPattern = /^org_\d+$/;
const outOfRange = `out_of_range: 1-${String(maxCents)}`;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function dateRule(today: string): FieldRule['check'] {
  return (value) => {
    if (typeof value !== 'string' || !isValidDate(value)) return 'wrong_kind';
    return value > today ? 'in_future' : undefined;
  };
}

function money(value: unknown): string | undefined {
  const cents = typeof value === 'string' ? parseDollars(value) : undefined;
  if (cents === undefined) return 'wrong_kind';
  return cents < 1 || cents > maxCents ? outOfRange : undefined;
}

function text(limit: number): FieldRule['check'] {
  return (value) => (typeof value === 'string' ? checkText(value, limit) : 'wrong_kind');
}

const flag: FieldRule = { name: 'confirmNewSource', optional: true, check: (value) => (typeof value === 'boolean' ? undefined : 'wrong_kind') };
const engagementId: FieldRule['check'] = (value) => (typeof value === 'string' && engagementIdPattern.test(value) ? undefined : 'wrong_kind');

function organization(value: unknown): string | undefined {
  if (!isRecord(value)) return 'not_object';
  const keys = Object.keys(value);
  if (keys.length !== 1) return 'wrong_kind';
  if (typeof value.id === 'string') return organizationIdPattern.test(value.id) ? undefined : 'wrong_kind';
  if (typeof value.name === 'string') return value.name.trim() === '' ? 'empty' : undefined;
  return 'wrong_kind';
}

function rulesFor(section: SectionName, today: string, pastIds: ReadonlySet<string>): FieldRule[] {
  const date = dateRule(today);
  switch (section) {
    case 'spends':
      return [
        { name: 'date', check: date },
        { name: 'amount', check: money },
        { name: 'source', check: text(60) },
        { name: 'description', check: text(120) },
        flag,
      ];
    case 'pastEngagements':
      return [
        { name: 'organization', check: organization },
        { name: 'name', check: text(200) },
        { name: 'engagementType', check: (value) => ((crmEnums.engagement_type as readonly unknown[]).includes(value) ? undefined : `one_of: ${crmEnums.engagement_type.join(', ')}`) },
        { name: 'source', check: text(60) },
        { name: 'contractDate', check: date },
        flag,
      ];
    case 'sources':
      return [{ name: 'engagementId', check: engagementId }, { name: 'source', check: text(60) }, flag];
    case 'contractDates':
      return [
        { name: 'engagementId', check: engagementId },
        { name: 'date', check: date },
      ];
    case 'payments':
      return [
        {
          name: 'engagement',
          check: (value) => {
            if (typeof value !== 'string') return 'wrong_kind';
            return engagementIdPattern.test(value) || pastIds.has(value) ? undefined : 'unknown_reference';
          },
        },
        { name: 'date', check: date },
        { name: 'net', check: money },
        {
          name: 'gross',
          optional: true,
          check: (value, row) => {
            const problem = money(value);
            if (problem) return problem;
            const net = typeof row.net === 'string' ? parseDollars(row.net) : undefined;
            const gross = parseDollars(value as string) ?? 0;
            return net !== undefined && gross < net ? 'gross_below_net' : undefined;
          },
        },
      ];
  }
}

function checkRows(section: SectionName, rows: unknown[], today: string, pastIds: ReadonlySet<string>): string[] {
  const problems: string[] = [];
  const rules = rulesFor(section, today, pastIds);
  const seen = new Set<string>();
  for (const [index, row] of rows.entries()) {
    if (!isRecord(row)) {
      problems.push(`${section}[${String(index)}]: not_object`);
      continue;
    }
    const at = `${section}[${typeof row.id === 'string' ? row.id : String(index)}]`;
    if (typeof row.id !== 'string' || row.id.trim() === '') problems.push(`${at}.id: ${row.id === undefined ? 'missing' : 'wrong_kind'}`);
    else if (seen.has(row.id)) problems.push(`${at}.id: duplicate_id`);
    else seen.add(row.id);
    for (const key of Object.keys(row)) {
      if (key !== 'id' && !rules.some((rule) => rule.name === key)) problems.push(`${at}.${key}: not_defined`);
    }
    for (const rule of rules) {
      const value = row[rule.name];
      if (value === undefined) {
        if (rule.optional !== true) problems.push(`${at}.${rule.name}: missing`);
        continue;
      }
      const problem = rule.check(value, row);
      if (problem) problems.push(`${at}.${rule.name}: ${problem}`);
    }
  }
  return problems;
}

function dollars(cents: number): string {
  const whole = Math.floor(cents / 100).toLocaleString('en-US');
  return `$${whole}.${String(cents % 100).padStart(2, '0')}`;
}

function centsOf(rows: readonly Row[], field: string): number {
  return rows.reduce((total, row) => total + (typeof row[field] === 'string' ? (parseDollars(row[field]) ?? 0) : 0), 0);
}

function reportOf(list: HistoryList): string {
  const newOrganizations = list.pastEngagements.flatMap((row) => (isRecord(row.organization) && typeof row.organization.name === 'string' ? [row.organization.name] : []));
  const newSources = [...new Set([...list.spends, ...list.pastEngagements, ...list.sources].filter((row) => row.confirmNewSource === true).map((row) => String(row.source)))];
  const withGross = list.payments.filter((row) => row.gross !== undefined).length;
  return [
    'The list is valid. The load would write:',
    `  spends: ${String(list.spends.length)}, ${dollars(centsOf(list.spends, 'amount'))}`,
    `  pastEngagements: ${String(list.pastEngagements.length)}`,
    `  sources: ${String(list.sources.length)}`,
    `  contractDates: ${String(list.contractDates.length)}`,
    `  payments: ${String(list.payments.length)}, ${dollars(centsOf(list.payments, 'net'))} net, ${String(withGross)} with gross`,
    `New organizations: ${newOrganizations.length === 0 ? 'none' : newOrganizations.join(', ')}`,
    `New sources confirmed: ${newSources.length === 0 ? 'none' : newSources.join(', ')}`,
  ].join('\n');
}

export function checkHistoryList(textValue: string, today: string): HistoryCheck {
  let parsed: unknown;
  try {
    parsed = JSON.parse(textValue);
  } catch {
    return { ok: false, problems: ['list: not_json'] };
  }
  if (!isRecord(parsed)) return { ok: false, problems: ['list: not_object'] };
  const shape: string[] = [];
  if (parsed.history !== 1) shape.push('history: one_of: 1');
  for (const key of Object.keys(parsed)) {
    if (key !== 'history' && !(sectionNames as readonly string[]).includes(key)) shape.push(`${key}: not_defined`);
  }
  for (const section of sectionNames) {
    if (parsed[section] === undefined) shape.push(`${section}: missing`);
    else if (!Array.isArray(parsed[section])) shape.push(`${section}: wrong_kind`);
  }
  if (shape.length > 0) return { ok: false, problems: shape };
  const pastIds = new Set((parsed.pastEngagements as unknown[]).flatMap((row) => (isRecord(row) && typeof row.id === 'string' ? [row.id] : [])));
  const problems = sectionNames.flatMap((section) => checkRows(section, parsed[section] as unknown[], today, pastIds));
  if (problems.length > 0) return { ok: false, problems };
  const list = parsed as HistoryList;
  return { ok: true, list, report: reportOf(list) };
}

type Result = Record<string, unknown> & { status: string };
type StoredEvent = { sequence: number; type: string; data: Record<string, unknown>; storedAt: string; voidedBy: number | null };

const madeActive = (event: StoredEvent) =>
  event.voidedBy === null && ['engagement_created', 'stage_changed', 'engagement_reopened'].includes(event.type) && event.data.stage === 'active';

async function onlineProblems(address: ServerAddress, list: HistoryList, loaded: ReadonlySet<string>): Promise<string[]> {
  const problems: string[] = [];
  const named: { at: string; kind: 'engagement' | 'organization'; id: string }[] = [
    ...list.pastEngagements.flatMap((row) => {
      const id = isRecord(row.organization) ? row.organization.id : undefined;
      return typeof id === 'string' ? [{ at: `pastEngagements[${row.id}].organization`, kind: 'organization' as const, id }] : [];
    }),
    ...list.sources.map((row) => ({ at: `sources[${row.id}].engagementId`, kind: 'engagement' as const, id: String(row.engagementId) })),
    ...list.contractDates.map((row) => ({ at: `contractDates[${row.id}].engagementId`, kind: 'engagement' as const, id: String(row.engagementId) })),
    ...list.payments.flatMap((row) => (engagementIdPattern.test(String(row.engagement)) ? [{ at: `payments[${row.id}].engagement`, kind: 'engagement' as const, id: String(row.engagement) }] : [])),
  ];
  for (const { at, kind, id } of named) {
    const read = await callOperation<Result>(address, 'read_subject', { subject: { kind, id } });
    if (read.status !== 'ok') problems.push(`${at}: ${typeof read.rule === 'string' ? read.rule : 'not_found'}`);
    else if (isRecord(read.state) && read.state.createdInError === true) problems.push(`${at}: created_in_error`);
  }
  for (const row of list.contractDates) {
    const read = await callOperation<Result>(address, 'read_events', { subject: { kind: 'engagement', id: row.engagementId } });
    const events = Array.isArray(read.events) ? (read.events as StoredEvent[]) : [];
    const active = events.find(madeActive);
    const inForce = events.filter((event) => event.type === 'contract_date_set' && event.voidedBy === null).at(-1);
    if (active && String(row.date) > dateIn(active.storedAt, timeZone)) problems.push(`contractDates[${row.id}].date: after_became_active`);
    else if (inForce?.data.date === row.date && !loaded.has(keyOf('contractDates', row.id))) problems.push(`contractDates[${row.id}].date: no_change`);
  }
  return problems;
}

type ReceiptEntry = { key: string; operation: string; input: unknown; result: Result | null };
type Receipt = { history: 1; writes: ReceiptEntry[] };

function readReceipt(path: string): Receipt {
  if (!existsSync(path)) return { history: 1, writes: [] };
  return JSON.parse(readFileSync(path, 'utf8')) as Receipt;
}

function saveReceipt(path: string, receipt: Receipt): void {
  writeFileSync(`${path}.partial`, `${JSON.stringify(receipt, null, 2)}\n`);
  renameSync(`${path}.partial`, path);
}

class Stopped extends Error {}

type Loader = { send(key: string, operation: string, build: () => Promise<unknown>): Promise<Result> };

function loader(address: ServerAddress, receiptPath: string): Loader {
  const receipt = readReceipt(receiptPath);
  return {
    async send(key, operation, build) {
      const recorded = receipt.writes.find((entry) => entry.key === key);
      const replay = recorded !== undefined && (recorded.result === null || recorded.result.status === 'accepted');
      const input = replay ? recorded.input : await build();
      const entry: ReceiptEntry = { key, operation, input, result: null };
      receipt.writes = [...receipt.writes.filter((other) => other.key !== key), entry];
      saveReceipt(receiptPath, receipt);
      const result = await callOperation<Result>(address, operation, input);
      entry.result = result;
      saveReceipt(receiptPath, receipt);
      if (result.status !== 'accepted') {
        console.log(`The server rejected ${key}; nothing more was sent. Correct the list and run the load again.`);
        console.log(`  ${operation} ${JSON.stringify(input)}`);
        console.log(`  ${JSON.stringify(result)}`);
        throw new Stopped();
      }
      return result;
    },
  };
}

async function versionOf(address: ServerAddress, subject: { kind: string; id: string }): Promise<number> {
  const read = await callOperation<Result>(address, 'read_events', { subject, after: Number.MAX_SAFE_INTEGER });
  return typeof read.version === 'number' ? read.version : 0;
}

function createdId(result: Result): string {
  const events = result.events as { subject: { id: string } }[];
  return events[0]?.subject.id ?? '';
}

const keyOf = (section: string, id: string) => `history:${section}:${id}`;
const confirm = (row: Row) => (row.confirmNewSource === true ? { confirmNewSource: true } : {});

async function load(address: ServerAddress, list: HistoryList, receiptPath: string): Promise<void> {
  const out = loader(address, receiptPath);
  for (const row of list.spends) {
    await out.send(keyOf('spends', row.id), 'add_spend', async () => ({
      source: row.source,
      version: await versionOf(address, { kind: 'source', id: sourceSlug(String(row.source)) }),
      idempotencyKey: keyOf('spends', row.id),
      date: row.date,
      amount: row.amount,
      description: row.description,
      ...confirm(row),
    }));
  }
  const created = new Map<string, string>();
  const organizations = new Map<string, string>();
  for (const row of list.pastEngagements) {
    const given = row.organization as { id?: string; name?: string };
    let organizationId = given.id ?? organizations.get(given.name ?? '');
    if (organizationId === undefined) {
      const key = keyOf('pastEngagements', `${row.id}:organization`);
      const result = await out.send(key, 'append_events', () =>
        Promise.resolve({ subject: { kind: 'organization' }, version: 0, idempotencyKey: key, events: [{ type: 'organization_created', data: { name: given.name } }] }),
      );
      organizationId = createdId(result);
      organizations.set(given.name ?? '', organizationId);
    }
    const key = keyOf('pastEngagements', row.id);
    const result = await out.send(key, 'append_events', () =>
      Promise.resolve({
        subject: { kind: 'engagement' },
        version: 0,
        idempotencyKey: key,
        events: [
          { type: 'engagement_created', data: { organizationId, name: row.name, engagementType: row.engagementType, stage: 'active', source: row.source, ...confirm(row) } },
          { type: 'engagement_closed', data: { closeReason: 'completed' } },
          { type: 'contract_date_set', data: { date: row.contractDate } },
        ],
      }),
    );
    created.set(row.id, createdId(result));
  }
  const engagementWrite = (section: string, row: Row, id: string, events: unknown[]) =>
    out.send(keyOf(section, row.id), 'append_events', async () => ({
      subject: { kind: 'engagement', id },
      version: await versionOf(address, { kind: 'engagement', id }),
      idempotencyKey: keyOf(section, row.id),
      events,
    }));
  for (const row of list.sources) {
    await engagementWrite('sources', row, String(row.engagementId), [{ type: 'engagement_changed', data: { source: row.source, ...confirm(row) } }]);
  }
  for (const row of list.contractDates) {
    await engagementWrite('contractDates', row, String(row.engagementId), [{ type: 'contract_date_set', data: { date: row.date } }]);
  }
  for (const row of list.payments) {
    const id = created.get(String(row.engagement)) ?? String(row.engagement);
    await out.send(keyOf('payments', row.id), 'add_payment', async () => ({
      engagementId: id,
      version: await versionOf(address, { kind: 'engagement', id }),
      idempotencyKey: keyOf('payments', row.id),
      date: row.date,
      net: row.net,
      ...(row.gross === undefined ? {} : { gross: row.gross }),
    }));
  }
}

function printProblems(problems: readonly string[]): void {
  console.log(`The list is not valid: ${String(problems.length)} ${problems.length === 1 ? 'problem' : 'problems'}. Nothing was written.`);
  for (const problem of problems) console.log(`  ${problem}`);
}

export async function runHistory(args: readonly string[], env: Env): Promise<number> {
  const { values, positionals } = parseArgs({ args: [...args], options: { check: { type: 'boolean' } }, allowPositionals: true });
  const path = positionals[0];
  if (path === undefined || positionals.length > 1) throw new UsageError('history needs a list');
  if (!existsSync(path)) {
    console.log(`The list does not exist: ${path}`);
    return 1;
  }
  const checked = checkHistoryList(readFileSync(path, 'utf8'), todayIn(new Date(), timeZone));
  if (!checked.ok) {
    printProblems(checked.problems);
    return 1;
  }
  const config = readConfig(env, repoRoot);
  const address = localServer(config.host, config.port);
  const receiptPath = `${resolve(path)}.receipt.json`;
  const loaded = new Set(readReceipt(receiptPath).writes.flatMap((entry) => (entry.result?.status === 'accepted' ? [entry.key] : [])));
  const online = await onlineProblems(address, checked.list, loaded);
  if (online.length > 0) {
    printProblems(online);
    return 1;
  }
  if (values.check === true) {
    console.log(checked.report);
    return 0;
  }
  try {
    await load(address, checked.list, receiptPath);
  } catch (error) {
    if (error instanceof Stopped) return 5;
    throw error;
  }
  console.log(`History loaded. Receipt: ${receiptPath}`);
  return 0;
}
