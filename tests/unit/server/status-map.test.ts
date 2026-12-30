import { describe, expect, test } from 'vitest';
import { httpStatusOf } from '../../../src/server/http.ts';
import { isErrorResult } from '../../../src/server/operations.ts';
import type { OperationResult } from '../../../src/server/operations.ts';

const accepted: OperationResult = { status: 'accepted', events: [], version: 1 };
const ok: OperationResult = { status: 'ok', events: [], version: 0 };
const stale: OperationResult = { status: 'rejected', reason: 'stale', version: 2, events: [], more: false };
const keyConflict: OperationResult = { status: 'rejected', reason: 'key_conflict' };
const coreInvalid: OperationResult = { status: 'rejected', reason: 'invalid', field: 'events[0].type', rule: 'x' };
const readInvalid: OperationResult = { status: 'rejected', reason: 'invalid', field: 'after', rule: 'wrong_kind' };
const voidNotAllowed: OperationResult = {
  status: 'rejected',
  reason: 'void_not_allowed',
  voids: 3,
  case: 'not_found',
};
const badJson: OperationResult = { status: 'rejected', reason: 'invalid', field: 'body', rule: 'json' };
const tooBig: OperationResult = { status: 'rejected', reason: 'invalid', field: 'body', rule: 'max_bytes' };
const unknownOperation: OperationResult = { status: 'rejected', reason: 'invalid', field: 'operation', rule: 'unknown' };
const failed: OperationResult = { status: 'failed', reason: 'not_stored' };

describe('httpStatusOf', () => {
  test.each<[string, OperationResult, number]>([
    ['accepted', accepted, 200],
    ['ok', ok, 200],
    ['stale', stale, 409],
    ['key_conflict', keyConflict, 409],
    ['invalid from the core', coreInvalid, 422],
    ['invalid read arguments', readInvalid, 422],
    ['void_not_allowed', voidNotAllowed, 422],
    ['body that is not JSON', badJson, 400],
    ['unknown operation', unknownOperation, 400],
    ['body over the cap', tooBig, 413],
    ['failed', failed, 500],
  ])('%s gives %i', (_name, result, status) => {
    expect(httpStatusOf(result)).toBe(status);
  });
});

describe('isErrorResult', () => {
  test.each([stale, keyConflict, coreInvalid, voidNotAllowed, badJson, failed])('%j is an error', (result) => {
    expect(isErrorResult(result)).toBe(true);
  });

  test.each([accepted, ok])('%j is not an error', (result) => {
    expect(isErrorResult(result)).toBe(false);
  });
});
