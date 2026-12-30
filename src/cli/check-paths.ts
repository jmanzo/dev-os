import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { callOperation, serverOf } from './http-client.ts';
import { UsageError } from './main.ts';
import type { CliDeps, Env } from './main.ts';
import { checkDocumentOnMac, checkFolderOnMac } from './paths.ts';

type Standup = { engagements?: { engagementId?: unknown }[] };
type Subject = { status?: string; state?: { folder?: unknown; documents?: { documentId?: unknown; path?: unknown }[] } };

export async function runCheckPaths(args: readonly string[], env: Env, deps: CliDeps = {}): Promise<number> {
  const { positionals } = parseArgs({ args: [...args], allowPositionals: true });
  if (positionals.length > 0) throw new UsageError('check-paths takes no arguments');
  const server = await serverOf(env, deps.readSecret);
  const standup = await callOperation<Standup>(server, 'standup', {});
  const ids = (standup.engagements ?? []).flatMap((block) => (typeof block.engagementId === 'string' ? [block.engagementId] : []));
  const missing: string[] = [];
  for (const id of ids) {
    const read = await callOperation<Subject>(server, 'read_subject', { subject: { kind: 'engagement', id } });
    const folder = read.state?.folder;
    if (typeof folder !== 'string') continue;
    if (checkFolderOnMac(folder) !== undefined) {
      missing.push(`${id} folder ${folder}: does not exist`);
      continue;
    }
    for (const document of read.state?.documents ?? []) {
      if (typeof document.path !== 'string' || typeof document.documentId !== 'string') continue;
      if (checkDocumentOnMac(folder, document.path) !== undefined) missing.push(`${id} ${document.documentId} ${join(folder, document.path)}: does not exist`);
    }
  }
  if (missing.length === 0) {
    console.log('nothing is missing');
    return 0;
  }
  for (const line of missing) console.log(line);
  console.log(`missing: ${String(missing.length)}`);
  return 1;
}
