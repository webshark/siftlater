import { createHmac, randomBytes, createHash } from 'node:crypto';
import { safeEqual } from './auth.ts';
import { issuer } from './mcp-config.ts';
export { issuer };
import { sql } from './db.ts';

export const resource = () => issuer() + '/api/mcp';
export const scope = 'library:read';
const random = () => randomBytes(32).toString('base64url');
const hash = (s: string) => createHash('sha256').update(s).digest('base64url');
function sign(kind: string, value: string) {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error('Missing signing key');
  return createHmac('sha256', secret)
    .update(JSON.stringify(['sift-mcp', issuer(), kind, value]))
    .digest('base64url');
}
export function appName(uri: string) {
  if (/^https:\/\/chatgpt\.com\/(connector_platform_oauth_redirect|connector\/oauth\/[A-Za-z0-9_-]+)$/.test(uri))
    return 'ChatGPT';
  if (
    /^http:\/\/(localhost|127\.0\.0\.1):[0-9]{1,5}\/callback$/.test(uri) &&
    Number(uri.split(':')[2].split('/')[0]) <= 65535
  )
    return 'Local app';
  return null;
}
type Client = { redirects: string[]; method: string; nonce: string };
export function register(redirects: unknown, method: unknown) {
  if (
    !Array.isArray(redirects) ||
    !redirects.length ||
    redirects.length > 5 ||
    !redirects.every((u) => typeof u === 'string' && u.length < 250 && (appName(u) || /^http:\/\/(localhost|127\.0\.0\.1)\/callback$/.test(u)))
  )
    return null;
  if (typeof method !== 'string' || !['none', 'client_secret_post', 'client_secret_basic'].includes(method))
    return null;
  const data = Buffer.from(JSON.stringify({ redirects, method, nonce: random() })).toString('base64url');
  const id = data + '.' + sign('registration', data);
  return {
    client_id: id,
    redirect_uris: redirects,
    token_endpoint_auth_method: method,
    ...(method === 'none' ? {} : { client_secret: sign('client-secret', id), client_secret_expires_at: 0 }),
  };
}
function client(id: string): Client | null {
  const [data, sig, ...rest] = id.split('.');
  if (!data || !sig || rest.length || id.length > 3000 || !safeEqual(sig, sign('registration', data))) return null;
  return JSON.parse(Buffer.from(data, 'base64url').toString());
}
export function unique(p: URLSearchParams) {
  return new Set(p.keys()).size === p.size;
}
export function authorization(p: URLSearchParams) {
  const id = p.get('client_id') ?? '',
    uri = p.get('redirect_uri') ?? '',
    challenge = p.get('code_challenge') ?? '';
  const c = client(id);
  if (
    !unique(p) ||
    !c ||
    !appName(uri) ||
    !c.redirects.some(
      (u) =>
        u === uri ||
        (u.startsWith('http://') &&
          appName(uri) === 'Local app' &&
          new URL(u).hostname === new URL(uri).hostname),
    )
  )
    return null;
  if (
    p.get('response_type') !== 'code' ||
    p.get('code_challenge_method') !== 'S256' ||
    !/^[\w-]{43}$/.test(challenge)
  )
    return null;
  const requested = (p.get('scope') ?? scope).split(' ');
  if (!requested.includes(scope) || requested.some((s) => s !== scope && s !== 'offline_access')) return null;
  if ((p.get('resource') ?? resource()) !== resource() || (p.get('state')?.length ?? 0) > 1024) return null;
  return { id, uri, challenge, label: appName(uri)!, state: p.get('state') };
}
export type Approval = NonNullable<ReturnType<typeof authorization>>;
export function callback(a: Approval, code?: string) {
  const url = new URL(a.uri);
  url.searchParams.set(code ? 'code' : 'error', code ?? 'access_denied');
  if (a.state !== null) url.searchParams.set('state', a.state);
  url.searchParams.set('iss', issuer());
  return url.href;
}
export function connectionName(value: unknown) {
  return typeof value === 'string' ? value.trim().slice(0, 64) : '';
}
export async function grant(uid: number, a: Approval, nickname?: string) {
  const label = a.label === 'Local app' ? connectionName(nickname) || a.label : a.label;
  const code = random();
  await sql`delete from mcp_connections where user_id=${uid} and expires_at <= now()`;
  const rows =
    await sql`insert into mcp_connections(user_id,client_id,label,audience,redirect_uri,challenge,code_hash)
    select id,${a.id},${label},${resource()},${a.uri},${a.challenge},${hash(code)} from users where id=${uid} and status='active' returning id`;
  return rows.length ? code : undefined;
}
export function authenticate(id: string, method: string, secret: string) {
  const c = client(id);
  return c?.method === method && (method === 'none' || safeEqual(secret, sign('client-secret', id)));
}
export async function exchange(p: URLSearchParams, id: string) {
  const access = 'sift_at_' + random();
  const refresh = random();
  const refreshToken = (family: string, value: string) =>
    family + '.' + value + '.' + sign('refresh', family + '.' + value);
  if ((p.get('resource') ?? resource()) !== resource() || (p.has('scope') && p.get('scope') !== scope))
    return null;
  let family: string;
  if (p.get('grant_type') === 'authorization_code') {
    const verifier = p.get('code_verifier') ?? '';
    if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return null;
    const [row] =
      await sql`update mcp_connections c set code_hash=null,access_hash=${hash(access)},access_until=now()+interval '1 hour',
      refresh_hash=${hash(refresh)},expires_at=now()+interval '30 days' from users u where u.id=c.user_id and u.status='active'
      and c.client_id=${id} and c.audience=${resource()} and c.redirect_uri=${p.get('redirect_uri')} and c.code_hash=${hash(p.get('code') ?? '')}
      and c.challenge=${hash(verifier)} and c.expires_at>now() returning c.id`;
    if (!row) return null;
    family = String(row.id);
  } else if (p.get('grant_type') === 'refresh_token') {
    const [fid, value, sig, ...rest] = (p.get('refresh_token') ?? '').split('.');
    if (
      !/^\d{1,18}$/.test(fid) ||
      !value ||
      !sig ||
      rest.length ||
      !safeEqual(sig, sign('refresh', fid + '.' + value))
    )
      return null;
    const [row] =
      await sql`update mcp_connections c set access_hash=${hash(access)},access_until=now()+interval '1 hour',refresh_hash=${hash(refresh)}
      from users u where c.id=${fid} and c.user_id=u.id and u.status='active' and c.client_id=${id} and c.audience=${resource()}
      and c.refresh_hash=${hash(value)} and c.expires_at>now() returning c.id`;
    if (!row) {
      await sql`delete from mcp_connections where id=${fid} and client_id=${id} and audience=${resource()}`;
      return null;
    }
    family = fid;
  } else return null;
  return {
    access_token: access,
    token_type: 'Bearer',
    expires_in: 3600,
    scope,
    refresh_token: refreshToken(family, refresh),
  };
}
export async function oauthReader(token: string) {
  const [row] =
    await sql`select u.id from mcp_connections c join users u on u.id=c.user_id where c.access_hash=${hash(token)}
    and c.audience=${resource()} and c.access_until>now() and c.expires_at>now() and u.status='active'`;
  return row ? Number(row.id) : null;
}
