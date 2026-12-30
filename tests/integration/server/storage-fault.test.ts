import { afterEach, describe, expect, test, vi } from 'vitest';
import { withOwner } from '../../support/doors.ts';
import type { Doors } from '../../support/doors.ts';

const subject = { kind: 'engagement', id: 'eng-001' };
const secret = 'SECRET-DATA-9c1e';

function failing(version: number, key: string) {
  return {
    subject,
    version,
    idempotencyKey: key,
    events: [{ type: 'test_noted', data: { note: secret } }, { type: 'test_failing', data: {} }],
  };
}

function plant(doors: Doors): void {
  doors.owner.database.exec(
    `CREATE TEMP TRIGGER fail_test BEFORE INSERT ON main.event WHEN NEW.event_type = 'test_failing' BEGIN SELECT RAISE(ABORT, 'SQLITE_FULL at ${doors.dataDir}/devos.sqlite'); END;`,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe.each(['http', 'mcp'] as const)('a storage fault over the %s door (US3-6, FR-014)', (door) => {
  test('answers failed/not_stored without internals, logs to stderr, stores nothing, and recovers', async () => {
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await withOwner(async (doors) => {
      plant(doors);
      const before = doors.snapshot();
      let text: string;
      let signal: boolean;
      if (door === 'http') {
        const response = await doors.http.post('/operations/append_events', JSON.stringify(failing(0, 'k-fault-1')));
        text = response.text;
        signal = response.status === 500;
      } else {
        const output = await doors.mcp.callRaw('append_events', failing(0, 'k-fault-1'));
        text = JSON.stringify(output);
        signal = output.isError === true;
      }
      expect(signal).toBe(true);
      expect(text).toContain('not_stored');
      for (const leaked of ['SQLITE', doors.dataDir, secret]) expect(text).not.toContain(leaked);
      const printed = stderr.mock.calls.flat().join(' ');
      expect(printed).toContain('SqliteError');
      for (const leaked of [doors.dataDir, secret, 'SQLITE_FULL at']) expect(printed).not.toContain(leaked);
      expect(doors.snapshot()).toEqual(before);
      doors.owner.database.exec('DROP TRIGGER fail_test');
      const read = await doors[door].call('read_events', { subject });
      expect(read).toMatchObject({ status: 'ok', events: [], version: 0 });
    });
  });
});
