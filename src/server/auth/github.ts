export type GithubEndpoints = { baseUrl: string; apiUrl: string };
export type GithubApp = GithubEndpoints & { clientId: string; clientSecret: string; callbackUrl: string };

export const githubEndpoints: GithubEndpoints = { baseUrl: 'https://github.com', apiUrl: 'https://api.github.com' };

export function githubAuthorizeUrl(app: GithubApp, state: string, challenge: string): string {
  const url = new URL('/login/oauth/authorize', app.baseUrl);
  url.searchParams.set('client_id', app.clientId);
  url.searchParams.set('redirect_uri', app.callbackUrl);
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('allow_signup', 'false');
  return url.toString();
}

export async function githubUser(app: GithubApp, code: string, verifier: string): Promise<number | null> {
  const exchanged = await fetch(new URL('/login/oauth/access_token', app.baseUrl), {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: app.clientId, client_secret: app.clientSecret, code, redirect_uri: app.callbackUrl, code_verifier: verifier }).toString(),
  });
  if (!exchanged.ok) return null;
  const { access_token: accessToken } = (await exchanged.json()) as { access_token?: unknown };
  if (typeof accessToken !== 'string' || accessToken === '') return null;
  const user = await fetch(new URL('/user', app.apiUrl), {
    headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${accessToken}`, 'user-agent': 'devos' },
  });
  if (!user.ok) return null;
  const { id } = (await user.json()) as { id?: unknown };
  return typeof id === 'number' && Number.isSafeInteger(id) ? id : null;
}
