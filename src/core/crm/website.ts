const scheme = /^[a-z][a-z0-9+.-]*:\/\//i;
const hostName = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;

export function websiteDomain(text: string): string | undefined {
  const trimmed = text.trim();
  if (trimmed === '' || /\s|@/.test(trimmed)) return undefined;
  let url: URL;
  try {
    url = new URL(scheme.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  return hostName.test(host) ? host : undefined;
}
