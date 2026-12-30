const loopbackNames = ['localhost', '127.0.0.1'];

function parse(uri: string): URL | null {
  try {
    return new URL(uri);
  } catch {
    return null;
  }
}

function loopbackMatch(uri: URL, entry: URL): boolean {
  return (
    entry.protocol === 'http:' &&
    loopbackNames.includes(entry.hostname) &&
    entry.port === '' &&
    uri.protocol === 'http:' &&
    uri.hostname === entry.hostname &&
    uri.pathname === entry.pathname &&
    uri.search === '' &&
    uri.username === '' &&
    uri.password === ''
  );
}

export function allowedRedirect(uri: string, allowlist: readonly string[]): boolean {
  if (uri.includes('#')) return false;
  const parsed = parse(uri);
  if (parsed === null) return false;
  return allowlist.some((entry) => {
    if (entry === uri) return true;
    const allowed = parse(entry);
    return allowed !== null && loopbackMatch(parsed, allowed);
  });
}
