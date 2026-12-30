import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { jsonLinesLog } from '../../../src/core/events/rejection-log.ts';
import type { RejectionEntry } from '../../../src/core/events/rejection-log.ts';

const folders: string[] = [];

function folder(): string {
  const dir = mkdtempSync(join(tmpdir(), 'devos-unit-'));
  folders.push(dir);
  return dir;
}

function entry(reason: string): RejectionEntry {
  return {
    time: '2026-11-18T14:03:00.000Z',
    reason,
    detail: null,
    subject: { kind: 'engagement', id: 'eng-001' },
    eventTypes: ['test_noted'],
    idempotencyKey: 'k-1',
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('jsonLinesLog', () => {
  test('appends one JSON line per call, creating the file if missing', () => {
    const path = join(folder(), 'rejections.log');
    const log = jsonLinesLog(path);
    log(entry('stale'));
    log(entry('invalid'));
    const lines = readFileSync(path, 'utf8').split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[2]).toBe('');
    expect(JSON.parse(lines[0] ?? '')).toEqual(entry('stale'));
    expect(JSON.parse(lines[1] ?? '')).toEqual(entry('invalid'));
  });

  test('a failed write is reported once and not thrown', () => {
    const path = join(folder(), 'a-directory');
    mkdirSync(path);
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => {
      jsonLinesLog(path)(entry('stale'));
    }).not.toThrow();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(String(spy.mock.calls[0]?.[0])).toContain(path);
  });
});
