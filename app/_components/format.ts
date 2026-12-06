import type { Item } from '@/lib/items.ts';
import { en, type Strings } from '../../lib/i18n/en.ts';

export function isHttp(url: string | null): url is string {
  return Boolean(url && /^https?:\/\//i.test(url));
}

export function hostOf(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return null;
  }
}

export function displayTitle(item: Item, t: Strings = en): string {
  if (item.title) return item.title;
  if (item.status === 'pending') return hostOf(item.url) ?? t.common.reading;
  return hostOf(item.url) ?? t.common.untitled;
}

/** "Today" -> "today", "12 Mar 2026" stays as is. */
export function lower(phrase: string): string {
  return /^\d/.test(phrase) ? phrase : phrase.toLowerCase();
}

/**
 * A bookmark that opens the current page in SiftLater's Save page, in a new tab. Built as HTML because React
 * refuses javascript: links (rightly: on this site the security policy also stops it from running if clicked).
 */
export function bookmarklet(origin: string, label = en.settings.bookmarklet): string {
  const code = `javascript:void(window.open(${JSON.stringify(`${origin}/save?url=`)}+encodeURIComponent(location.href)))`;
  const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return `<a class="btn btn--soft" href="${escape(code)}">${escape(label)}</a>`;
}

export type Platform = 'android' | 'ios' | 'desktop' | null;

/** The kind of device from its user-agent, to pick which way of saving to suggest. Unknown: suggest none. */
export function platformOf(ua: string | null): Platform {
  if (!ua) return null;
  if (/android/i.test(ua)) return 'android';
  if (/iphone|ipad|ipod/i.test(ua)) return 'ios';
  return /windows|macintosh|linux|cros/i.test(ua) ? 'desktop' : null;
}

export type SetupStep = { title: string; text: string; href: string; action: string; done: boolean };

/**
 * What a new user still has to do, as shown on the inbox. Connecting Telegram is not here: its own prompt stays
 * until it is done. The saving step is the one for this device (iPhone has none; the bot is the way in there).
 */
export function setupSteps(s: { goals: boolean; savedFromWeb: boolean; platform: Platform }, t: Strings = en): SetupStep[] {
  const steps: SetupStep[] = [{ ...t.setup.goals, href: '/settings#goals', done: s.goals }];
  if (s.platform === 'desktop') steps.push({ ...t.setup.browser, href: '/settings#save', done: s.savedFromWeb });
  if (s.platform === 'android') steps.push({ ...t.setup.android, href: '/settings#save', done: s.savedFromWeb });
  return steps;
}
