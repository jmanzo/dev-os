export const maxCents = 100_000_000;
export const dollarPattern = '^\\d{1,7}(\\.\\d{1,2})?$';

const dollars = new RegExp(dollarPattern);

export function parseDollars(text: string): number | undefined {
  if (!dollars.test(text)) return undefined;
  const [whole = '0', fraction = ''] = text.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

export function formatDollars(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const size = Math.abs(cents);
  return `${sign}${String(Math.floor(size / 100))}.${String(size % 100).padStart(2, '0')}`;
}

function roundedQuotient(numerator: number, denominator: number): number {
  const size = Math.floor((2 * Math.abs(numerator) + denominator) / (2 * denominator));
  return numerator < 0 ? -size : size;
}

export function acquisitionCostText(spendCents: number, acquisitions: number): string {
  if (acquisitions === 0) return 'n/a';
  return formatDollars(roundedQuotient(spendCents, acquisitions));
}

export function roiText(netCents: number, spendCents: number): string {
  if (spendCents === 0) return 'n/a';
  const tenths = roundedQuotient(10 * (netCents - spendCents), spendCents);
  const sign = tenths < 0 ? '-' : '';
  const size = Math.abs(tenths);
  return `${sign}${String(Math.floor(size / 10))}.${String(size % 10)}x`;
}
