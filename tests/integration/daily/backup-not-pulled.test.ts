import { describe, expect, test } from 'vitest';
import { withAuthOwner } from '../../support/auth.ts';
import { download } from '../../support/backups.ts';
import { bogota, settableClock } from '../../support/clock.ts';
import { withOwner } from '../../support/doors.ts';
import type { DoorClient } from '../../support/doors.ts';

type Alert = { kind: string; lastPulled?: string | null };

async function notPulledAlert(client: DoorClient): Promise<Alert | undefined> {
  const standup = (await client.call('standup', {})) as unknown as { alerts?: Alert[] };
  return standup.alerts?.find((alert) => alert.kind === 'backup_not_pulled');
}

describe('backup_not_pulled (US3-7, FR-022, SC-009)', () => {
  test('raised 2 calendar days after the first backup with no pull, cleared by a pull, back 2 days later', async () => {
    const clock = settableClock(bogota('2026-12-07'));
    await withAuthOwner(
      async (doors) => {
        expect(await notPulledAlert(doors.http)).toBeUndefined();
        clock.set(bogota('2026-12-08'));
        expect(await notPulledAlert(doors.http)).toBeUndefined();
        clock.set(bogota('2026-12-09'));
        expect(await notPulledAlert(doors.mcp)).toEqual({ kind: 'backup_not_pulled' });

        const latest = await download(doors.owner.port);
        const name = latest.headers.get('x-devos-backup-name') ?? '';
        const sha256 = latest.headers.get('x-devos-backup-sha256') ?? '';
        expect((await doors.http.post('/backups/pulled', JSON.stringify({ name, sha256 }))).status).toBe(200);
        expect(await notPulledAlert(doors.http)).toBeUndefined();

        clock.set(bogota('2026-12-10'));
        expect(await notPulledAlert(doors.http)).toBeUndefined();
        clock.set(bogota('2026-12-11'));
        expect(await notPulledAlert(doors.http)).toEqual({ kind: 'backup_not_pulled', lastPulled: '2026-12-09' });
      },
      { now: clock.now },
    );
  });

  test('a server without authentication never raises it', async () => {
    const clock = settableClock(bogota('2026-12-07'));
    await withOwner(
      async (doors) => {
        await doors.http.call('standup', {});
        clock.set(bogota('2026-12-20'));
        expect(await notPulledAlert(doors.http)).toBeUndefined();
      },
      { now: clock.now },
    );
  });
});
