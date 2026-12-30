import { normalize } from '../crm/vocabulary.ts';

export function sourceSlug(source: string): string {
  return normalize(source)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
