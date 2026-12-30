import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { checkHistoryList } from '../../../src/cli/history.ts';

const fixture = (name: string) => readFileSync(fileURLToPath(new URL(`../../../fixtures/history_list/${name}`, import.meta.url)), 'utf8');
const today = '2026-12-03';
const valid = () => JSON.parse(fixture('history.json')) as Record<string, Record<string, unknown>[]>;

function problemsOf(list: unknown): string[] {
  const result = checkHistoryList(JSON.stringify(list), today);
  return result.ok ? [] : result.problems;
}

describe('checkHistoryList (offline, R9)', () => {
  test('the valid fixture is ok, with counts and totals per section', () => {
    const result = checkHistoryList(fixture('history.json'), today);
    if (!result.ok) throw new Error(result.problems.join('\n'));
    expect(result.report).toContain('spends: 4, $109.96');
    expect(result.report).toContain('payments: 4, $1,290.00 net, 1 with gross');
    expect(result.report).toContain('pastEngagements: 2');
    expect(result.report).toContain('Example Pottery Co');
  });

  test('the bad fixture lists its three problems in one run', () => {
    const result = checkHistoryList(fixture('history.bad.json'), today);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.problems).toEqual(['spends[s-02].description: too_long: 120', 'payments[p-02].date: in_future', 'payments[p-04].engagement: unknown_reference']);
  });

  test('duplicate IDs, gross below net, a comma in an amount and a missing contract date', () => {
    const list = valid();
    list.spends?.push({ ...list.spends[0], id: 's-01' });
    const payment = list.payments?.[0];
    if (payment) payment.gross = '400.00';
    const spend = list.spends?.[2];
    if (spend) spend.amount = '1,000';
    const past = list.pastEngagements?.[0];
    if (past) delete past.contractDate;
    expect(problemsOf(list)).toEqual([
      'spends[s-03].amount: wrong_kind',
      'spends[s-01].id: duplicate_id',
      'pastEngagements[pe-01].contractDate: missing',
      'payments[p-01].gross: gross_below_net',
    ]);
  });

  test('shape errors: another version, a missing section, not JSON', () => {
    expect(problemsOf({ ...valid(), history: 2 })).toEqual(['history: one_of: 1']);
    const withoutSources: Record<string, unknown> = valid();
    delete withoutSources.sources;
    expect(problemsOf(withoutSources)).toEqual(['sources: missing']);
    const result = checkHistoryList('{ not json', today);
    expect(result.ok ? [] : result.problems).toEqual(['list: not_json']);
  });

  test('other row rules: an unknown field, an engagement type, a zero amount, a bad ID', () => {
    const list = valid();
    const spend = list.spends?.[0];
    if (spend) {
      spend.colour = 'red';
      spend.amount = '0';
    }
    const past = list.pastEngagements?.[1];
    if (past) past.engagementType = 'retainer';
    const source = list.sources?.[0];
    if (source) source.engagementId = 'org_1';
    expect(problemsOf(list)).toEqual([
      'spends[s-01].colour: not_defined',
      'spends[s-01].amount: out_of_range: 1-100000000',
      'pastEngagements[pe-02].engagementType: one_of: scoped, ongoing',
      'sources[src-01].engagementId: wrong_kind',
    ]);
  });
});
