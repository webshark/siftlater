import { z } from 'zod';
import { counts, getContent, getItem, listItems, topics, type Item } from './items.ts';
import { stateOf } from './export.ts';

const search = z.strictObject({ query: z.string().trim().min(1).max(300), limit: z.int().min(1).max(20).optional() });
const list = z.strictObject({ tab: z.enum(['new', 'viewed', 'keep', 'archive', 'all']).optional(),
  topic: z.string().min(1).max(100).optional(), limit: z.int().min(1).max(20).optional() });
const item = z.strictObject({ id: z.int().positive(), content: z.boolean().optional(), offset: z.int().nonnegative().optional() });
const empty = z.strictObject({});

const tool = (name: string, description: string, schema: z.ZodObject) => ({
  name, description, inputSchema: z.toJSONSchema(schema),
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
});
export const mcpTools = [
  tool('search', 'Search saved items by keywords. Returns matching summaries and original links.', search),
  tool('list_items', 'Browse saved items by tab and optional topic. The default tab is new.', list),
  tool('get_item', 'Read a saved summary and personal note. Set content to true for paged article text or a transcript.', item),
  tool('list_topics', 'List saved topics with item counts and totals by inbox tab.', empty),
];

export function itemForMcp(i: Item) {
  return {
    id: i.id, title: i.title?.slice(0, 300), url: i.url && i.url.length <= 2048 ? i.url : null,
    kind: i.kind, source: i.source?.slice(0, 100), author: i.author?.slice(0, 100), topic: i.topic?.slice(0, 100),
    tags: i.tags?.slice(0, 12).map(t => t.slice(0, 60)), summary: i.summary?.slice(0, 1500),
    saved: i.created_at, state: stateOf(i), kept: i.kept, status: i.status,
  };
}

export async function callMcpTool(uid: number, name: string, args: unknown) {
  switch (name) {
    case 'search': {
      const { query, limit = 10 } = search.parse(args);
      return (await listItems(uid, { tab: 'all', q: query, limit })).map(itemForMcp);
    }
    case 'list_items': {
      const { tab = 'new', topic, limit = 20 } = list.parse(args);
      return (await listItems(uid, { tab, topic, limit })).map(itemForMcp);
    }
    case 'list_topics': {
      empty.parse(args);
      const [byTopic, tabs] = await Promise.all([topics(uid), counts(uid)]);
      return { topics: byTopic.slice(0, 200).map(t => ({ topic: t.topic.slice(0, 100), count: t.n })), tabs };
    }
    case 'get_item': {
      const { id, content, offset = 0 } = item.parse(args);
      const i = await getItem(uid, id);
      if (!i) throw new Error('Item unavailable');
      const detail = { ...itemForMcp(i), lang: i.lang, length: i.length, note: i.note?.slice(0, 2000),
        takeaways: i.takeaways?.slice(0, 15).map(t => t.slice(0, 1000)) };
      if (!content) return detail;
      const source = await getContent(uid, id);
      const end = offset + 20_000;
      return { ...detail, content: source?.slice(offset, end) ?? null, next_offset: source && source.length > end ? end : null };
    }
    default: throw new Error('Unknown tool');
  }
}
