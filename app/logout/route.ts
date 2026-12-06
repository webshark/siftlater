import { cookies } from 'next/headers';
import { SESSION_COOKIE, outlivesSignOut, readSession } from '@/lib/auth.ts';
import { endSessions, getUser } from '@/lib/users.ts';

// Sign out. A route, not a server action, because only a response of its own can carry Clear-Site-Data: it
// empties this browser's cache of the site, so private images (cached for a day, app/api/image) are not left
// for the next person on a shared computer. Browsers apply it on https and localhost only.
export async function POST(request: Request) {
  // Only the app's own form: a post from another site must not sign anyone out.
  const site = request.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin') return new Response('Forbidden', { status: 403 });
  const jar = await cookies();
  // Ends this user's sessions on every device, so a copy of the cookie stops working too. Decided from the
  // cookie alone, so it also holds for a disabled account; a failure still signs this browser out.
  const session = await readSession(jar.get(SESSION_COOKIE)?.value);
  // Only a cookie still in force moves the time: an old one that was already ended cannot sign the owner out again.
  const user = session ? await getUser(session.userId).catch(() => null) : null;
  if (session && user && outlivesSignOut(session.issued, user.sessions_after))
    await endSessions(session.userId).catch((e) => console.error('logout: sessions not ended:', (e as Error)?.message));
  jar.delete(SESSION_COOKIE);
  return new Response(null, { status: 303, headers: { Location: '/login', 'Clear-Site-Data': '"cache"' } });
}
