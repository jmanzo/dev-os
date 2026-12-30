import { describe, expect, test } from 'vitest';
import { acquisitionCostText, formatDollars, parseDollars, roiText } from '../../../src/core/money/amounts.ts';

describe('parseDollars', () => {
  test.each([
    ['14.99', 1499],
    ['14.9', 1490],
    ['450', 45000],
    ['0.01', 1],
    ['0', 0],
  ])('%s is %i cents', (text, cents) => {
    expect(parseDollars(text)).toBe(cents);
  });

  test.each(['14.999', '-1', '1,000', ' 1', '', '12345678'])('%j is refused', (text) => {
    expect(parseDollars(text)).toBeUndefined();
  });
});

describe('formatDollars', () => {
  test.each([
    [1499, '14.99'],
    [648237, '6482.37'],
    [0, '0.00'],
  ])('%i cents is %s', (cents, text) => {
    expect(formatDollars(cents)).toBe(text);
  });
});

describe('acquisitionCostText', () => {
  test('n/a with no acquisitions', () => {
    expect(acquisitionCostText(51260, 0)).toBe('n/a');
  });

  test.each([
    [51260, 7, '73.23'],
    [40000, 4, '100.00'],
    [20000, 3, '66.67'],
    [10000, 3, '33.33'],
    [0, 2, '0.00'],
  ])('%i cents over %i is %s', (spend, acquisitions, text) => {
    expect(acquisitionCostText(spend, acquisitions)).toBe(text);
  });
});

describe('roiText', () => {
  test('n/a with no spend', () => {
    expect(roiText(648237, 0)).toBe('n/a');
  });

  test.each([
    [648237, 51260, '11.6x'],
    [440000, 40000, '10.0x'],
    [0, 40000, '-1.0x'],
    [2100, 2000, '0.1x'],
    [2000, 2000, '0.0x'],
    [1900, 2000, '-0.1x'],
    [1, 3, '-0.7x'],
  ])('net %i over spend %i is %s', (net, spend, text) => {
    expect(roiText(net, spend)).toBe(text);
  });
});
