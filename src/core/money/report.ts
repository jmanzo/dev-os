import type Database from 'better-sqlite3';
import { allEngagementIds, engagementState, organizationState, versionOf } from '../crm/lookups.ts';
import { normalize } from '../crm/vocabulary.ts';
import { dateIn } from '../daily/calendar.ts';
import type { Subject } from '../events/subject.ts';
import { acquisitionCostText, formatDollars, roiText } from './amounts.ts';
import { sourceSlug } from './source.ts';

export type EngagementFact = {
  id: string;
  organizationId: string;
  source: string | null;
  createdSequence: number;
  recordedAt: string;
  contractDate: string | null;
};
export type PaymentFact = { engagementId: string; date: string; netCents: number };
export type SpendFact = { source: string; date: string; amountCents: number };
export type Facts = { engagements: EngagementFact[]; payments: PaymentFact[]; spends: SpendFact[]; versions: Record<string, number> };
export type Period = { from: string | null; to: string | null };

export type ReportRow = {
  source: string | null;
  subject: Subject | null;
  version: number | null;
  spend: string;
  prospects: number;
  acquisitions: number;
  acquisitionCost: string;
  netReceived: string;
  roi: string;
};

export type AcquisitionReport = { status: 'ok'; period: Period; rows: ReportRow[] };

type Totals = { spendCents: number; prospects: number; acquisitions: number; netCents: number; seen: boolean };

function inPeriod(date: string, period: Period): boolean {
  return (period.from === null || date >= period.from) && (period.to === null || date <= period.to);
}

function keyOf(source: string | null): string | null {
  if (source === null) return null;
  const normalized = normalize(source);
  return normalized === '' ? null : normalized;
}

function firstContracts(engagements: readonly EngagementFact[]): EngagementFact[] {
  const first = new Map<string, EngagementFact>();
  for (const engagement of engagements) {
    if (engagement.contractDate === null) continue;
    const current = first.get(engagement.organizationId);
    const earlier =
      current === undefined ||
      engagement.contractDate < (current.contractDate ?? '') ||
      (engagement.contractDate === current.contractDate && engagement.createdSequence < current.createdSequence);
    if (earlier) first.set(engagement.organizationId, engagement);
  }
  return [...first.values()];
}

function compareRows(a: ReportRow & { netCents: number }, b: ReportRow & { netCents: number }): number {
  if (a.source === null) return b.source === null ? 0 : 1;
  if (b.source === null) return -1;
  if (a.netCents !== b.netCents) return b.netCents - a.netCents;
  return a.source < b.source ? -1 : a.source > b.source ? 1 : 0;
}

export function buildReport(facts: Facts, period: Period, timeZone: string): { rows: ReportRow[] } {
  const totals = new Map<string | null, Totals>();
  const add = (key: string | null, change: Partial<Omit<Totals, 'seen'>>) => {
    const current = totals.get(key) ?? { spendCents: 0, prospects: 0, acquisitions: 0, netCents: 0, seen: false };
    totals.set(key, {
      spendCents: current.spendCents + (change.spendCents ?? 0),
      prospects: current.prospects + (change.prospects ?? 0),
      acquisitions: current.acquisitions + (change.acquisitions ?? 0),
      netCents: current.netCents + (change.netCents ?? 0),
      seen: true,
    });
  };
  for (const spend of facts.spends) {
    if (inPeriod(spend.date, period)) add(keyOf(spend.source), { spendCents: spend.amountCents });
  }
  const sourceOf = new Map(facts.engagements.map((engagement) => [engagement.id, keyOf(engagement.source)]));
  for (const engagement of facts.engagements) {
    if (inPeriod(dateIn(engagement.recordedAt, timeZone), period)) add(keyOf(engagement.source), { prospects: 1 });
  }
  for (const engagement of firstContracts(facts.engagements)) {
    if (engagement.contractDate !== null && inPeriod(engagement.contractDate, period)) add(keyOf(engagement.source), { acquisitions: 1 });
  }
  for (const payment of facts.payments) {
    if (!sourceOf.has(payment.engagementId) || !inPeriod(payment.date, period)) continue;
    add(sourceOf.get(payment.engagementId) ?? null, { netCents: payment.netCents });
  }
  const rows = [...totals.entries()]
    .filter(([, entry]) => entry.seen)
    .map(([source, entry]) => {
      const slug = source === null ? '' : sourceSlug(source);
      return {
        source,
        subject: slug === '' ? null : { kind: 'source' as const, id: slug },
        version: slug === '' ? null : (facts.versions[slug] ?? 0),
        spend: formatDollars(entry.spendCents),
        prospects: entry.prospects,
        acquisitions: entry.acquisitions,
        acquisitionCost: acquisitionCostText(entry.spendCents, entry.acquisitions),
        netReceived: formatDollars(entry.netCents),
        roi: roiText(entry.netCents, entry.spendCents),
        netCents: entry.netCents,
      };
    })
    .sort(compareRows);
  return { rows: rows.map(({ source, subject, version, spend, prospects, acquisitions, acquisitionCost, netReceived, roi }) => ({ source, subject, version, spend, prospects, acquisitions, acquisitionCost, netReceived, roi })) };
}

type MoneyRow = { subject_id: string; data: string };

const inEffect = (type: string) =>
  `SELECT e.subject_id, e.data FROM event e WHERE e.event_type = '${type}' AND NOT EXISTS (SELECT 1 FROM event v WHERE v.voids = e.sequence) ORDER BY e.sequence`;

export function contractDateOf(engagement: { givenContractDate: string | null; becameActiveAt: string | null }, timeZone: string): string | null {
  return engagement.givenContractDate ?? (engagement.becameActiveAt === null ? null : dateIn(engagement.becameActiveAt, timeZone));
}

export function gatherFacts(db: Database.Database, timeZone: string): Facts {
  const engagements: EngagementFact[] = [];
  const liveOrganizations = new Map<string, boolean>();
  for (const id of allEngagementIds(db)) {
    const state = engagementState(db, id);
    if (!state || state.createdInError) continue;
    const live = liveOrganizations.get(state.organizationId) ?? organizationState(db, state.organizationId)?.createdInError === false;
    liveOrganizations.set(state.organizationId, live);
    if (!live) continue;
    engagements.push({
      id,
      organizationId: state.organizationId,
      source: state.source,
      createdSequence: Number(id.split('_')[1]),
      recordedAt: state.recordedAt,
      contractDate: contractDateOf(state, timeZone),
    });
  }
  const live = new Set(engagements.map((engagement) => engagement.id));
  const payments = (db.prepare(inEffect('payment_added')).all() as MoneyRow[])
    .filter((row) => live.has(row.subject_id))
    .map((row) => {
      const data = JSON.parse(row.data) as { date: string; netCents: number };
      return { engagementId: row.subject_id, date: data.date, netCents: data.netCents };
    });
  const spends = (db.prepare(inEffect('spend_added')).all() as MoneyRow[]).map((row) => {
    const data = JSON.parse(row.data) as { date: string; amountCents: number; source: string };
    return { source: data.source, date: data.date, amountCents: data.amountCents };
  });
  const versions: Record<string, number> = {};
  for (const source of new Set([...spends.map((spend) => spend.source), ...engagements.flatMap((engagement) => engagement.source ?? [])])) {
    const slug = sourceSlug(source);
    if (slug !== '') versions[slug] = versionOf(db, { kind: 'source', id: slug });
  }
  return { engagements, payments, spends, versions };
}

export function acquisitionReport(db: Database.Database, period: Period, timeZone: string): AcquisitionReport {
  return { status: 'ok', period, rows: buildReport(gatherFacts(db, timeZone), period, timeZone).rows };
}
