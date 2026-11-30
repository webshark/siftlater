import { exportPage } from '@/lib/items.ts';
import { currentUser } from '@/lib/session.ts';
import { localDate, timeZone } from '@/lib/when.ts';
import { csvHead, csvLine, exportFormat, jsonHead, jsonItem, jsonTail } from '@/lib/export.ts';

// The signed-in user's saved items as a file: /api/export?format=json (everything) or ?format=csv (a table).
// Sent page by page as it is read, because a response that is not streamed may be 4.5 MB at most.
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return new Response('Unauthorized', { status: 401 });
  const uid = user.id;
  const tz = timeZone(user.timezone);
  const format = exportFormat(new URL(req.url).searchParams.get('format'));
  if (!format) return new Response('Not found', { status: 404 });

  // The first page is read before anything is sent, so a database failure is a plain error, not half a file.
  let page = await exportPage(uid, 0);
  const text = new TextEncoder();
  let count = 0;
  let started = false;

  const body = new ReadableStream<Uint8Array>({
    async pull(out) {
      try {
        if (!started) {
          started = true;
          out.enqueue(text.encode(format === 'json' ? jsonHead(new Date().toISOString()) : csvHead()));
        }
        if (!page.length) {
          if (format === 'json') out.enqueue(text.encode(jsonTail(count)));
          return out.close();
        }
        let chunk = '';
        for (const i of page) chunk += format === 'json' ? jsonItem(i, count++ === 0) : csvLine(i, tz);
        out.enqueue(text.encode(chunk));
        page = await exportPage(uid, page[page.length - 1].id);
      } catch (e) {
        // The download fails visibly in the browser instead of ending as a file that looks complete.
        console.error('export: stopped part way:', (e as Error)?.message);
        out.error(e);
      }
    },
  });

  return new Response(body, {
    headers: {
      'Content-Type': format === 'json' ? 'application/json; charset=utf-8' : 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="siftlater-${localDate(new Date(), tz)}.${format}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
