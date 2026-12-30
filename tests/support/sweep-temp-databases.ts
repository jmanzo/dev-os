import { readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export default function sweepTempDatabases(): void {
  for (const entry of readdirSync(tmpdir())) {
    if (entry.startsWith('devos-test-')) rmSync(join(tmpdir(), entry), { recursive: true, force: true });
  }
}
