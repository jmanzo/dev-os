type Json = unknown;

function clean(value: Json): Json {
  if (Array.isArray(value)) return (value as Json[]).map(clean).filter((item) => !isEmpty(item));
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value as Record<string, Json>)
      .map(([key, inner]) => [key, clean(inner)] as const)
      .filter(([, inner]) => !isEmpty(inner));
    return Object.fromEntries(entries);
  }
  return value;
}

function isEmpty(value: Json): boolean {
  if (value === null || value === undefined || value === false || value === '') return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'object') return Object.keys(value).length === 0;
  return false;
}

export function compact(value: Record<string, Json>, options: { keep?: readonly string[] } = {}): Record<string, Json> {
  const keep = options.keep ?? [];
  const result: Record<string, Json> = {};
  for (const [key, inner] of Object.entries(value)) {
    const cleaned = clean(inner);
    if (keep.includes(key)) result[key] = cleaned;
    else if (!isEmpty(cleaned)) result[key] = cleaned;
  }
  return result;
}

export function toSecond(instant: string): string {
  return `${instant.slice(0, 19)}Z`;
}
