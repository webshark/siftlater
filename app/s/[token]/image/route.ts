import { getSharedImage } from '@/lib/items.ts';

// The public cover or an explicitly shared screenshot. Uses the same token as the page.
export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const noStore = { 'Cache-Control': 'private, no-store' };
  const img = await getSharedImage((await ctx.params).token);
  if (!img) return new Response('Not found', { status: 404, headers: noStore });
  return new Response(new Uint8Array(img.data), {
    headers: {
      'Content-Type': img.mime,
      ...noStore,
      // Stored images are untrusted: never let a browser sniff or run them as a document.
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  });
}
