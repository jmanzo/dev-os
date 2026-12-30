import { shippedEventTypes } from '../../src/core/events/index.ts';
import { runOwnerCli } from '../../src/server/main.ts';
import { operations } from '../../src/server/operations.ts';
import type { Operation } from '../../src/server/operations.ts';
import type { OwnerOptions } from '../../src/server/owner.ts';
import { testEventTypes } from './event-test-types.ts';

const skillsDir = process.env.DEVOS_TEST_SKILLS_DIR;
const githubUrl = process.env.DEVOS_TEST_GITHUB_URL;
const throwMessage = process.env.DEVOS_TEST_THROW_MESSAGE;
const startFailure = process.env.DEVOS_TEST_START_FAILURE;

const throwing: Operation = {
  name: 'test_throw',
  description: 'Throws an error, for the log tests.',
  inputSchema: { type: 'object', properties: {} },
  run: () => {
    throw new Error(throwMessage ?? 'test failure');
  },
};

const registry = [...shippedEventTypes, ...testEventTypes];

const options: OwnerOptions = {
  registry,
  domain: null,
  ...(skillsDir === undefined ? {} : { skillsDir }),
  ...(githubUrl === undefined ? {} : { github: { baseUrl: githubUrl, apiUrl: githubUrl } }),
  ...(throwMessage === undefined ? {} : { operations: [...operations, throwing] }),
};

if (startFailure !== undefined) {
  Object.defineProperty(options, 'registry', {
    enumerable: true,
    get(): never {
      throw new Error(startFailure);
    },
  });
}

void runOwnerCli(process.env, options);
