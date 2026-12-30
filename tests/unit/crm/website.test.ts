import { describe, expect, test } from 'vitest';
import { websiteDomain } from '../../../src/core/crm/website.ts';

describe('websiteDomain gives the domain that identifies an organization (R7)', () => {
  test.each([
    ['https://www.Acme.com/es/contacto', 'acme.com'],
    ['acme.com', 'acme.com'],
    ['WWW.ACME.COM', 'acme.com'],
    ['http://acme.com:8080/', 'acme.com'],
    ['shop.acme.com', 'shop.acme.com'],
    ['www.shop.acme.com', 'shop.acme.com'],
    ['www.www.acme.com', 'www.acme.com'],
  ])('%s → %s', (text, domain) => {
    expect(websiteDomain(text)).toBe(domain);
  });

  test.each(['acme', '', 'not a site', 'mailto:ana@acme.com', 'ana@acme.com'])('%j is not a website', (text) => {
    expect(websiteDomain(text)).toBeUndefined();
  });
});
