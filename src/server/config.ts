import { accessSync, constants, existsSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, sep } from 'node:path';

export const timeZone = 'America/Bogota';

export type OwnerConfig = {
  dataDir: string;
  databasePath: string;
  logPath: string;
  host: string;
  port: number;
  backupDir: string;
  auth: AuthConfig | null;
};

export type AuthConfig = {
  publicUrl: string;
  issuer: string;
  resource: string;
  signingKey: Buffer;
  github: { clientId: string; clientSecret: string; userId: string };
  redirectUris: string[];
};

export type ConfigReason =
  | 'missing_auth'
  | 'bad_public_url'
  | 'bad_signing_key'
  | 'missing_mac_token'
  | 'bad_port'
  | 'missing_data_dir'
  | 'unwritable_data_dir'
  | 'synced_data_dir'
  | 'versioned_data_dir'
  | 'synced_backup_dir'
  | 'versioned_backup_dir'
  | 'pulled_backup_dir';

export class ConfigError extends Error {
  readonly reason: ConfigReason;
  readonly value: string;

  constructor(reason: ConfigReason, value: string) {
    super(`${reason}: ${value}`);
    this.reason = reason;
    this.value = value;
  }
}

const localHosts: readonly string[] = ['127.0.0.1', '::1', 'localhost'];
const syncedFolders: readonly string[] = [
  'Library/Mobile Documents',
  'Library/CloudStorage',
  'Dropbox',
  'Google Drive',
  'OneDrive',
  'Desktop',
  'Documents',
];

export function isLocalHost(host: string): boolean {
  return localHosts.includes(host);
}

export function isSyncedPath(path: string, home: string): boolean {
  return syncedFolders.some((folder) => {
    const base = join(home, folder);
    return path === base || path.startsWith(base + sep);
  });
}

const dataIgnoreLines: readonly string[] = ['data', 'data/', '/data', '/data/', 'data/*', '/data/*', 'data/**', '/data/**'];

function workingTreeOf(path: string): string | null {
  for (let dir = path; ; dir = dirname(dir)) {
    if (existsSync(join(dir, '.git'))) return dir;
    if (dirname(dir) === dir) return null;
  }
}

export function isVersionedPath(path: string): boolean {
  const root = workingTreeOf(path);
  if (root === null) return false;
  if (path !== join(root, 'data')) return true;
  let gitignore: string;
  try {
    gitignore = readFileSync(join(root, '.gitignore'), 'utf8');
  } catch {
    return true;
  }
  return !gitignore.split('\n').some((line) => dataIgnoreLines.includes(line.trim()));
}

function realPathOfMaybeMissing(path: string): string {
  const missing: string[] = [];
  let existing = path;
  while (!existsSync(existing)) {
    missing.unshift(basename(existing));
    const parent = dirname(existing);
    if (parent === existing) break;
    existing = parent;
  }
  return join(realpathSync(existing), ...missing);
}

export const pullMarker = '.devos-pull-folder';

function checkBackupDir(backupDir: string, home: string): string {
  const real = realPathOfMaybeMissing(backupDir);
  if (isSyncedPath(real, realpathSync(home))) throw new ConfigError('synced_backup_dir', backupDir);
  if (workingTreeOf(real) !== null) throw new ConfigError('versioned_backup_dir', backupDir);
  return backupDir;
}

export function readPullDir(env: Readonly<Record<string, string | undefined>>, home: string): string {
  return checkBackupDir(env.DEVOS_BACKUP_DIR ?? join(home, 'DevOS-backups'), home);
}

export function readBackupDir(env: Readonly<Record<string, string | undefined>>, home: string): string {
  const pulled = (dir: string): boolean => existsSync(join(dir, pullMarker));
  if (env.DEVOS_BACKUP_DIR !== undefined) {
    if (pulled(env.DEVOS_BACKUP_DIR)) throw new ConfigError('pulled_backup_dir', env.DEVOS_BACKUP_DIR);
    return checkBackupDir(env.DEVOS_BACKUP_DIR, home);
  }
  const shared = join(home, 'DevOS-backups');
  return checkBackupDir(pulled(shared) ? join(home, 'DevOS-dev-backups') : shared, home);
}

function readPort(raw: string | undefined): number {
  if (raw === undefined) return 4870;
  const port = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
  if (!Number.isInteger(port) || port > 65535) throw new ConfigError('bad_port', raw);
  return port;
}

export const defaultRedirectUris: readonly string[] = [
  'https://claude.ai/api/mcp/auth_callback',
  'https://claude.com/api/mcp/auth_callback',
  'http://localhost/callback',
  'http://127.0.0.1/callback',
];

const authVariables = ['DEVOS_PUBLIC_URL', 'DEVOS_SIGNING_KEY', 'DEVOS_GITHUB_CLIENT_ID', 'DEVOS_GITHUB_CLIENT_SECRET', 'DEVOS_GITHUB_USER_ID'] as const;

function readPublicUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ConfigError('bad_public_url', raw);
  }
  if (url.protocol !== 'https:' || url.pathname !== '/' || url.search !== '' || url.hash !== '' || url.username !== '' || url.password !== '') {
    throw new ConfigError('bad_public_url', raw);
  }
  return url.origin;
}

function readAuth(env: Readonly<Record<string, string | undefined>>, host: string): AuthConfig | null {
  const present = authVariables.filter((name) => (env[name] ?? '') !== '');
  if (present.length < authVariables.length) {
    if (!isLocalHost(host)) throw new ConfigError('missing_auth', host);
    return null;
  }
  const value = (name: (typeof authVariables)[number]): string => env[name] ?? '';
  const publicUrl = readPublicUrl(value('DEVOS_PUBLIC_URL'));
  const signingKey = Buffer.from(value('DEVOS_SIGNING_KEY'), 'base64');
  if (signingKey.length < 32) throw new ConfigError('bad_signing_key', 'DEVOS_SIGNING_KEY');
  const extra = (env.DEVOS_REDIRECT_URIS ?? '').split(',').map((uri) => uri.trim()).filter((uri) => uri !== '');
  return {
    publicUrl,
    issuer: publicUrl,
    resource: `${publicUrl}/mcp`,
    signingKey,
    github: { clientId: value('DEVOS_GITHUB_CLIENT_ID'), clientSecret: value('DEVOS_GITHUB_CLIENT_SECRET'), userId: value('DEVOS_GITHUB_USER_ID') },
    redirectUris: [...defaultRedirectUris, ...extra],
  };
}

export function readConfig(env: Readonly<Record<string, string | undefined>>, repoRoot: string): OwnerConfig {
  const host = env.DEVOS_HOST ?? '127.0.0.1';
  const auth = readAuth(env, host);
  const port = readPort(env.DEVOS_PORT);
  const dataDir = env.DEVOS_DATA_DIR ?? join(repoRoot, 'data');
  if (!existsSync(dataDir)) throw new ConfigError('missing_data_dir', dataDir);
  const home = env.HOME ?? homedir();
  if (isSyncedPath(realpathSync(dataDir), realpathSync(home))) throw new ConfigError('synced_data_dir', dataDir);
  if (isVersionedPath(realpathSync(dataDir))) throw new ConfigError('versioned_data_dir', dataDir);
  try {
    accessSync(dataDir, constants.W_OK);
  } catch {
    throw new ConfigError('unwritable_data_dir', dataDir);
  }
  const backupDir = readBackupDir(env, home);
  return {
    dataDir,
    databasePath: join(dataDir, 'devos.sqlite'),
    logPath: join(dataDir, 'devos.log'),
    host,
    port,
    backupDir,
    auth,
  };
}
