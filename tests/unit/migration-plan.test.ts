import { createHash } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { MigrationError, planMigrations } from '../../src/core/db/migrate.ts';
import type { MigrationReason } from '../../src/core/db/migrate.ts';

const sha = (text: string) => createHash('sha256').update(text).digest('hex');

function failure(run: () => unknown): MigrationError {
  try {
    run();
  } catch (error) {
    if (error instanceof MigrationError) return error;
    throw error;
  }
  throw new Error('expected a MigrationError');
}

describe('planMigrations', () => {
  test('plans one pending migration with its checksum', () => {
    const plan = planMigrations([{ fileName: '0001_empty.sql', contents: '' }], []);
    expect(plan).toEqual([
      { fileName: '0001_empty.sql', contents: '', number: 1, name: 'empty', checksum: sha('') },
    ]);
  });

  test('returns files in ascending number order', () => {
    const plan = planMigrations(
      [
        { fileName: '0002_b.sql', contents: 'b' },
        { fileName: '0001_a.sql', contents: 'a' },
      ],
      [],
    );
    expect(plan.map((entry) => entry.number)).toEqual([1, 2]);
  });

  test.each(['1_empty.sql', '0001_Empty.sql', '0001_empty.down.sql', 'undo_0001.sql'])(
    'rejects the name %s',
    (fileName) => {
      const error = failure(() => planMigrations([{ fileName, contents: '' }], []));
      expect(error.reason).toBe<MigrationReason>('invalid_name');
      expect(error.migration).toBe(fileName);
    },
  );

  test('rejects a file numbered below an applied migration', () => {
    const error = failure(() =>
      planMigrations(
        [
          { fileName: '0002_x.sql', contents: 'x' },
          { fileName: '0003_c.sql', contents: 'c' },
        ],
        [{ number: 3, name: 'c', checksum: sha('c') }],
      ),
    );
    expect(error.reason).toBe<MigrationReason>('out_of_order');
    expect(error.migration).toBe('0002_x.sql');
  });

  test('rejects an applied migration whose file is gone', () => {
    const error = failure(() => planMigrations([], [{ number: 1, name: 'empty', checksum: sha('') }]));
    expect(error.reason).toBe<MigrationReason>('missing');
    expect(error.migration).toBe('0001_empty.sql');
  });

  test('rejects an applied migration whose contents changed', () => {
    const error = failure(() =>
      planMigrations(
        [{ fileName: '0001_empty.sql', contents: 'changed' }],
        [{ number: 1, name: 'empty', checksum: sha('') }],
      ),
    );
    expect(error.reason).toBe<MigrationReason>('changed');
    expect(error.migration).toBe('0001_empty.sql');
  });

  test('plans nothing when everything is applied', () => {
    expect(
      planMigrations(
        [{ fileName: '0001_empty.sql', contents: '' }],
        [{ number: 1, name: 'empty', checksum: sha('') }],
      ),
    ).toEqual([]);
  });
});
