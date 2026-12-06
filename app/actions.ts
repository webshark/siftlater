'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { after } from 'next/server';
import { OWNER_ID, SESSION_COOKIE, SESSION_DAYS, isCorrectPassword, newSessionToken, outlivesSignOut, readSession, safeNext } from '@/lib/auth.ts';
import { requireUser, uiText } from '@/lib/session.ts';
import { endSessions, getUser, parsePrefs, setPrefs } from '@/lib/users.ts';
import { forgetAttempts, LOCK_MINUTES, recordAttempt, tooManyAttempts } from '@/lib/attempts.ts';
import * as items from '@/lib/items.ts';
import { disconnectWhatsApp as unlinkWhatsApp, requestWaConnection } from '@/lib/wa-storage.ts';
import { notificationChat } from '@/lib/chat.ts';
import { processItem } from '@/lib/process.ts';
import { forUser } from '@/lib/usage.ts';
import { canonicalUrl, classify } from '@/lib/extract.ts';
import { MAX_LINKS } from '@/lib/bot.ts';
import { setSetting } from '@/lib/db.ts';
import { GOALS_MAX } from '@/lib/ai.ts';
import { dateFromInput, timeZone } from '@/lib/when.ts';
import { DAYS, sharing } from '@/lib/config.ts';

// Server actions are reachable by direct POST, so each one checks the session itself, and acts only on the
// signed-in user's own items (every function in lib/items.ts takes the user first).

const idOf = (form: FormData) => {
  const id = Number(form.get('id'));
  if (!Number.isInteger(id) || id <= 0) throw new Error('Bad item id');
  return id;
};

export async function connectWhatsApp(_prev: string, form: FormData) {
  const user = await requireUser();
  try {
    return await requestWaConnection(user, form.get('phone'));
  } catch {
    return 'failed';
  }
}

/** Unlinks the signed-in user's own WhatsApp chat. What was saved stays. */
export async function disconnectWhatsApp() {
  const user = await requireUser();
  await unlinkWhatsApp(user.id);
  revalidatePath('/settings');
}

export async function login(_prev: { error?: string } | undefined, form: FormData) {
  // A fixed pause makes guessing slow; the password itself is long and random.
  // The last address is the one the nearest proxy added (Vercel replaces the whole header with it); earlier ones
  // are whatever the visitor sent. With no proxy in front the visitor writes the whole header and can change it
  // on every try, so self-hosting needs a proxy that sets it (README); a missing header puts everyone in one count.
  const ip = (await headers()).get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'unknown';
  // Record first, pause, then count: guesses fired at the same moment are all counted before any is judged.
  await recordAttempt(ip);
  await new Promise((r) => setTimeout(r, 600));
  if (await tooManyAttempts(ip)) return { error: (await uiText()).login.tooMany(LOCK_MINUTES) };
  if (!isCorrectPassword(String(form.get('password') ?? ''))) return { error: (await uiText()).login.wrong };
  await forgetAttempts(ip);
  // The password is the self-hosted owner's; it signs in user 1.
  const token = await newSessionToken(OWNER_ID);
  (await cookies()).set(SESSION_COOKIE, token!, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * SESSION_DAYS,
  });
  redirect(safeNext(form.get('next')));
}

export async function logout() {
  const jar = await cookies();
  // Ends this user's sessions on every device, so a copy of the cookie stops working too. Decided from the
  // cookie alone, so it also holds for a disabled account; a failure still signs this browser out.
  const session = await readSession(jar.get(SESSION_COOKIE)?.value);
  // Only a cookie still in force moves the time: an old one that was already ended cannot sign the owner out again.
  const user = session ? await getUser(session.userId).catch(() => null) : null;
  if (session && user && outlivesSignOut(session.issued, user.sessions_after))
    await endSessions(session.userId).catch((e) => console.error('logout: sessions not ended:', (e as Error)?.message));
  jar.delete(SESSION_COOKIE);
  redirect('/login');
}

/** Called from the browser once an item's page is actually on screen. */
export async function viewed(id: number) {
  const { id: uid } = await requireUser();
  if (!Number.isInteger(id) || id <= 0) return;
  await items.markViewed(uid, id);
}

export async function toggleKeep(form: FormData) {
  const { id: uid } = await requireUser();
  await items.setKept(uid, idOf(form), form.get('kept') === 'true');
  revalidatePath('/', 'layout');
}

export async function markAsNew(form: FormData) {
  const { id: uid } = await requireUser();
  await items.markNew(uid, idOf(form));
  revalidatePath('/', 'layout');
  redirect('/');
}

export async function saveNote(form: FormData) {
  const { id: uid } = await requireUser();
  await items.setNote(uid, idOf(form), String(form.get('note') ?? '').slice(0, 2000));
  revalidatePath('/', 'layout');
}

export async function retry(form: FormData) {
  const user = await requireUser();
  const uid = user.id;
  const id = idOf(form);
  // Flip to "working" before the page re-renders, so the click visibly does something. Not this user's item: nothing.
  if (!(await items.markPending(uid, id))) return;
  // Retry is a deliberate tap, so it may pay to watch a video that has no subtitles.
  after(() => forUser(user, () => processItem(id, { notify: false, audio: true })));
  revalidatePath('/', 'layout');
}

export async function remove(form: FormData) {
  const { id: uid } = await requireUser();
  await items.deleteItem(uid, idOf(form));
  revalidatePath('/', 'layout');
  redirect('/');
}

export async function snoozeItem(form: FormData) {
  const { id: uid, timezone } = await requireUser();
  const until = dateFromInput(String(form.get('until') ?? ''), new Date(), timeZone(timezone));
  if (!until) return; // the date field only offers valid days; anything else is ignored
  await items.snooze(uid, idOf(form), until);
  revalidatePath('/', 'layout');
  redirect('/');
}

/** Delete from the gallery: stays on the same list (tab, topic, search) instead of going home. */
export async function removeFromList(form: FormData) {
  const { id: uid } = await requireUser();
  await items.deleteItem(uid, idOf(form));
  revalidatePath('/', 'layout');
}

export async function changeTopic(form: FormData) {
  const { id: uid } = await requireUser();
  await items.setTopic(uid, idOf(form), String(form.get('topic') ?? ''));
  revalidatePath('/', 'layout');
}

export async function shareItem(form: FormData) {
  const { id: uid } = await requireUser();
  const on = form.get('shared') === 'true';
  if (on && !sharing()) return; // the panel is hidden when sharing is off; a hand-made POST changes nothing
  await items.setShared(uid, idOf(form), on, form.get('includeScreenshot') === 'true');
  revalidatePath('/', 'layout');
}

export async function archiveItem(form: FormData) {
  const { id: uid } = await requireUser();
  const archived = form.get('archived') === 'true';
  await items.setArchived(uid, idOf(form), archived);
  revalidatePath('/', 'layout');
  if (archived) redirect('/');
}

/** The signed-in user's own schedule, from Settings. An empty field goes back to the deployment's default. */
/** Saves the links from the Save page (the phone's Share menu and the bookmarklet), the way the bot does. */
export async function saveLinks(form: FormData) {
  const user = await requireUser();
  const ids: number[] = [];
  for (const raw of [...new Set(form.getAll('url').map(String))].slice(0, MAX_LINKS)) {
    try {
      const url = await canonicalUrl(raw); // refuses anything that is not a public web address
      const dup = await items.findByUrl(user.id, url);
      if (dup?.status === 'ready') continue;
      // Sending a link again retries one that failed or got stuck, as on Telegram.
      ids.push(dup?.id ?? (await items.createItem(user.id, { url, ...classify(new URL(url)), chatId: user.chat_id ?? undefined })));
    } catch (e) {
      console.error('saveLinks: link skipped:', (e as Error)?.message);
    }
  }
  // Ticks off the inbox's setup step for saving from the browser or phone; never fails the save.
  await setSetting(user.id, 'saved_from_web', '1').catch(() => {});
  // A save from the site sends its card to the selected linked chat.
  after(() => forUser(user, () => Promise.all(ids.map((id) => processItem(id, { notify: true, chat: notificationChat(user) })))));
  revalidatePath('/', 'layout');
  redirect(`/save?saved=${ids.length}`);
}

/** The user's goals in their own words (Settings page). Every item saved after this says how it connects. */
export async function saveGoals(form: FormData) {
  const user = await requireUser();
  await setSetting(user.id, 'goals', String(form.get('goals') ?? '').replace(/\u0000/g, '').trim().slice(0, GOALS_MAX));
  revalidatePath('/settings');
  revalidatePath('/'); // the inbox's setup list ticks the step off
}

/** Hides the inbox's "finish setting up" list for good. */
export async function hideSetup() {
  const user = await requireUser();
  await setSetting(user.id, 'setup_hidden', '1');
  revalidatePath('/');
}

export async function saveSchedule(form: FormData) {
  const user = await requireUser();
  const prefs = parsePrefs(form, DAYS);
  await setPrefs(user.id, prefs);
  // A new language changes every page, not just this one.
  revalidatePath(prefs.language === user.language ? '/settings' : '/', prefs.language === user.language ? undefined : 'layout');
}
