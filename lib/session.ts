// Session checks for pages, routes and actions. The proxy is the first gate (it checks the cookie's
// signature only); these are the second, so a routing mistake or a proxy bypass cannot expose anything on
// its own. They also load the user, so a disabled account, or a cookie from before the user signed out, is shut out
// even when the cookie itself is valid.
import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { SESSION_COOKIE, outlivesSignOut, readSession } from './auth.ts';
import { getUser, type User } from './users.ts';
import { language } from './config.ts';
import { fromBrowser, strings, type Strings } from './i18n/index.ts';

/**
 * The signed-in user, or null. Only active users count, and only cookies from after their last sign-out.
 * Looked up once per request: the layout (for the page's language) and the page both ask.
 */
export const currentUser = cache(async (): Promise<User | null> => {
  const session = await readSession((await cookies()).get(SESSION_COOKIE)?.value);
  const user = session ? await getUser(session.userId) : null;
  return user?.status === 'active' && outlivesSignOut(session!.issued, user.sessions_after) ? user : null;
});

/**
 * The interface language for this request: the signed-in user's choice, else this SiftLater's default. A visitor
 * who is not signed in (sign-in and share pages) gets their browser's language when the site has it.
 */
export const uiLanguage = async () => {
  const user = await currentUser();
  if (user) return language(user);
  return fromBrowser((await headers()).get('accept-language')) ?? language();
};
/** The interface's words in that language (lib/i18n). */
export const uiText = async (): Promise<Strings> => strings(await uiLanguage());

/** The signed-in user; anyone else is sent to the sign-in page. */
export async function requireUser(): Promise<User> {
  const user = await currentUser();
  if (!user) redirect('/login');
  return user;
}
