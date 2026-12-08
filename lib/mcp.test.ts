import { test } from 'node:test';
import assert from 'node:assert/strict';

test('MCP requires a bearer token and returns bounded, explicitly selected fields', async () => {
  const { mcpReader } = await import('./mcp-access.ts');
  const { itemForMcp } = await import('./mcp-tools.ts');
  for (const header of [null, '', 'Bearer invalid', 'sift_session=cookie']) assert.equal(await mcpReader(header), null);
  const projected = itemForMcp({ title: 'x'.repeat(400), share_token: 'private', score: 5, note: 'mine',
    related_notes: ['private'], error: 'private' } as import('./items.ts').Item);
  assert.equal(projected.title?.length, 300);
  assert.deepEqual(Object.keys(projected).sort(), 'author id kept kind saved source state status summary tags title topic url'.split(' ').sort());
});

test('MCP negotiates tools and checks the origin, body size and item arguments', async () => {
  const { mcpPost } = await import('./mcp-http.ts');
  const rpc = (msg: unknown, origin = 'https://sift.test') => mcpPost(new Request('https://sift.test/api/mcp', {
    method: 'POST', headers: { 'Content-Type': 'application/json', origin }, body: JSON.stringify(msg),
  }), 1, 'https://sift.test');
  const msg = { jsonrpc: '2.0', id: 1, method: 'tools/list' };
  assert.equal((await rpc(msg, 'null')).status, 403);
  assert.equal((await rpc('x'.repeat(17000))).status, 413);
  assert.equal((await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
  assert.deepEqual((await (await rpc(msg)).json()).result.tools.map((t: { name: string }) => t.name),
    ['search', 'list_items', 'get_item', 'list_topics']);
  const denied = await rpc({ ...msg, method: 'tools/call', params: { name: 'get_item', arguments: { id: 1, user_id: 2 } } });
  assert.equal((await denied.json()).result.isError, true);
});
