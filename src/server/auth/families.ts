import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { randomId } from './signing.ts';

type Family = { counter: number; expiresAt: string };
type Store = { families: Record<string, Family> };

export type Families = {
  start(): { family: string; counter: number };
  rotate(family: string, counter: number): number | 'reused' | 'unknown';
};

const lifetimeMs = 30 * 24 * 3600 * 1000;

export function createFamilies(path: string, now: () => Date): Families {
  function read(): Store {
    try {
      const parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<Store>;
      return { families: parsed.families ?? {} };
    } catch {
      return { families: {} };
    }
  }

  function write(store: Store): void {
    const at = now().getTime();
    const kept = Object.fromEntries(Object.entries(store.families).filter(([, family]) => new Date(family.expiresAt).getTime() > at));
    const temporary = `${path}.tmp`;
    writeFileSync(temporary, `${JSON.stringify({ families: kept })}\n`, { mode: 0o600 });
    renameSync(temporary, path);
  }

  function expiry(): string {
    return new Date(now().getTime() + lifetimeMs).toISOString();
  }

  return {
    start() {
      const store = read();
      const family = randomId();
      store.families[family] = { counter: 0, expiresAt: expiry() };
      write(store);
      return { family, counter: 0 };
    },
    rotate(family, counter) {
      const store = read();
      const found = store.families[family];
      if (found === undefined || new Date(found.expiresAt).getTime() <= now().getTime()) return 'unknown';
      if (found.counter !== counter) {
        store.families = Object.fromEntries(Object.entries(store.families).filter(([id]) => id !== family));
        write(store);
        return 'reused';
      }
      const next = counter + 1;
      store.families[family] = { counter: next, expiresAt: expiry() };
      write(store);
      return next;
    },
  };
}
