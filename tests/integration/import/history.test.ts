import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { bogota } from '../../support/clock.ts';
import { removeTempFolders, tempFolder, withImportOwner } from '../../support/import-setup.ts';
import type { ImportOwner } from '../../support/import-setup.ts';
import { runCli } from '../../support/run-cli.ts';

afterEach(removeTempFolders);

const fixtures = fileURLToPath(new URL('../../../fixtures/history_list', import.meta.url));

type Clock = { at: string };

function copied(name: string): string {
  const path = join(tempFolder(), name);
  copyFileSync(join(fixtures, name), path);
  return path;
}

function edited(edit: (list: Record<string, Record<string, unknown>[]>) => void): string {
  const list = JSON.parse(readFileSync(join(fixtures, 'history.json'), 'utf8')) as Record<string, Record<string, unknown>[]>;
  edit(list);
  const path = join(tempFolder(), 'history.json');
  writeFileSync(path, JSON.stringify(list, null, 2));
  return path;
}

async function setUp(owner: ImportOwner, clock: Clock): Promise<void> {
  clock.at = bogota('2026-11-20');
  const accepted = { status: 'accepted' };
  expect(await owner.call('append_events', { subject: { kind: 'organization' }, version: 0, idempotencyKey: 'k-h-org', events: [{ type: 'organization_created', data: { name: 'Northwind Example Co' } }] })).toMatchObject({ events: [{ subject: { id: 'org_1' } }] });
  expect(
    await owner.call('append_events', {
      subject: { kind: 'engagement' },
      version: 0,
      idempotencyKey: 'k-h-eng',
      events: [{ type: 'engagement_created', data: { organizationId: 'org_1', name: 'Store rebuild', engagementType: 'scoped', stage: 'contacted', source: 'upwork' } }],
    }),
  ).toMatchObject({ events: [{ subject: { id: 'eng_2' } }] });
  expect(await owner.call('append_events', { subject: { kind: 'engagement', id: 'eng_2' }, version: 2, idempotencyKey: 'k-h-active', events: [{ type: 'stage_changed', data: { stage: 'active' } }] })).toMatchObject(accepted);
  expect(
    await owner.call('append_events', {
      subject: { kind: 'engagement' },
      version: 0,
      idempotencyKey: 'k-h-eng-2',
      events: [{ type: 'engagement_created', data: { organizationId: 'org_1', name: 'Retainer', engagementType: 'ongoing', stage: 'paused' } }],
    }),
  ).toMatchObject({ events: [{ subject: { id: 'eng_4' } }] });
  clock.at = bogota('2026-12-03');
}

function withHistoryOwner(fn: (owner: ImportOwner) => Promise<void>): Promise<void> {
  const clock: Clock = { at: bogota('2026-12-03') };
  return withImportOwner(async (owner) => {
    await setUp(owner, clock);
    await fn(owner);
  }, { now: () => new Date(clock.at) });
}

type Row = { source: string | null; spend: string; acquisitions: number; netReceived: string };

describe('devos history loads the history list once (US3)', () => {
  test('check, load, rerun, and the report matches the list', async () => {
    await withHistoryOwner(async (owner) => {
      const list = copied('history.json');
      const before = owner.eventCount();
      const checked = await runCli(['history', list, '--check'], owner.env);
      expect(checked.code, checked.stdout + checked.stderr).toBe(0);
      expect(checked.stdout).toContain('spends: 4, $109.96');
      expect(checked.stdout).toContain('payments: 4, $1,290.00 net, 1 with gross');
      expect(owner.eventCount()).toBe(before);

      const loaded = await runCli(['history', list], owner.env);
      expect(loaded.code, loaded.stdout + loaded.stderr).toBe(0);
      expect(existsSync(`${list}.receipt.json`)).toBe(true);
      const after = owner.eventCount();
      expect(after).toBeGreaterThan(before);

      const again = await runCli(['history', list], owner.env);
      expect(again.code, again.stdout + again.stderr).toBe(0);
      expect(owner.eventCount()).toBe(after);

      const report = (await owner.call('acquisition_report', {})) as unknown as { rows: Row[] };
      const row = (source: string) => report.rows.find((entry) => entry.source === source);
      expect(row('upwork')).toMatchObject({ spend: '59.96', acquisitions: 1, netReceived: '780.00' });
      expect(row('referral')).toMatchObject({ spend: '50.00', acquisitions: 1, netReceived: '510.00' });

      const past = (await owner.call('read_subject', { subject: { kind: 'organization', id: 'org_1' } })) as unknown as { state: { engagements: { name: string; stage: string; hasContract: boolean }[] } };
      expect(past.state.engagements.find((engagement) => engagement.name === 'Northwind landing')).toMatchObject({ stage: 'closed', hasContract: true });
    });
  });

  test('an invalid list prints every problem and writes nothing', async () => {
    await withHistoryOwner(async (owner) => {
      const before = owner.eventCount();
      const run = await runCli(['history', copied('history.bad.json'), '--check'], owner.env);
      expect(run.code, run.stdout + run.stderr).toBe(1);
      for (const problem of ['spends[s-02].description: too_long: 120', 'payments[p-02].date: in_future', 'payments[p-04].engagement: unknown_reference']) expect(run.stdout).toContain(problem);
      expect(owner.eventCount()).toBe(before);
    });
  });

  test('the online check: a contract date after the day the engagement became active, and an unknown engagement', async () => {
    await withHistoryOwner(async (owner) => {
      const list = edited((entries) => {
        entries.contractDates?.push({ id: 'cd-02', engagementId: 'eng_2', date: '2026-11-25' });
        entries.sources?.push({ id: 'src-02', engagementId: 'eng_404', source: 'upwork' });
      });
      const before = owner.eventCount();
      const run = await runCli(['history', list, '--check'], owner.env);
      expect(run.code, run.stdout + run.stderr).toBe(1);
      expect(run.stdout).toContain('contractDates[cd-02].date: after_became_active');
      expect(run.stdout).toContain('sources[src-02].engagementId: not_found');
      expect(owner.eventCount()).toBe(before);
    });
  });

  test('the online check: a contract date equal to the one in force', async () => {
    await withHistoryOwner(async (owner) => {
      const read = (await owner.call('read_events', { subject: { kind: 'engagement', id: 'eng_4' } })) as unknown as { version: number };
      expect(
        await owner.call('append_events', { subject: { kind: 'engagement', id: 'eng_4' }, version: read.version, idempotencyKey: 'k-h-cd', events: [{ type: 'contract_date_set', data: { date: '2026-07-01' } }] }),
      ).toMatchObject({ status: 'accepted' });
      const before = owner.eventCount();
      const run = await runCli(['history', copied('history.json'), '--check'], owner.env);
      expect(run.code, run.stdout + run.stderr).toBe(1);
      expect(run.stdout).toContain('contractDates[cd-01].date: no_change');
      expect(owner.eventCount()).toBe(before);
    });
  });

  test('a rerun cites the current version of a source that changed since the first run', async () => {
    await withHistoryOwner(async (owner) => {
      const list = edited((entries) => {
        const second = entries.spends?.[1];
        if (second) second.source = 'upwrok';
      });
      expect((await runCli(['history', list], owner.env)).code).toBe(5);
      const read = (await owner.call('read_events', { subject: { kind: 'source', id: 'upwork' } })) as unknown as { version: number };
      expect(
        await owner.call('add_spend', { source: 'upwork', version: read.version, idempotencyKey: 'k-h-hand', date: '2026-12-01', amount: '1.00', description: 'by hand' }),
      ).toMatchObject({ status: 'accepted' });
      const fixed = JSON.parse(readFileSync(list, 'utf8')) as Record<string, Record<string, unknown>[]>;
      const second = fixed.spends?.[1];
      if (second) second.source = 'upwork';
      writeFileSync(list, JSON.stringify(fixed, null, 2));
      const rerun = await runCli(['history', list], owner.env);
      expect(rerun.code, rerun.stdout + rerun.stderr).toBe(0);
    });
  });

  test('a rejected write stops the load; the rerun resumes from the receipt', async () => {
    await withHistoryOwner(async (owner) => {
      const list = edited((entries) => {
        const second = entries.spends?.[1];
        if (second) second.source = 'upwrok';
      });
      const run = await runCli(['history', list], owner.env);
      expect(run.code, run.stdout + run.stderr).toBe(5);
      expect(run.stdout).toContain('history:spends:s-02');
      expect(run.stdout).toContain('near_match');
      const spends = async () => ((await owner.call('read_events', { subject: { kind: 'source', id: 'upwork' } })) as unknown as { events: unknown[] }).events.length;
      expect(await spends()).toBe(1);

      const fixed = JSON.parse(readFileSync(list, 'utf8')) as Record<string, Record<string, unknown>[]>;
      const second = fixed.spends?.[1];
      if (second) second.confirmNewSource = true;
      writeFileSync(list, JSON.stringify(fixed, null, 2));
      const rerun = await runCli(['history', list], owner.env);
      expect(rerun.code, rerun.stdout + rerun.stderr).toBe(0);
      expect(await spends()).toBe(2);
      const report = (await owner.call('acquisition_report', {})) as unknown as { rows: Row[] };
      expect(report.rows.find((entry) => entry.source === 'referral')).toMatchObject({ netReceived: '510.00' });
    });
  });

  test('a bad configuration exits 2 and a stopped server exits 4, writing nothing', async () => {
    await withHistoryOwner(async (owner) => {
      const before = owner.eventCount();
      const list = copied('history.json');
      expect((await runCli(['history', list], { ...owner.env, DEVOS_PORT: '70000' })).code).toBe(2);
      expect(owner.eventCount()).toBe(before);
    });
    const stopped = await runCli(['history', copied('history.json'), '--check'], { DEVOS_PORT: '1', DEVOS_DATA_DIR: tmpdir(), DEVOS_BACKUP_DIR: join(tmpdir(), 'devos-test-none') });
    expect(stopped.code).toBe(4);
  });
});
