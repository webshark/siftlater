// The version now live, so an open page can tell it is out of date (see NewVersion). Vercel sets the commit;
// elsewhere it is empty and the page never asks to refresh.
export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json({ version: process.env.VERCEL_GIT_COMMIT_SHA ?? '' }, { headers: { 'Cache-Control': 'no-store' } });
}
