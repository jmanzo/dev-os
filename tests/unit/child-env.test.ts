import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { childEnv } from '../support/child-env.ts';

const hostile: Record<string, string> = {
  DEVOS_SERVER_URL: 'https://devos-test.invalid',
  DEVOS_KEYCHAIN_ITEM: 'devos-test-absent',
  DEVOS_BACKUP_DIR: '/devos-test-none',
  DEVOS_PUBLIC_URL: 'https://devos-test.invalid',
  DEVOS_TOKEN_SHELL: 'shell-token',
  CHILD_ENV_KEEP: 'yes',
};
let saved: Record<string, string | undefined> = {};

beforeEach(() => {
  saved = Object.fromEntries(Object.keys(hostile).map((key) => [key, process.env[key]]));
  Object.assign(process.env, hostile);
});

afterEach(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) Reflect.deleteProperty(process.env, key);
    else process.env[key] = value;
  }
});

describe('childEnv: the environment of a DevOS process a test starts', () => {
  test('every DEVOS_ variable of the shell is absent', () => {
    const env = childEnv();
    for (const key of ['DEVOS_SERVER_URL', 'DEVOS_KEYCHAIN_ITEM', 'DEVOS_BACKUP_DIR', 'DEVOS_PUBLIC_URL', 'DEVOS_TOKEN_SHELL']) expect(env[key], key).toBeUndefined();
  });

  test('a variable of the shell that is not DEVOS_ passes with its value', () => {
    expect(childEnv().CHILD_ENV_KEEP).toBe('yes');
  });

  test("the test's own value wins over the shell's", () => {
    expect(childEnv({ DEVOS_SERVER_URL: 'http://127.0.0.1:5000' }).DEVOS_SERVER_URL).toBe('http://127.0.0.1:5000');
  });

  test("the test's own empty string is kept", () => {
    expect(childEnv({ DEVOS_SERVER_URL: '' }).DEVOS_SERVER_URL).toBe('');
  });

  test("the test's own undefined leaves the variable without a value", () => {
    expect(childEnv({ DEVOS_PORT: undefined }).DEVOS_PORT).toBeUndefined();
  });

  test('process.env is unchanged', () => {
    const before = { ...process.env };
    childEnv({ DEVOS_SERVER_URL: 'http://127.0.0.1:5000' });
    expect(process.env).toEqual(before);
  });
});
