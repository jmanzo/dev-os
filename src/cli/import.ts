import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { Write } from '../core/events/index.ts';
import { readConfig } from '../server/config.ts';
import { checkManifestText, manifestPathsIn } from './check.ts';
import type { CheckProblem } from './check.ts';
import { callOperation, localServer } from './http-client.ts';
import type { ServerAddress } from './http-client.ts';
import { UsageError } from './main.ts';
import type { Env } from './main.ts';
import { contactWrites, engagementWrite, organizationWrites, parseManifest } from './manifest.ts';
import type { Ids, Manifest } from './manifest.ts';
import { hashOf, readReceipts, receiptFor, writeReceipt } from './receipt.ts';
import { repoRoot } from './repo-root.ts';
import type { Receipt } from './receipt.ts';

type Accepted = { status: 'accepted'; events: { subject: { kind: string; id: string } }[] };
type Sent = { ok: true; id: string } | { ok: false; result: unknown };

function printProblems(problems: readonly CheckProblem[]): void {
  console.log(`The manifest is not valid: ${String(problems.length)} ${problems.length === 1 ? 'problem' : 'problems'}.`);
  for (const problem of problems) console.log(`  ${problem.path}: ${problem.rule}${problem.message === undefined ? '' : ` (${problem.message})`}`);
}

function othersIn(dir: string, own: string): Manifest[] {
  return manifestPathsIn(dir, readdirSync(dir).sort())
    .filter((path) => resolve(path) !== resolve(own))
    .flatMap((path) => {
      const parsed = parseManifest(readFileSync(path, 'utf8'));
      return parsed.ok ? [parsed.manifest] : [];
    });
}

async function send(address: ServerAddress, write: Write): Promise<Sent> {
  const result = await callOperation<Accepted | { status: string }>(address, 'append_events', write);
  const id = result.status === 'accepted' ? (result as Accepted).events[0]?.subject.id : undefined;
  return id === undefined ? { ok: false, result } : { ok: true, id };
}

function rejected(what: string, result: unknown): number {
  console.log(`The server rejected ${what}; nothing more was sent.`);
  console.log(`  ${JSON.stringify(result)}`);
  return 5;
}

async function replay(address: ServerAddress, manifest: Manifest, projectsDir: string, receipt: Receipt): Promise<number> {
  const ids: Ids = {
    organizations: Object.fromEntries(Object.entries(receipt.organizations).map(([slug, entry]) => [slug, entry.id])),
    contacts: Object.fromEntries(Object.entries(receipt.contacts).map(([slug, entry]) => [slug, entry.id])),
  };
  const writes = [
    ...organizationWrites(manifest).map(({ slug, write }) => ({ what: `the organization ${slug}`, write, id: ids.organizations[slug] })),
    ...contactWrites(manifest, ids.organizations).map(({ slug, write }) => ({ what: `the contact ${slug}`, write, id: ids.contacts[slug] })),
    { what: `the engagement ${manifest.folder}`, write: engagementWrite(manifest, projectsDir, ids), id: receipt.engagementId },
  ];
  for (const { what, write, id } of writes) {
    const sent = await send(address, write);
    if (!sent.ok) return rejected(what, sent.result);
    if (sent.id !== id) return rejected(`${what} (the repeat stored new events: ${sent.id})`, { expected: id, got: sent.id });
  }
  console.log(`${manifest.folder}: already imported; nothing new (${receipt.engagementId})`);
  return 0;
}

async function load(address: ServerAddress, manifest: Manifest, projectsDir: string, hash: string, archive: string): Promise<number> {
  const organizations: Record<string, string> = {};
  for (const { slug, write } of organizationWrites(manifest)) {
    const sent = await send(address, write);
    if (!sent.ok) return rejected(`the organization ${slug}`, sent.result);
    organizations[slug] = sent.id;
  }
  const contacts: Record<string, string> = {};
  for (const { slug, write } of contactWrites(manifest, organizations)) {
    const sent = await send(address, write);
    if (!sent.ok) return rejected(`the contact ${slug}`, sent.result);
    contacts[slug] = sent.id;
  }
  const ids: Ids = { organizations, contacts };
  const sent = await send(address, engagementWrite(manifest, projectsDir, ids));
  if (!sent.ok) return rejected(`the engagement ${manifest.folder}`, sent.result);
  writeReceipt(archive, { folder: manifest.folder, receipt: receiptFor(manifest, hash, ids, sent.id, new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')) });
  console.log(`${manifest.folder}: imported as ${sent.id}`);
  return 0;
}

export async function runImport(args: readonly string[], env: Env): Promise<number> {
  const { values, positionals } = parseArgs({ args: [...args], options: { projects: { type: 'string' }, check: { type: 'boolean' } }, allowPositionals: true });
  const path = positionals[0];
  if (path === undefined || positionals.length > 1) throw new UsageError('import needs a manifest');
  if (values.projects === undefined) throw new UsageError('import needs --projects');
  if (!existsSync(path)) {
    console.log(`The manifest does not exist: ${path}`);
    return 1;
  }
  const projectsDir = resolve(values.projects);
  const bytes = readFileSync(path);
  const archive = dirname(resolve(path));
  const hash = hashOf(bytes);
  const checked = checkManifestText(bytes.toString('utf8'), { projectsDir, receipts: readReceipts(archive), hash, others: othersIn(archive, path) });
  if (!checked.ok) {
    printProblems(checked.problems);
    return 1;
  }
  const { manifest } = checked;
  if (values.check === true) {
    console.log(checked.report);
    return 0;
  }
  const config = readConfig(env, repoRoot);
  const address = localServer(config.host, config.port);
  if (checked.comparison.status === 'already_loaded') return replay(address, manifest, projectsDir, checked.comparison.receipt);
  return load(address, manifest, projectsDir, hash, archive);
}
