'use client';

import type { ReactNode } from 'react';

const key = (path: string) => `sift:from:${path}`;

// ItemLink calls this as an item is opened, so the item's Back button knows which list (tab, search, shelf)
// it was opened from. Kept per browser tab, and only the address is stored.
export function rememberFrom(itemPath: string) {
  try {
    sessionStorage.setItem(key(itemPath), location.pathname + location.search);
  } catch {
    // Storage can be turned off; Back then goes to the inbox as before.
  }
}

// Back to the list this item was opened from, at the same tab and scroll position, by stepping back in
// history. An item opened directly (a link from the bot, a bookmark) has no list behind it: Back is then a
// plain link to the inbox.
export function BackLink({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <a
      className={className}
      href="/"
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        let from: string | null = null;
        try {
          from = sessionStorage.getItem(key(location.pathname));
        } catch {}
        if (!from) return;
        e.preventDefault();
        // Where the browser can tell us, make sure the page behind this one really is that list (the item
        // may have been reopened from an address typed in this tab). If it is not, go to the list directly.
        const nav = (window as { navigation?: { entries(): { url: string | null }[]; currentEntry: { index: number } | null } }).navigation;
        const before = nav?.currentEntry ? nav.entries()[nav.currentEntry.index - 1] : undefined;
        if (nav && before?.url !== new URL(from, location.href).href) location.assign(from);
        else history.back();
      }}
    >
      {children}
    </a>
  );
}
