import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { bogota, settableClock } from '../../support/clock.ts';
import { copyImportFixtures, removeTempFolders, withImportOwner } from '../../support/import-setup.ts';
import type { ImportOwner, ImportTree } from '../../support/import-setup.ts';
import { runCli } from '../../support/run-cli.ts';

afterEach(removeTempFolders);

const valid = ['harbor-goods', 'harbor-goods-ads', 'maple-prospect', 'quiet-studio'];

type Entry = { taskId: string; engagementId: string; title: string; level: number; waitingOn?: unknown };
type Standup = {
  dayList: Entry[];
  alerts?: { kind: string; id?: string }[];
  engagements: { engagementId: string; stage: string; latestLogEntry?: { text: string }; recurring?: { text: string }[]; channels?: { channels: { channelId: string }[] }[] }[];
};
type Brief = { mainChannel?: { channelId: string }; contacts: { channels?: { channelId: string }[] }[] };

async function loadAll(owner: ImportOwner, tree: ImportTree): Promise<Record<string, string>> {
  const ids: Record<string, string> = {};
  for (const name of valid) {
    const run = await runCli(['import', join(tree.manifests, `${name}.json`), '--projects', tree.projects], owner.env);
    expect(run.code, run.stdout + run.stderr).toBe(0);
    ids[name] = (JSON.parse(readFileSync(join(tree.manifests, `${name}.loaded.json`), 'utf8')) as { engagementId: string }).engagementId;
  }
  return ids;
}

function entry(standup: Standup, engagementId: string | undefined, title: string): Entry | undefined {
  return standup.dayList.find((item) => item.engagementId === engagementId && item.title.startsWith(title));
}

describe('the imported state works with the daily flow from day one', () => {
  test('deadlines and follow-ups on their dates, no stale alerts, every channel to check', async () => {
    const clock = settableClock(bogota('2026-12-05', '10:00'));
    const tree = copyImportFixtures();
    await withImportOwner(
      async (owner) => {
        const ids = await loadAll(owner, tree);
        const read = async (date: string, time: string): Promise<Standup> => {
          clock.set(bogota(date, time));
          const result = await owner.call('standup', {});
          expect(result.status).toBe('ok');
          return result as unknown as Standup;
        };

        const saturday = await read('2026-12-05', '11:00');
        expect(entry(saturday, ids['harbor-goods'], 'Entregar el tema nuevo')?.level).toBe(4);
        const alerts = saturday.alerts ?? [];
        for (const id of Object.values(ids)) expect(alerts).not.toContainEqual({ kind: 'no_log_entry', id });
        const channelIds = new Set<string>();
        for (const id of [ids['harbor-goods'], ids['harbor-goods-ads'], ids['maple-prospect']]) {
          const brief = (await owner.call('engagement_brief', { engagementId: id })) as unknown as Brief;
          if (brief.mainChannel) channelIds.add(brief.mainChannel.channelId);
          for (const contact of brief.contacts) for (const channel of contact.channels ?? []) channelIds.add(channel.channelId);
        }
        expect(channelIds.size).toBe(3);
        const listed = new Set(saturday.engagements.flatMap((block) => (block.channels ?? []).flatMap((group) => group.channels.map((channel) => channel.channelId))));
        for (const channelId of channelIds) {
          expect(listed.has(channelId), channelId).toBe(true);
          expect(alerts).toContainEqual({ kind: 'channel_not_checked', id: channelId });
        }
        for (const block of saturday.engagements.filter((item) => item.stage !== 'paused')) {
          expect(block.latestLogEntry?.text, block.engagementId).toMatch(/^Importado de bitacora\.md; ficha actualizada el \d{4}-\d{2}-\d{2}$/);
        }

        const tuesday = await read('2026-12-08', '09:00');
        expect(entry(tuesday, ids['harbor-goods-ads'], 'Seguimiento a Rita Example')?.level).toBe(2);
        expect(entry(tuesday, ids['maple-prospect'], 'Seguimiento a Leo Example')).toBeUndefined();

        const wednesday = await read('2026-12-09', '09:00');
        expect(entry(wednesday, ids['maple-prospect'], 'Seguimiento a Leo Example')?.level).toBe(5);

        for (const standup of [saturday, tuesday, wednesday]) {
          for (const item of standup.dayList) expect(item.waitingOn ?? null).toBeNull();
          const shop = standup.engagements.find((block) => block.engagementId === ids['harbor-goods']);
          expect(shop?.recurring).toEqual([expect.objectContaining({ text: 'Informe semanal cada viernes' })]);
        }
      },
      { now: clock.now },
    );
  });
});
