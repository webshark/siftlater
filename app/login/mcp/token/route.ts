import { mcpEnabled, mcpOff } from '@/lib/mcp-config.ts';
import { body, reply } from '@/lib/mcp-body.ts';
import { authenticate, exchange, unique } from '@/lib/mcp-oauth.ts';
export async function POST(req: Request) {
  if (!mcpEnabled()) return mcpOff();
  let p;
  try {
    p = new URLSearchParams(await body(req, 'application/x-www-form-urlencoded'));
  } catch {
    return reply({ error: 'invalid_request' }, 400);
  }
  if (!unique(p)) return reply({ error: 'invalid_request' }, 400);
  let id = p.get('client_id') ?? '',
    secret = p.get('client_secret') ?? '';
  let method = p.has('client_secret') ? 'client_secret_post' : 'none';
  const header = req.headers.get('authorization');
  if (header) {
    if (!/^Basic [A-Za-z0-9+/=]+$/i.test(header) || secret) return reply({ error: 'invalid_client' }, 401);
    const pair = Buffer.from(header.slice(6), 'base64').toString().split(':');
    if (pair.length !== 2 || (id && id !== pair[0])) return reply({ error: 'invalid_client' }, 401);
    [id, secret] = pair;
    method = 'client_secret_basic';
  }
  if (!authenticate(id, method, secret)) return reply({ error: 'invalid_client' }, 401);
  const result = await exchange(p, id);
  return result ? reply(result) : reply({ error: 'invalid_grant' }, 400);
}
