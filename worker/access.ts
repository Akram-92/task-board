import { createRemoteJWKSet, jwtVerify } from 'jose';

let keys: { issuer: string; set: ReturnType<typeof createRemoteJWKSet> } | undefined;

export function isLocalDev(url: URL): boolean {
  return import.meta.env.DEV && url.protocol === 'http:' &&
    (url.hostname === '127.0.0.1' || url.hostname === 'localhost');
}

export async function canAccess(request: Request, url: URL, env: Env): Promise<boolean> {
  if (isLocalDev(url)) return true;

  if (url.origin !== env.BOARD_ORIGIN || !env.ACCESS_ISSUER || !env.ACCESS_AUD || !env.OWNER_EMAIL) {
    return false;
  }

  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) return false;

  try {
    const issuer = new URL(env.ACCESS_ISSUER);
    if (issuer.protocol !== 'https:' || !issuer.hostname.endsWith('.cloudflareaccess.com')) return false;
    if (keys?.issuer !== issuer.origin) {
      keys = {
        issuer: issuer.origin,
        set: createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer)),
      };
    }

    const { payload } = await jwtVerify(token, keys.set, {
      issuer: issuer.origin,
      audience: env.ACCESS_AUD,
      algorithms: ['RS256'],
      requiredClaims: ['exp', 'sub', 'email'],
    });
    return typeof payload.email === 'string' && payload.email.toLowerCase() === env.OWNER_EMAIL.toLowerCase();
  } catch {
    return false;
  }
}
