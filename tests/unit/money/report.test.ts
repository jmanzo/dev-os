import { describe, expect, test } from 'vitest';
import { buildReport } from '../../../src/core/money/report.ts';
import type { Facts } from '../../../src/core/money/report.ts';

const timeZone = 'America/Bogota';
const allTime = { from: null, to: null };
const at = (date: string) => new Date(`${date}T09:00:00.000-05:00`).toISOString();

let sequence = 0;
function engagement(organizationId: string, source: string | null, recorded: string, contractDate: string | null, id?: string) {
  sequence += 1;
  return { id: id ?? `eng_${String(sequence)}`, organizationId, source, createdSequence: sequence, recordedAt: at(recorded), contractDate };
}

function facts(partial: Partial<Facts>): Facts {
  return { engagements: [], payments: [], spends: [], versions: {}, ...partial };
}

function rowOf(result: ReturnType<typeof buildReport>, source: string | null) {
  return result.rows.find((row) => row.source === source);
}

describe('buildReport (US2)', () => {
  test('empty facts give no rows', () => {
    expect(buildReport(facts({}), allTime, timeZone)).toEqual({ rows: [] });
  });

  test('spend, acquisitions and net give acquisition cost and ROI', () => {
    const engagements = ['org_1', 'org_2', 'org_3', 'org_4'].map((org) => engagement(org, 'upwork', '2026-03-01', '2026-04-01'));
    const result = buildReport(
      facts({
        engagements,
        spends: [{ source: 'upwork', date: '2026-03-01', amountCents: 40000 }],
        payments: engagements.map((entry) => ({ engagementId: entry.id, date: '2026-05-01', netCents: 110000 })),
        versions: { upwork: 812 },
      }),
      allTime,
      timeZone,
    );
    expect(result.rows).toEqual([
      { source: 'upwork', subject: { kind: 'source', id: 'upwork' }, version: 812, spend: '400.00', prospects: 4, acquisitions: 4, acquisitionCost: '100.00', netReceived: '4400.00', roi: '10.0x' },
    ]);
  });

  test('payments with no spend: ROI n/a, acquisition cost 0.00', () => {
    const entry = engagement('org_1', 'referral', '2026-03-01', '2026-03-02');
    const row = rowOf(buildReport(facts({ engagements: [entry], payments: [{ engagementId: entry.id, date: '2026-03-10', netCents: 5000 }] }), allTime, timeZone), 'referral');
    expect(row).toMatchObject({ spend: '0.00', acquisitions: 1, acquisitionCost: '0.00', roi: 'n/a', version: 0 });
  });

  test('spend with no acquisitions and no payments: acquisition cost n/a, ROI -1.0x', () => {
    const row = rowOf(buildReport(facts({ spends: [{ source: 'ads', date: '2026-03-01', amountCents: 2000 }] }), allTime, timeZone), 'ads');
    expect(row).toMatchObject({ spend: '20.00', prospects: 0, acquisitions: 0, acquisitionCost: 'n/a', netReceived: '0.00', roi: '-1.0x' });
  });

  test("an organization's first contract is its acquisition; later engagements keep their payments", () => {
    const first = engagement('org_1', 'upwork', '2026-01-10', '2026-02-01');
    const later = engagement('org_1', 'referral', '2026-05-10', '2026-06-01');
    const result = buildReport(
      facts({
        engagements: [first, later],
        payments: [
          { engagementId: first.id, date: '2026-03-01', netCents: 1000 },
          { engagementId: later.id, date: '2026-07-01', netCents: 3000 },
        ],
      }),
      allTime,
      timeZone,
    );
    expect(rowOf(result, 'upwork')).toMatchObject({ acquisitions: 1, netReceived: '10.00' });
    expect(rowOf(result, 'referral')).toMatchObject({ acquisitions: 0, netReceived: '30.00' });
  });

  test('two engagements with the same earliest contract date: one acquisition, the earlier created', () => {
    const first = engagement('org_1', 'upwork', '2026-01-10', '2026-02-01');
    const second = engagement('org_1', 'referral', '2026-01-11', '2026-02-01');
    const result = buildReport(facts({ engagements: [second, first] }), allTime, timeZone);
    expect(rowOf(result, 'upwork')?.acquisitions).toBe(1);
    expect(rowOf(result, 'referral')?.acquisitions).toBe(0);
  });

  test('engagements with no source give one row with no subject, last', () => {
    const result = buildReport(
      facts({ engagements: [engagement('org_1', null, '2026-01-10', null), engagement('org_2', null, '2026-01-11', null), engagement('org_3', 'upwork', '2026-01-12', null)] }),
      allTime,
      timeZone,
    );
    expect(result.rows.at(-1)).toEqual({ source: null, subject: null, version: null, spend: '0.00', prospects: 2, acquisitions: 0, acquisitionCost: 'n/a', netReceived: '0.00', roi: 'n/a' });
  });

  test('spend sources are compared by their normalized text', () => {
    const result = buildReport(
      facts({ spends: [{ source: 'Upwork', date: '2026-03-01', amountCents: 100 }, { source: 'upwork', date: '2026-03-02', amountCents: 200 }] }),
      allTime,
      timeZone,
    );
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({ source: 'upwork', spend: '3.00' });
  });

  test('a period counts spends, payments, acquisitions and prospects dated in it, bounds included', () => {
    const june = engagement('org_1', 'upwork', '2026-06-20', '2026-08-12');
    const july = engagement('org_2', 'upwork', '2026-07-01', null);
    const input = facts({
      engagements: [june, july],
      spends: [
        { source: 'upwork', date: '2026-06-30', amountCents: 100 },
        { source: 'upwork', date: '2026-07-01', amountCents: 200 },
        { source: 'upwork', date: '2026-09-30', amountCents: 400 },
        { source: 'ads', date: '2026-10-01', amountCents: 800 },
      ],
      payments: [
        { engagementId: june.id, date: '2026-09-30', netCents: 1000 },
        { engagementId: june.id, date: '2026-10-01', netCents: 2000 },
      ],
    });
    const third = buildReport(input, { from: '2026-07-01', to: '2026-09-30' }, timeZone);
    expect(third.rows).toEqual([expect.objectContaining({ source: 'upwork', spend: '6.00', prospects: 1, acquisitions: 1, netReceived: '10.00' })]);
    const juneOnly = buildReport(input, { from: '2026-06-01', to: '2026-06-30' }, timeZone);
    expect(rowOf(juneOnly, 'upwork')).toMatchObject({ prospects: 1, acquisitions: 0, spend: '1.00' });
    expect(buildReport(input, { from: '2026-10-01', to: null }, timeZone).rows.map((row) => row.source)).toEqual(['upwork', 'ads']);
    expect(buildReport(input, { from: null, to: '2026-05-31' }, timeZone).rows).toEqual([]);
  });

  test('ten prospects recorded in a period, two acquired in it', () => {
    const engagements = Array.from({ length: 10 }, (_, index) => engagement(`org_${String(index)}`, 'upwork', '2026-07-05', index < 2 ? '2026-08-01' : null));
    expect(rowOf(buildReport(facts({ engagements }), { from: '2026-07-01', to: '2026-09-30' }, timeZone), 'upwork')).toMatchObject({ prospects: 10, acquisitions: 2 });
  });

  test('a prospect is dated by its recordedAt in the time zone', () => {
    const late = { ...engagement('org_1', 'upwork', '2026-06-30', null), recordedAt: '2026-07-01T03:00:00.000Z' };
    expect(rowOf(buildReport(facts({ engagements: [late] }), { from: '2026-06-30', to: '2026-06-30' }, timeZone), 'upwork')?.prospects).toBe(1);
  });

  test('rows are ordered by net received, then source name, no source last', () => {
    const a = engagement('org_1', 'beta', '2026-01-01', null);
    const b = engagement('org_2', 'alpha', '2026-01-01', null);
    const c = engagement('org_3', 'gamma', '2026-01-01', null);
    const d = engagement('org_4', null, '2026-01-01', null);
    const result = buildReport(
      facts({ engagements: [a, b, c, d], payments: [{ engagementId: c.id, date: '2026-02-01', netCents: 100 }, { engagementId: d.id, date: '2026-02-01', netCents: 900 }] }),
      allTime,
      timeZone,
    );
    expect(result.rows.map((row) => row.source)).toEqual(['gamma', 'alpha', 'beta', null]);
  });
});
