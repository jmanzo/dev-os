export type Calendar = { today: string; nextBusinessDay: string; previousBusinessDay: string };

const formatters = new Map<string, Intl.DateTimeFormat>();

export function dateIn(instant: string | Date, timeZone: string): string {
  const date = typeof instant === 'string' ? new Date(instant) : instant;
  let formatter = formatters.get(timeZone);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
    formatters.set(timeZone, formatter);
  }
  return formatter.format(date);
}

export function todayIn(now: Date, timeZone: string): string {
  return dateIn(now, timeZone);
}

const dayMs = 86_400_000;

function shift(date: string, days: number): string {
  return new Date(new Date(`${date}T00:00:00.000Z`).getTime() + days * dayMs).toISOString().slice(0, 10);
}

export function isBusinessDay(date: string): boolean {
  const weekday = new Date(`${date}T00:00:00.000Z`).getUTCDay();
  return weekday !== 0 && weekday !== 6;
}

export function nextBusinessDay(date: string): string {
  let next = shift(date, 1);
  while (!isBusinessDay(next)) next = shift(next, 1);
  return next;
}

export function previousBusinessDay(date: string): string {
  let previous = shift(date, -1);
  while (!isBusinessDay(previous)) previous = shift(previous, -1);
  return previous;
}

export function businessDaysAfter(start: string, today: string): number {
  let count = 0;
  for (let day = shift(start, 1); day <= today; day = shift(day, 1)) {
    if (isBusinessDay(day)) count += 1;
  }
  return count;
}

export function calendarFor(now: Date, timeZone: string): Calendar {
  const today = todayIn(now, timeZone);
  return { today, nextBusinessDay: nextBusinessDay(today), previousBusinessDay: previousBusinessDay(today) };
}
