import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { childEnv } from './child-env.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const listening = /devos: listening on http:\/\/\S+:(\d+)/;
const children = new Set<ChildProcess>();

export type OwnerProcess = {
  port: number;
  pid: number;
  output(): string;
  stop(): Promise<number | null>;
  kill(): Promise<void>;
  exited: Promise<number | null>;
};

type StartOptions = {
  dataDir: string;
  port?: number;
  host?: string;
  env?: Record<string, string>;
  testTypes?: boolean;
};

function spawnOwner(options: {
  dataDir?: string;
  port?: number;
  host?: string;
  env?: Record<string, string>;
  testTypes?: boolean;
}) {
  const env: Record<string, string | undefined> = childEnv(options.env);
  if (options.dataDir !== undefined) env.DEVOS_DATA_DIR = options.dataDir;
  if (options.env?.DEVOS_BACKUP_DIR === undefined && options.dataDir !== undefined) env.DEVOS_BACKUP_DIR = join(options.dataDir, 'backups');
  if (options.env?.DEVOS_PORT === undefined) env.DEVOS_PORT = String(options.port ?? 0);
  if (options.host !== undefined) env.DEVOS_HOST = options.host;
  const child = spawn(process.execPath, [options.testTypes === true ? 'tests/support/owner-main.ts' : 'src/server/main.ts'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  children.add(child);
  let output = '';
  let stderr = '';
  child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
  child.stderr.on('data', (chunk: Buffer) => {
    output += chunk.toString();
    stderr += chunk.toString();
  });
  const exited = new Promise<number | null>((resolve) => {
    child.on('close', (code) => {
      children.delete(child);
      resolve(code);
    });
  });
  return { child, exited, output: () => output, stderr: () => stderr };
}

export async function startOwnerProcess(options: StartOptions): Promise<OwnerProcess> {
  const { child, exited, output } = spawnOwner(options);
  const port = await new Promise<number>((resolve, reject) => {
    const poll = setInterval(() => {
      const match = listening.exec(output());
      if (match) {
        clearInterval(poll);
        resolve(Number(match[1]));
      }
    }, 10);
    void exited.then((code) => {
      clearInterval(poll);
      reject(new Error(`owner exited with ${String(code)} before listening:\n${output()}`));
    });
  });
  return {
    port,
    pid: child.pid ?? 0,
    output,
    exited,
    stop() {
      child.kill('SIGTERM');
      return exited;
    },
    async kill() {
      child.kill('SIGKILL');
      await exited;
    },
  };
}

export async function runOwnerOnce(env: Record<string, string>, options: { testTypes?: boolean } = {}): Promise<{ code: number | null; stderr: string }> {
  const { exited, stderr } = spawnOwner({ env, ...options });
  const code = await exited;
  return { code, stderr: stderr() };
}

export function killOwnerProcesses(): void {
  for (const child of children) child.kill('SIGKILL');
  children.clear();
}
