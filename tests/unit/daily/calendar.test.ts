import { describe, expect, test } from 'vitest';
import {
  businessDaysAfter,
  calendarFor,
  dateIn,
  isBusinessDay,
  nextBusinessDay,
  previousBusinessDay,
  todayIn,
} from '../../../src/core/daily/calendar.ts';

const zone = 'America/Bogota';

describe('the calendar in America/Bogota (R2)', () => {
  test('dateIn gives the local date of an instant', () => {
    expect(dateIn('2026-11-21T04:30:00.000Z', zone)).toBe('2026-11-20');
    expect(dateIn('2026-11-21T05:00:00.000Z', zone)).toBe('2026-11-21');
    expect(todayIn(new Date('2026-11-21T04:30:00.000Z'), zone)).toBe('2026-11-20');
  });

  test('isBusinessDay is Monday to Friday', () => {
    expect(isBusinessDay('2026-11-20')).toBe(true);
    expect(isBusinessDay('2026-11-21')).toBe(false);
    expect(isBusinessDay('2026-11-22')).toBe(false);
    expect(isBusinessDay('2026-11-23')).toBe(true);
  });

  test('nextBusinessDay', () => {
    for (const day of ['2026-11-20', '2026-11-21', '2026-11-22']) expect(nextBusinessDay(day)).toBe('2026-11-23');
    expect(nextBusinessDay('2026-11-23')).toBe('2026-11-24');
    expect(nextBusinessDay('2026-12-31')).toBe('2027-01-01');
  });

  test('previousBusinessDay', () => {
    for (const day of ['2026-11-23', '2026-11-21', '2026-11-22']) expect(previousBusinessDay(day)).toBe('2026-11-20');
    expect(previousBusinessDay('2026-11-25')).toBe('2026-11-24');
  });

  test('businessDaysAfter counts business days x with start < x <= today', () => {
    expect(businessDaysAfter('2026-11-20', '2026-11-24')).toBe(2);
    expect(businessDaysAfter('2026-11-20', '2026-11-25')).toBe(3);
    expect(businessDaysAfter('2026-11-21', '2026-11-23')).toBe(1);
    expect(businessDaysAfter('2026-11-25', '2026-11-25')).toBe(0);
    expect(businessDaysAfter('2026-12-30', '2027-01-04')).toBe(3);
  });

  test('calendarFor is computed once from now', () => {
    expect(calendarFor(new Date('2026-11-25T14:00:00.000Z'), zone)).toEqual({ today: '2026-11-25', nextBusinessDay: '2026-11-26', previousBusinessDay: '2026-11-24' });
  });
});
