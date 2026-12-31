import { branding } from '../shared/branding';
import { loginPage } from './login-page';

export type BoardAuthEnv = Env & {
  OTP_SIGNING_KEY?: string;
};

const SESSION_COOKIE = '__Host-sd_tasks_session';
const CHALLENGE_COOKIE = '__Host-sd_tasks_challenge';
const CODE_SECONDS = 600;
const SESSION_SECONDS = 7 * 24 * 60 * 60;
const MAX_FORM_BYTES = 2048;
const encoder = new TextEncoder();

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function token(): string {
  return hex(crypto.getRandomValues(new Uint8Array(32)));
}

function epoch(): number {
  return Math.floor(Date.now() / 1000);
}

async function digest(value: string): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))));
}

async function codeDigest(secret: string, challenge: string, code: string): Promise<string> {
  const signer = await crypto.subtle.importKey('raw', encoder.encode(secret), {
    name: 'HMAC',
    hash: 'SHA-256',
  }, false, ['sign']);
  return hex(new Uint8Array(await crypto.subtle.sign('HMAC', signer, encoder.encode(challenge + ':' + code))));
}

function newCode(): string {
  const sample = new Uint32Array(1);
  // Reject the remainder so each six-digit code has the same probability.
  do {
    crypto.getRandomValues(sample);
  } while (sample[0] >= 4_294_000_000);
  return String(sample[0] % 1_000_000).padStart(6, '0');
}

function readCookie(request: Request, name: string): string | null {
  const prefix = name + '=';
  const value = request.headers.get('Cookie')?.split(';').map((part) => part.trim())
    .find((part) => part.startsWith(prefix))?.slice(prefix.length);
  return value && /^[a-f0-9]{64}$/.test(value) ? value : null;
}

function cookie(name: string, value: string, maxAge: number): string {
  return name + '=' + value + '; Path=/; Max-Age=' + maxAge + '; Secure; HttpOnly; SameSite=Lax';
}

export function authRedirect(path: string, cookies: string[] = []): Response {
  const headers = new Headers({ Location: path, 'Cache-Control': 'no-store' });
  for (const value of cookies) headers.append('Set-Cookie', value);
  return new Response(null, { status: 303, headers });
}

async function readForm(request: Request): Promise<URLSearchParams | null> {
  if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/x-www-form-urlencoded') {
    return null;
  }
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let data = '';
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_FORM_BYTES) {
        await reader.cancel();
        return null;
      }
      data += decoder.decode(value, { stream: true });
    }
    return new URLSearchParams(data + decoder.decode());
  } finally {
    reader.releaseLock();
  }
}

async function reserveDelivery(db: D1Database, now: number): Promise<boolean> {
  const hour = Math.floor(now / 3_600);
  const day = Math.floor(now / 86_400);
  const row = await db.prepare(`
    UPDATE login_delivery_budget
    SET next_send_at = ?1 + 60,
        hour_count = CASE WHEN hour_bucket = ?2 THEN hour_count + 1 ELSE 1 END,
        hour_bucket = ?2,
        day_count = CASE WHEN day_bucket = ?3 THEN day_count + 1 ELSE 1 END,
        day_bucket = ?3
    WHERE id = 1 AND next_send_at <= ?1
      AND (hour_bucket <> ?2 OR hour_count < 6)
      AND (day_bucket <> ?3 OR day_count < 20)
    RETURNING id
  `).bind(now, hour, day).first();
  return row !== null;
}

async function deliverCode(env: BoardAuthEnv, code: string): Promise<void> {
  if (!env.LOGIN_EMAIL) throw new Error('Login email delivery is not configured.');
  await env.LOGIN_EMAIL.send({
    to: env.OWNER_EMAIL,
    from: { email: env.LOGIN_FROM, name: branding.name + ' ' + branding.appName },
    subject: 'Your ' + branding.name + ' ' + branding.appName + ' sign-in code',
    text: 'Your sign-in code is ' + code + '. It expires in 10 minutes and can be used once. If you didn’t request it, you can ignore this email.',
  });
}

export async function hasBoardSession(request: Request, env: BoardAuthEnv): Promise<boolean> {
  const session = readCookie(request, SESSION_COOKIE);
  if (!session) return false;
  return Boolean(await env.DB.prepare(
    'SELECT 1 FROM login_sessions WHERE token_hash = ? AND email = ? AND expires_at > ?',
  ).bind(await digest(session), env.OWNER_EMAIL, epoch()).first());
}

async function requestCode(form: URLSearchParams, env: BoardAuthEnv): Promise<Response> {
  const email = form.get('email')?.trim().toLowerCase();
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(email)) {
    return loginPage({ step: 'email', error: 'Enter a valid email address.' }, 400);
  }

  const challenge = token();
  const next = () => authRedirect('/login/code', [cookie(CHALLENGE_COOKIE, challenge, CODE_SECONDS)]);
  // Unknown addresses get the same redirect and a challenge cookie that can never be redeemed.
  if (email !== env.OWNER_EMAIL.toLowerCase()) return next();
  if (!env.OTP_SIGNING_KEY || env.OTP_SIGNING_KEY.length < 32 || !env.LOGIN_FROM) {
    return loginPage({ step: 'email', error: 'Sign-in is temporarily unavailable. Please try again later.' }, 503);
  }

  const now = epoch();
  if (!await reserveDelivery(env.DB, now)) {
    return loginPage({ step: 'email', error: 'Too many code requests. Wait and try again.' }, 429);
  }

  const code = newCode();
  const challengeHash = await digest(challenge);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM login_challenges WHERE expires_at <= ?').bind(now),
    env.DB.prepare('DELETE FROM login_sessions WHERE expires_at <= ?').bind(now),
    env.DB.prepare(`
      INSERT INTO login_challenges (token_hash, code_hash, expires_at, attempts_left)
      VALUES (?, ?, ?, 5)
    `).bind(challengeHash, await codeDigest(env.OTP_SIGNING_KEY, challenge, code), now + CODE_SECONDS),
  ]);
  try {
    await deliverCode(env, code);
  } catch (error) {
    await env.DB.prepare('DELETE FROM login_challenges WHERE token_hash = ?').bind(challengeHash).run();
    const providerCode = error instanceof Error && 'code' in error && typeof error.code === 'string' &&
      /^E_[A-Z_]+$/.test(error.code) ? error.code : undefined;
    console.error('Board sign-in email delivery failed.', { providerCode });
    return loginPage({ step: 'email', error: 'The code could not be delivered. Please try again shortly.' }, 503);
  }
  return next();
}

async function verifyCode(request: Request, form: URLSearchParams, env: BoardAuthEnv): Promise<Response> {
  const challenge = readCookie(request, CHALLENGE_COOKIE);
  const code = form.get('code')?.trim();
  const invalid = () => loginPage({
    step: 'code',
    error: 'That code is invalid or expired. Try again, or request a new code.',
  }, 400);

  if (!challenge || !code || !/^\d{6}$/.test(code) || !env.OTP_SIGNING_KEY || env.OTP_SIGNING_KEY.length < 32) {
    return invalid();
  }

  const session = token();
  const [sessionHash, challengeHash, entered] = await Promise.all([
    digest(session), digest(challenge), codeDigest(env.OTP_SIGNING_KEY, challenge, code),
  ]);
  const now = epoch();

  // The update and session insert commit together. A redeemed challenge has no attempts remaining.
  const [, inserted] = await env.DB.batch([
    env.DB.prepare(`
      UPDATE login_challenges
      SET attempts_left = CASE WHEN code_hash = ?1 THEN 0 ELSE attempts_left - 1 END,
          accepted_session = CASE WHEN code_hash = ?1 THEN ?2 ELSE NULL END
      WHERE token_hash = ?3 AND expires_at > ?4 AND attempts_left > 0
    `).bind(entered, sessionHash, challengeHash, now),
    env.DB.prepare(`
      INSERT INTO login_sessions (token_hash, email, expires_at)
      SELECT ?1, ?2, ?3 FROM login_challenges
      WHERE token_hash = ?4 AND accepted_session = ?1
    `).bind(sessionHash, env.OWNER_EMAIL, now + SESSION_SECONDS, challengeHash),
  ]);
  if (inserted.meta.changes !== 1) return invalid();

  return authRedirect('/', [
    cookie(CHALLENGE_COOKIE, '', 0),
    cookie(SESSION_COOKIE, session, SESSION_SECONDS),
  ]);
}

export function isAuthPath(path: string): boolean {
  return path === '/login' || path === '/login/code' || path.startsWith('/auth/');
}

export async function boardAuth(request: Request, url: URL, env: BoardAuthEnv): Promise<Response> {
  if (request.method === 'GET' && (url.pathname === '/login' || url.pathname === '/login/code')) {
    if (await hasBoardSession(request, env)) return authRedirect('/');
    if (url.pathname === '/login') return loginPage({ step: 'email' });
    return readCookie(request, CHALLENGE_COOKIE) ? loginPage({ step: 'code' }) : authRedirect('/login');
  }

  if (request.method !== 'POST' || request.headers.get('Origin') !== url.origin) {
    return new Response('This sign-in request is not allowed.', {
      status: 403, headers: { 'Cache-Control': 'no-store' },
    });
  }
  if (url.pathname === '/auth/sign-out') {
    const session = readCookie(request, SESSION_COOKIE);
    if (session) {
      await env.DB.prepare('DELETE FROM login_sessions WHERE token_hash = ?').bind(await digest(session)).run();
    }
    return authRedirect('/login', [cookie(SESSION_COOKIE, '', 0), cookie(CHALLENGE_COOKIE, '', 0)]);
  }

  const form = await readForm(request);
  if (!form) return loginPage({ step: 'email', error: 'Try submitting the sign-in form again.' }, 400);
  if (url.pathname === '/auth/request-code') return requestCode(form, env);
  if (url.pathname === '/auth/verify-code') return verifyCode(request, form, env);

  return new Response('Not found.', { status: 404, headers: { 'Cache-Control': 'no-store' } });
}
