import { mcpRequested } from './config.ts';

// An explicit canonical address keeps OAuth discovery independent of the incoming Host header.
function configuredOrigin(): string | null {
  if (!process.env.SITE_URL) return null;
  try {
    const u = new URL(process.env.SITE_URL);
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
    if (u.username || u.password || u.pathname !== '/' || u.search || u.hash) return null;
    return u.protocol === 'https:' || (loopback && u.protocol === 'http:') ? u.origin : null;
  } catch { return null; }
}

export const mcpEnabled = () => mcpRequested() && !!configuredOrigin()
  && (process.env.SESSION_SECRET?.length ?? 0) >= 32 && (process.env.SIFT_PASSWORD?.length ?? 0) >= 12;

export function issuer() {
  const origin = configuredOrigin();
  if (!origin) throw new Error('Set SITE_URL to the canonical origin of this instance.');
  return origin;
}
export const mcpOff = () => new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
