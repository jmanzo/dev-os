import { describe, expect, test } from 'vitest';
import { nextStep } from '../../../src/core/lead/sequence.ts';

describe('the step after a stored touch', () => {
  test('the next step stops after the breakup', () => {
    expect(nextStep(0)).toBe(1);
    expect(nextStep(4)).toBe(5);
    expect(nextStep(5)).toBeNull();
  });
});
