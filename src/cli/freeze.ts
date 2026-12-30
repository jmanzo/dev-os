import { chmodSync, existsSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { isValidDate } from '../core/events/event-type.ts';
import { manifestPathsIn } from './check.ts';
import { UsageError } from './main.ts';
import { bitacorasIn, isBitacora, parseManifest } from './manifest.ts';
import { ArchiveError, hashOf, readReceipts } from './receipt.ts';

const bannerPattern = /^CONGELADA \d{4}-\d{2}-\d{2}: la fuente es DevOS$/;

export function banner(date: string): string {
  return `CONGELADA ${date}: la fuente es DevOS`;
}

export function freezeFile(path: string, date: string): 'frozen' | 'already' {
  const bytes = readFileSync(path);
  const firstLine = bytes.toString('utf8').split('\n', 1)[0] ?? '';
  if (bannerPattern.test(firstLine)) return 'already';
  const mode = statSync(path).mode & 0o777;
  chmodSync(path, mode | 0o200);
  writeFileSync(path, Buffer.concat([Buffer.from(`${banner(date)}\n`), bytes]));
  chmodSync(path, mode & ~0o222);
  return 'frozen';
}

function registeredBitacoras(projects: string, archive: string): string[] {
  const manifests = manifestPathsIn(archive, readdirSync(archive).sort()).map((path) => {
    const bytes = readFileSync(path);
    const parsed = parseManifest(bytes.toString('utf8'));
    return { hash: hashOf(bytes), manifest: parsed.ok ? parsed.manifest : undefined };
  });
  return readReceipts(archive).flatMap(({ folder, receipt }) => {
    const manifest = manifests.find((entry) => entry.manifest?.folder === folder && entry.hash === receipt.manifestSha256)?.manifest;
    if (!manifest) throw new ArchiveError(`there is no manifest for the receipt ${folder}`);
    const registered = manifest.documents.filter((document) => isBitacora(document.path)).map((document) => join(projects, folder, document.path));
    const own = join(projects, folder, 'bitacora.md');
    const present = bitacorasIn(join(projects, folder)).map((name) => join(projects, folder, name));
    return [...new Set([own, ...registered, ...present])];
  });
}

function unlistedBitacoras(projects: string, frozen: ReadonlySet<string>): string[] {
  return readdirSync(projects)
    .sort()
    .filter((name) => statSync(join(projects, name)).isDirectory())
    .flatMap((name) => bitacorasIn(join(projects, name)).map((file) => join(projects, name, file)))
    .filter((path) => !frozen.has(path));
}

export function runFreeze(args: readonly string[]): Promise<number> {
  const { values } = parseArgs({ args: [...args], options: { projects: { type: 'string' }, archive: { type: 'string' }, date: { type: 'string' } } });
  if (values.projects === undefined || values.archive === undefined || values.date === undefined) throw new UsageError('freeze needs --projects, --archive and --date');
  if (!isValidDate(values.date)) throw new UsageError('--date is YYYY-MM-DD');
  const projects = resolve(values.projects);
  const archive = resolve(values.archive);
  const date = values.date;
  if (!existsSync(archive)) throw new ArchiveError(`the archive folder does not exist: ${archive}`);
  if (!existsSync(projects) || !statSync(projects).isDirectory()) throw new ArchiveError(`the projects folder does not exist: ${projects}`);
  const root = dirname(projects);
  const general = { from: join(root, 'bitacora.md'), to: join(archive, 'bitacora.md') };
  const process = { from: join(root, 'process'), to: join(archive, 'process') };
  for (const [label, entry] of [['the general bitacora.md', general], ['the process folder', process]] as const) {
    if (!existsSync(entry.from) && !existsSync(entry.to)) {
      console.log(`Missing ${label} (${entry.from}), and it is not in the archive; nothing was touched.`);
      return Promise.resolve(1);
    }
  }
  const registered = registeredBitacoras(projects, archive);
  const name = (path: string): string => relative(projects, path);
  for (const path of registered) {
    if (!existsSync(path)) {
      console.log(`${name(path)}: does not exist`);
      continue;
    }
    console.log(`${name(path)}: ${freezeFile(path, date) === 'frozen' ? 'frozen' : 'already frozen'}`);
  }
  for (const path of unlistedBitacoras(projects, new Set(registered))) console.log(`${name(path)}: not imported, left as it is`);
  if (existsSync(general.from)) {
    const state = freezeFile(general.from, date);
    renameSync(general.from, general.to);
    console.log(`general bitacora.md: ${state === 'frozen' ? 'frozen' : 'already frozen'} and archived at ${general.to}`);
  } else {
    console.log(`general bitacora.md: already archived at ${general.to}`);
  }
  if (existsSync(process.from)) {
    renameSync(process.from, process.to);
    console.log(`process/: archived at ${process.to}`);
  } else {
    console.log(`process/: already archived at ${process.to}`);
  }
  return Promise.resolve(0);
}
