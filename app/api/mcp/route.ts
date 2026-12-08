import { mcpEnabled, mcpOff } from '@/lib/mcp-config.ts';
import { mcpDenied, mcpReader, allowMcpCall } from '@/lib/mcp-access.ts';
import { mcpPost } from '@/lib/mcp-http.ts';
import { issuer } from '@/lib/mcp-oauth.ts';

export async function POST(req: Request) {
  if (!mcpEnabled()) return mcpOff();
  const uid = await mcpReader(req.headers.get('authorization'));
  if (!uid) return mcpDenied();
  if (!await allowMcpCall(uid)) return new Response(null, { status: 429, headers: { 'Retry-After': '60', 'Cache-Control': 'no-store' } });
  return mcpPost(req, uid, issuer());
}
