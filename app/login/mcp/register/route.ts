import { mcpEnabled, mcpOff } from '@/lib/mcp-config.ts';
import { body, reply } from '@/lib/mcp-body.ts';
import { register } from '@/lib/mcp-oauth.ts';
export async function POST(req: Request) {
  if (!mcpEnabled()) return mcpOff();
  let data;
  try {
    data = JSON.parse(await body(req, 'application/json'));
  } catch {
    return reply({ error: 'invalid_client_metadata' }, 400);
  }
  const registration = register(data?.redirect_uris, data?.token_endpoint_auth_method ?? 'client_secret_basic');
  return registration
    ? reply(
        { ...registration, grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] },
        201,
      )
    : reply({ error: 'invalid_client_metadata' }, 400);
}
