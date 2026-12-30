import { hostFetch } from './doors.ts';
import { testPublicHost, testTokens } from './auth.ts';

export async function download(port: number, token: string | null = testTokens.mac): Promise<{ status: number; headers: Headers; bytes: Buffer }> {
  const response = await hostFetch(testPublicHost)(`http://127.0.0.1:${String(port)}/backups/latest`, {
    headers: token === null ? {} : { authorization: `Bearer ${token}` },
  });
  return { status: response.status, headers: response.headers, bytes: Buffer.from(await response.arrayBuffer()) };
}
