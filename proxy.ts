import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE, isPublicPath, isValidSession } from './lib/auth.ts';
import { contentPolicy } from './lib/embed.ts';

// Two jobs, for every request except the few in the matcher below.
// 1. The gate: everything needs the session cookie except the sign-in page and share links under /s/ (each
//    needs its random token); see isPublicPath. The weekly digest is a private scheduled function with no
//    public route, so it is deliberately NOT exempt.
// 2. The Content-Security-Policy, with a nonce made for this request. Next.js reads the nonce from the request
//    header and puts it on its own scripts; nothing else on the page can run one.
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (!isPublicPath(pathname) && !(await isValidSession(request.cookies.get(SESSION_COOKIE)?.value))) {
    if (pathname.startsWith('/api/')) return new NextResponse('Unauthorized', { status: 401 });
    const login = new URL('/login', request.url);
    if (pathname !== '/') login.searchParams.set('next', pathname + search);
    return NextResponse.redirect(login);
  }
  const policy = contentPolicy(btoa(crypto.randomUUID()), {
    dev: process.env.NODE_ENV === 'development',
    preview: process.env.VERCEL_ENV === 'preview',
  });
  const headers = new Headers(request.headers);
  headers.set('Content-Security-Policy', policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Content-Security-Policy', policy);
  return response;
}

export const config = {
  // Left out entirely (no gate, no policy): the Telegram and WhatsApp webhooks (each checks its provider secret),
  // static files, and what a phone needs before sign-in to install the app: the manifest and the icons
  // (no private data), and robots.txt. Add nothing that carries private data to this list.
  matcher: ['/((?!api/telegram$|api/whatsapp$|_next/static/|favicon\\.ico$|icon\\.svg$|apple-icon\\.png$|manifest\\.webmanifest$|robots\\.txt$|icons/[a-z0-9-]+\\.png$).*)'],
};
