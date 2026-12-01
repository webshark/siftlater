import type { Item } from '@/lib/items.ts';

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

export function displayTitle(item: Item): string {
  if (item.title) return item.title;
  if (item.status === 'pending') return hostOf(item.url) ?? 'Reading this...';
  return hostOf(item.url) ?? 'Untitled';
}

/** "Today" -> "today", "12 Mar 2026" stays as is. */
export function lower(phrase: string): string {
  return /^\d/.test(phrase) ? phrase : phrase.toLowerCase();
}

/**
 * A bookmark that opens the current page in SiftLater's Save page, in a new tab. Built as HTML because React
 * refuses javascript: links (rightly: on this site the security policy also stops it from running if clicked).
 */
export function bookmarklet(origin: string): string {
  const code = `javascript:void(window.open(${JSON.stringify(`${origin}/save?url=`)}+encodeURIComponent(location.href)))`;
  const attr = code.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return `<a class="btn btn--soft" href="${attr}">Save to SiftLater</a>`;
}
