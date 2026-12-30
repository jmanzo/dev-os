export function normalize(value: string): string {
  return value.normalize('NFC').trim().toLowerCase();
}

export function foldForm(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[\s\-_.]/g, '')
    .toLowerCase();
}

export function distance(a: string, b: string): number {
  const rows = a.length + 1;
  const columns = b.length + 1;
  const table: number[][] = Array.from({ length: rows }, (_, i) => Array.from({ length: columns }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  const cell = (i: number, j: number): number => table[i]?.[j] ?? 0;
  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < columns; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(cell(i - 1, j) + 1, cell(i, j - 1) + 1, cell(i - 1, j - 1) + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) best = Math.min(best, cell(i - 2, j - 2) + 1);
      const row = table[i];
      if (row) row[j] = best;
    }
  }
  return cell(a.length, b.length);
}

function allowed(length: number): number {
  if (length <= 3) return 0;
  return length <= 7 ? 1 : 2;
}

function foldedDistance(a: string, b: string): number {
  return distance(foldForm(a), foldForm(b));
}

export function isNear(a: string, b: string): boolean {
  if (a === b) return false;
  const left = foldForm(a);
  const right = foldForm(b);
  if (left === right) return true;
  return distance(left, right) <= allowed(Math.min(left.length, right.length));
}

export function nearMatches(value: string, candidates: Iterable<string>): string[] {
  return [...new Set(candidates)]
    .filter((candidate) => isNear(value, candidate))
    .map((candidate) => ({ candidate, distance: foldedDistance(value, candidate) }))
    .sort((a, b) => a.distance - b.distance || (a.candidate < b.candidate ? -1 : a.candidate > b.candidate ? 1 : 0))
    .slice(0, 5)
    .map((entry) => entry.candidate);
}
