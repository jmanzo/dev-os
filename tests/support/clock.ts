export type SettableClock = { now: () => Date; set(iso: string): void; advance(ms: number): void };

export function settableClock(start: string): SettableClock {
  let current = new Date(start).getTime();
  return {
    now: () => new Date(current),
    set(iso) {
      current = new Date(iso).getTime();
    },
    advance(ms) {
      current += ms;
    },
  };
}

export function bogota(date: string, time = '09:00'): string {
  return new Date(`${date}T${time}:00.000-05:00`).toISOString();
}
