import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { ConfigError, isSyncedPath, readConfig, timeZone } from '../../../src/server/config.ts';

const folders: string[] = [];

const testKey = Buffer.alloc(32, 7).toString('base64');
const authEnv = {
  DEVOS_PUBLIC_URL: 'https://devos-test.fly.dev',
  DEVOS_SIGNING_KEY: testKey,
  DEVOS_GITHUB_CLIENT_ID: 'test-client-id',
  DEVOS_GITHUB_CLIENT_SECRET: 'test-client-secret',
  DEVOS_GITHUB_USER_ID: '1001',
};

function folder(): string {
  const dir = mkdtempSync(join(tmpdir(), 'devos-unit-'));
  folders.push(dir);
  return dir;
}

function reasonOf(run: () => unknown): { reason: string; value: string } {
  try {
    run();
  } catch (error) {
    if (error instanceof ConfigError) return { reason: error.reason, value: error.value };
    throw error;
  }
  throw new Error('expected a ConfigError');
}

afterEach(() => {
  for (const dir of folders.splice(0)) {
    chmodSync(dir, 0o755);
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('readConfig', () => {
  test('the defaults are <repo>/data, 127.0.0.1 and port 4870', () => {
    const root = folder();
    mkdirSync(join(root, 'data'));
    const home = folder();
    const config = readConfig({ HOME: home }, root);
    expect(config).toEqual({
      dataDir: join(root, 'data'),
      databasePath: join(root, 'data', 'devos.sqlite'),
      logPath: join(root, 'data', 'devos.log'),
      host: '127.0.0.1',
      port: 4870,
      backupDir: join(home, 'DevOS-backups'),
      auth: null,
    });
  });

  test('the three variables override the defaults, and port 0 is accepted', () => {
    const root = folder();
    const dataDir = folder();
    const config = readConfig(
      { DEVOS_DATA_DIR: dataDir, DEVOS_HOST: 'localhost', DEVOS_PORT: '0', HOME: folder() },
      root,
    );
    expect(config.host).toBe('localhost');
    expect(config.port).toBe(0);
    expect(config.dataDir).toBe(dataDir);
  });

  test.each(['127.0.0.1', '::1', 'localhost'])('host %s is accepted', (host) => {
    const dataDir = folder();
    expect(readConfig({ DEVOS_DATA_DIR: dataDir, DEVOS_HOST: host, HOME: folder() }, folder()).host).toBe(host);
  });

  test.each(['0.0.0.0', '192.168.1.5', 'example.com'])('host %s without the auth variables is refused with missing_auth', (host) => {
    const dataDir = folder();
    expect(reasonOf(() => readConfig({ DEVOS_DATA_DIR: dataDir, DEVOS_HOST: host, HOME: folder() }, folder()))).toEqual({
      reason: 'missing_auth',
      value: host,
    });
  });

  test.each(Object.keys(authEnv))('host 0.0.0.0 without %s is refused with missing_auth', (name) => {
    const env = Object.fromEntries(Object.entries({ ...authEnv, DEVOS_DATA_DIR: folder(), DEVOS_HOST: '0.0.0.0', HOME: folder() }).filter(([key]) => key !== name));
    expect(reasonOf(() => readConfig(env, folder())).reason).toBe('missing_auth');
  });
  test.each(['abc', '-1', '65536', '1.5', ''])('port %j is refused', (port) => {
    const dataDir = folder();
    expect(reasonOf(() => readConfig({ DEVOS_DATA_DIR: dataDir, DEVOS_PORT: port }, folder())).reason).toBe(
      'bad_port',
    );
  });

  test('a data directory that does not exist is refused and named', () => {
    const missing = join(folder(), 'nowhere');
    expect(reasonOf(() => readConfig({ DEVOS_DATA_DIR: missing }, folder()))).toEqual({
      reason: 'missing_data_dir',
      value: missing,
    });
  });

  test.skipIf(process.getuid?.() === 0)('a data directory that is not writable is refused', () => {
    const dataDir = folder();
    chmodSync(dataDir, 0o555);
    expect(reasonOf(() => readConfig({ DEVOS_DATA_DIR: dataDir, HOME: folder() }, folder()))).toEqual({
      reason: 'unwritable_data_dir',
      value: dataDir,
    });
  });

  test('a data directory under a synced location is refused', () => {
    const home = folder();
    const dataDir = join(home, 'Documents', 'devos');
    mkdirSync(dataDir, { recursive: true });
    expect(reasonOf(() => readConfig({ DEVOS_DATA_DIR: dataDir, HOME: home }, folder())).reason).toBe(
      'synced_data_dir',
    );
  });

  test('a symlink that resolves under a synced location is refused', () => {
    const home = folder();
    const target = join(home, 'Dropbox', 'devos');
    mkdirSync(target, { recursive: true });
    const link = join(folder(), 'data');
    symlinkSync(target, link);
    expect(reasonOf(() => readConfig({ DEVOS_DATA_DIR: link, HOME: home }, folder())).reason).toBe(
      'synced_data_dir',
    );
  });
});

describe('a data directory under version control is refused (FR-020)', () => {
  function workingTree(gitignore?: string): string {
    const root = folder();
    mkdirSync(join(root, '.git'));
    if (gitignore !== undefined) writeFileSync(join(root, '.gitignore'), gitignore);
    return root;
  }

  test('a folder inside a git working tree that git does not ignore is refused and named', () => {
    const root = workingTree('node_modules/\n');
    const dataDir = join(root, 'src', 'store');
    mkdirSync(dataDir, { recursive: true });
    expect(reasonOf(() => readConfig({ DEVOS_DATA_DIR: dataDir, HOME: folder() }, folder()))).toEqual({
      reason: 'versioned_data_dir',
      value: dataDir,
    });
  });

  test('the working tree root itself is refused', () => {
    const root = workingTree('data/*\n');
    expect(reasonOf(() => readConfig({ DEVOS_DATA_DIR: root, HOME: folder() }, folder())).reason).toBe('versioned_data_dir');
  });

  test('<root>/data is refused when the root .gitignore does not ignore it', () => {
    const root = workingTree('node_modules/\n');
    mkdirSync(join(root, 'data'));
    expect(reasonOf(() => readConfig({ HOME: folder() }, root)).reason).toBe('versioned_data_dir');
  });

  test('a folder found through a symlink into a working tree is refused', () => {
    const root = workingTree();
    mkdirSync(join(root, 'store'));
    const link = join(folder(), 'data');
    symlinkSync(join(root, 'store'), link);
    expect(reasonOf(() => readConfig({ DEVOS_DATA_DIR: link, HOME: folder() }, folder())).reason).toBe('versioned_data_dir');
  });

  test('a worktree whose .git is a file counts as a working tree', () => {
    const root = folder();
    writeFileSync(join(root, '.git'), 'gitdir: /elsewhere\n');
    mkdirSync(join(root, 'store'));
    expect(reasonOf(() => readConfig({ DEVOS_DATA_DIR: join(root, 'store'), HOME: folder() }, folder())).reason).toBe('versioned_data_dir');
  });

  test.each(['data/*\n!data/.gitkeep\n', 'data/\n', '/data\n', '# local\n/data/**\n'])(
    '<root>/data is accepted when the root .gitignore ignores it (%j)',
    (gitignore) => {
      const root = workingTree(gitignore);
      mkdirSync(join(root, 'data'));
      expect(readConfig({ HOME: folder() }, root).dataDir).toBe(join(root, 'data'));
    },
  );

  test('a folder outside any working tree is accepted', () => {
    const dataDir = folder();
    expect(readConfig({ DEVOS_DATA_DIR: dataDir, HOME: folder() }, folder()).dataDir).toBe(dataDir);
  });
});

describe('isSyncedPath', () => {
  const home = '/Users/someone';

  test.each([
    'Library/Mobile Documents/x',
    'Library/CloudStorage/x',
    'Dropbox/x',
    'Google Drive/x',
    'OneDrive/x',
    'Desktop/x',
    'Documents/x',
    'Documents',
  ])('%s is synced', (path) => {
    expect(isSyncedPath(`${home}/${path}`, home)).toBe(true);
  });

  test.each(['projects/x', 'Documents-not/x', 'Documents-not'])('%s is not synced', (path) => {
    expect(isSyncedPath(`${home}/${path}`, home)).toBe(false);
  });
});

describe('the time zone (R2)', () => {
  test('is America/Bogota and no environment variable changes it', () => {
    expect(timeZone).toBe('America/Bogota');
    const dataDir = folder();
    const config = readConfig({ DEVOS_DATA_DIR: dataDir, TZ: 'Asia/Tokyo', DEVOS_TIME_ZONE: 'Asia/Tokyo', HOME: folder() }, folder());
    expect(config).not.toHaveProperty('timeZone');
    expect(timeZone).toBe('America/Bogota');
  });
});

describe('remote mode (R5)', () => {
  test('0.0.0.0 with the five auth variables returns a config with auth', () => {
    const config = readConfig({ ...authEnv, DEVOS_DATA_DIR: folder(), DEVOS_HOST: '0.0.0.0', DEVOS_PORT: '8080', HOME: folder() }, folder());
    expect(config.host).toBe('0.0.0.0');
    expect(config.auth).toEqual({
      publicUrl: 'https://devos-test.fly.dev',
      issuer: 'https://devos-test.fly.dev',
      resource: 'https://devos-test.fly.dev/mcp',
      signingKey: Buffer.alloc(32, 7),
      github: { clientId: 'test-client-id', clientSecret: 'test-client-secret', userId: '1001' },
      redirectUris: [
        'https://claude.ai/api/mcp/auth_callback',
        'https://claude.com/api/mcp/auth_callback',
        'http://localhost/callback',
        'http://127.0.0.1/callback',
      ],
    });
  });

  test('DEVOS_REDIRECT_URIS adds to the default allowlist', () => {
    const config = readConfig({ ...authEnv, DEVOS_REDIRECT_URIS: 'https://a.example/cb, https://b.example/cb', DEVOS_DATA_DIR: folder(), HOME: folder() }, folder());
    expect(config.auth?.redirectUris.slice(-2)).toEqual(['https://a.example/cb', 'https://b.example/cb']);
  });

  test('a loopback host with the five variables also gets auth', () => {
    const config = readConfig({ ...authEnv, DEVOS_DATA_DIR: folder(), HOME: folder() }, folder());
    expect(config.host).toBe('127.0.0.1');
    expect(config.auth?.resource).toBe('https://devos-test.fly.dev/mcp');
  });

  test.each(['http://x.fly.dev', 'https://x.fly.dev/app', 'https://x.fly.dev?a=1', 'not a url'])('public URL %s is refused with bad_public_url', (url) => {
    const env = { ...authEnv, DEVOS_PUBLIC_URL: url, DEVOS_DATA_DIR: folder(), DEVOS_HOST: '0.0.0.0', HOME: folder() };
    expect(reasonOf(() => readConfig(env, folder()))).toEqual({ reason: 'bad_public_url', value: url });
  });

  test('a signing key that decodes to 31 bytes is refused with bad_signing_key', () => {
    const env = { ...authEnv, DEVOS_SIGNING_KEY: Buffer.alloc(31, 1).toString('base64'), DEVOS_DATA_DIR: folder(), DEVOS_HOST: '0.0.0.0', HOME: folder() };
    expect(reasonOf(() => readConfig(env, folder())).reason).toBe('bad_signing_key');
  });

  test('the error never carries the signing key', () => {
    const key = Buffer.alloc(31, 1).toString('base64');
    const env = { ...authEnv, DEVOS_SIGNING_KEY: key, DEVOS_DATA_DIR: folder(), HOME: folder() };
    expect(JSON.stringify(reasonOf(() => readConfig(env, folder())))).not.toContain(key);
  });
});
