import { sql } from './db.ts';
import { oauthReader, issuer } from './mcp-oauth.ts';
export async function mcpReader(header: string | null) {
  const token = /^Bearer (sift_at_[A-Za-z0-9_-]{43})$/i.exec(header ?? '')?.[1];
  return token ? oauthReader(token) : null;
}

// One row per reader. The database clock sets the fixed minute window across function instances.
export async function allowMcpCall(uid: number): Promise<boolean> {
  const rows = await sql`insert into settings (user_id, key, value)
    values (${uid}, 'mcp:minute', jsonb_build_array(floor(extract(epoch from now()) / 60), 1)::text)
    on conflict (user_id, key) do update set value = case
      when settings.value::jsonb->0 <> excluded.value::jsonb->0 then excluded.value
      else jsonb_build_array(excluded.value::jsonb->0, (settings.value::jsonb->>1)::int + 1)::text end
    where settings.value::jsonb->0 <> excluded.value::jsonb->0 or (settings.value::jsonb->>1)::int < 60
    returning 1`;
  return rows.length > 0;
}

export const mcpDenied = () => new Response(null, { status: 401, headers: {
  'WWW-Authenticate': `Bearer realm="SiftLater", resource_metadata="${issuer()}/.well-known/oauth-protected-resource/api/mcp", scope="library:read"`, 'Cache-Control': 'private, no-store',
} });
