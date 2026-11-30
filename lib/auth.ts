// The session cookie is "<issued-at>.<user id>.<HMAC>", signed with SESSION_SECRET (and the password, when
// there is one), so changing either signs every device out. A copied cookie stops working when
// its user signs out (users.sessions_after), or after SESSION_DAYS. A self-hosted SiftLater has one password and one user (id 1); the hosted version signs
// people in another way and issues the same cookie for their own user id.
export const SESSION_COOKIE = 'sift_session';
export const SESSION_DAYS = 90;

/** The user every self-hosted sign-in is for. */
export const OWNER_ID = 1;

const enc = new TextEncoder();

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Constant-time comparison, so response timing does not leak how much of a guess was right. */
export function safeEqual(a: string, b: string): boolean {
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/** The signing secret, or null when it is missing or too short: then no session is valid and nobody gets in. */
function secret(): string | null {
  const s = process.env.SESSION_SECRET;
  return s && s.length >= 32 ? s : null;
}

/** The sign-in password, or null when there is none (or it is too short to be safe). */
function password(): string | null {
  const p = process.env.SIFT_PASSWORD;
  return p && p.length >= 12 ? p : null;
}

const sign = (key: string, issued: number, userId: number) =>
  hmacHex(key, `sift-session:${password() ?? ''}:${issued}:${userId}`);

/** A cookie value that signs this user in. Null when no SESSION_SECRET is configured. */
export async function newSessionToken(userId: number, now = Date.now()): Promise<string | null> {
  const key = secret();
  if (!key || !Number.isSafeInteger(userId) || userId <= 0) return null;
  return `${now}.${userId}.${await sign(key, now, userId)}`;
}

/**
 * What a cookie proves: the user it was signed for and when. Null when it is missing, forged, from another
 * password or secret, or older than SESSION_DAYS. Whether that user may still come in (active, not signed
 * out since) is checked against the database (lib/session.ts).
 */
export async function readSession(cookie: string | undefined, now = Date.now()): Promise<{ userId: number; issued: number } | null> {
  const key = secret();
  if (!key || !cookie) return null;
  const [stamp, uid, sig, extra] = cookie.split('.');
  const issued = Number(stamp);
  const userId = Number(uid);
  if (!sig || extra !== undefined || !/^\d{1,15}$/.test(uid) || !Number.isSafeInteger(issued) || userId <= 0) return null;
  if (issued > now + 60_000 || now - issued > SESSION_DAYS * 86_400_000) return null;
  return safeEqual(sig, await sign(key, issued, userId)) ? { userId, issued } : null;
}

/** The user id a cookie was signed for, or null. */
export async function sessionUserId(cookie: string | undefined, now = Date.now()): Promise<number | null> {
  return (await readSession(cookie, now))?.userId ?? null;
}

/**
 * Signing out ends every cookie issued up to that moment, on every device: the cookie carries no device, so
 * this is what makes a copied one stop working. `endedAt` is the user's sessions_after.
 */
export const outlivesSignOut = (issued: number, endedAt: number | null): boolean => endedAt === null || issued > endedAt;

export async function isValidSession(cookie: string | undefined, now = Date.now()): Promise<boolean> {
  return (await sessionUserId(cookie, now)) !== null;
}

/**
 * The only pages open without signing in: the sign-in page (and its data variants), and a share link with its
 * picture, where the random 24-character token is the key. Everything else that reaches proxy.ts needs a session.
 */
export const isPublicPath = (pathname: string): boolean => /^\/(?:login(?:$|\.|\/)|s\/[A-Za-z0-9_-]{24}(?:$|\/image$))/.test(pathname);

/** Refuses to run open: with no password configured (or one too short), no guess is ever right. */
export function isCorrectPassword(guess: string): boolean {
  const p = password();
  return Boolean(p && secret() && safeEqual(guess, p));
}

/** Where to go after signing in. Only paths on this site, never another origin. */
export function safeNext(next: unknown): string {
  const path = typeof next === 'string' ? next : '';
  return /^\/(?![/\\])[\x21-\x7e]*$/.test(path) && !path.startsWith('/login') ? path : '/';
}
