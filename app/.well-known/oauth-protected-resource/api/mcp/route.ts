import { mcpEnabled, mcpOff } from '@/lib/mcp-config.ts';
import { issuer, resource, scope } from '@/lib/mcp-oauth.ts';
export function GET() {
  if (!mcpEnabled()) return mcpOff();
  return Response.json({
    resource: resource(),
    resource_name: 'SiftLater',
    authorization_servers: [issuer()],
    scopes_supported: [scope],
    bearer_methods_supported: ['header'],
  });
}
