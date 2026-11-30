import { getSharedImage } from '@/lib/items.ts';

// The screenshot of a shared item. Same token as the page; no sign-in.
export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const img = await getSharedImage((await ctx.params).token);
  if (!img) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(img.data), {
    headers: {
      'Content-Type': img.mime,
      'Cache-Control': 'private, max-age=3600',
      // Stored images are untrusted: never let a browser sniff or run them as a document.
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  });
}
