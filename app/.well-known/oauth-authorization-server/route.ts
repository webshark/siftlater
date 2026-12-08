import { mcpEnabled, mcpOff } from '@/lib/mcp-config.ts';
import { issuer, scope } from '@/lib/mcp-oauth.ts';
export function GET() {
  if (!mcpEnabled()) return mcpOff();
  const base = issuer();
  return Response.json({
    issuer: base,
    authorization_endpoint: base + '/connect/mcp',
    token_endpoint: base + '/login/mcp/token',
    registration_endpoint: base + '/login/mcp/register',
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    scopes_supported: [scope, 'offline_access'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_basic', 'client_secret_post'],
    authorization_response_iss_parameter_supported: true,
  });
}
