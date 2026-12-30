import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { testGithub, testGithubUserId, withAuthOwner } from '../../support/auth.ts';
import { download } from '../../support/backups.ts';
import { startFakeGithub } from '../../support/fake-github.ts';
import { exchange, signIn } from '../../support/sign-in.ts';
import type { Tokens } from '../../support/sign-in.ts';

type Taken = { status: string; name: string; sha256: string; bytes: number };

describe('the backup routes (R8)', () => {
  test('POST /backups takes one; GET /backups/latest serves it; POST /backups/pulled records it', async () => {
    await withAuthOwner(async (doors) => {
      const response = await doors.http.post('/backups', '{}');
      expect(response.status).toBe(200);
      const taken = JSON.parse(response.text) as Taken;
      expect(taken).toMatchObject({ status: 'taken', name: expect.stringMatching(/^devos-\d{4}-\d{2}-\d{2}T\d{6}\.sqlite$/) as unknown });
      const path = join(doors.backupDir, taken.name);
      expect(existsSync(path)).toBe(true);
      expect(taken.bytes).toBe(readFileSync(path).length);

      const latest = await download(doors.owner.port);
      expect(latest.status).toBe(200);
      expect(latest.headers.get('content-type')).toBe('application/vnd.sqlite3');
      expect(latest.headers.get('x-devos-backup-name')).toBe(taken.name);
      expect(latest.headers.get('x-devos-backup-sha256')).toBe(taken.sha256);
      expect(createHash('sha256').update(latest.bytes).digest('hex')).toBe(taken.sha256);

      const recorded = await doors.http.post('/backups/pulled', JSON.stringify({ name: taken.name, sha256: taken.sha256 }));
      expect(recorded.status).toBe(200);
      expect(JSON.parse(recorded.text)).toMatchObject({ status: 'recorded', pulledAt: expect.any(String) as unknown });
      expect(JSON.parse(readFileSync(join(doors.dataDir, 'pulls.json'), 'utf8'))).toMatchObject({ name: taken.name, sha256: taken.sha256 });
    });
  });

  test('a wrong hash gets 422 mismatch and an unknown name 422 not_found, with pulls.json unchanged', async () => {
    await withAuthOwner(async (doors) => {
      const taken = JSON.parse((await doors.http.post('/backups', '{}')).text) as Taken;
      const mismatch = await doors.http.post('/backups/pulled', JSON.stringify({ name: taken.name, sha256: '0'.repeat(64) }));
      expect(mismatch.status).toBe(422);
      expect(JSON.parse(mismatch.text)).toEqual({ status: 'rejected', reason: 'invalid', field: 'sha256', rule: 'mismatch' });
      const unknown = await doors.http.post('/backups/pulled', JSON.stringify({ name: 'devos-2020-01-01.sqlite', sha256: taken.sha256 }));
      expect(unknown.status).toBe(422);
      expect(JSON.parse(unknown.text)).toEqual({ status: 'rejected', reason: 'invalid', field: 'name', rule: 'not_found' });
      const traversal = await doors.http.post('/backups/pulled', JSON.stringify({ name: '../devos.sqlite', sha256: taken.sha256 }));
      expect(traversal.status).toBe(422);
      expect(existsSync(join(doors.dataDir, 'pulls.json'))).toBe(false);
    });
  });

  test('with no backup, latest gets 404', async () => {
    await withAuthOwner(async (doors) => {
      const latest = await download(doors.owner.port);
      expect(latest.status).toBe(404);
      expect(JSON.parse(latest.bytes.toString('utf8'))).toEqual({ status: 'rejected', reason: 'invalid', field: 'backup', rule: 'not_found' });
    });
  });

  test("The owner's session gets 403 on all three", async () => {
    const github = await startFakeGithub({ userId: testGithubUserId, ...testGithub });
    try {
      await withAuthOwner(
        async (doors) => {
          const tokens = JSON.parse((await exchange(doors, await signIn(doors))).text) as Tokens;
          const as = doors.as(tokens.access_token);
          expect((await as.post('/backups', '{}')).status).toBe(403);
          expect((await download(doors.owner.port, tokens.access_token)).status).toBe(403);
          expect((await as.post('/backups/pulled', '{"name":"x","sha256":"y"}')).status).toBe(403);
        },
        { github: { baseUrl: github.baseUrl, apiUrl: github.apiUrl } },
      );
    } finally {
      await github.stop();
    }
  });
});
