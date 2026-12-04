'use client';

import { useEffect, useState } from 'react';

const EVERY = 5 * 60_000;

// A small tag in the corner once a newer version is live than the one this page was loaded from, so an open
// tab does not keep running old code. Checks when the tab comes back into view and every 5 minutes while shown.
// ponytail: polling. Not worth a push for something this rare.
export function NewVersion({ version }: { version?: string }) {
  const [stale, setStale] = useState(false);
  useEffect(() => {
    if (!version || stale) return;
    const check = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const res = await fetch('/api/version', { cache: 'no-store' });
        if (!res.ok) return; // signed out, or a public page: nothing to say
        const live = (await res.json()).version;
        if (live && live !== version) setStale(true);
      } catch {
        // offline: try again later
      }
    };
    const timer = setInterval(check, EVERY);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [version, stale]);
  if (!stale) return null;
  return (
    <button type="button" className="new-version" onClick={() => location.reload()}>
      New version · Refresh
    </button>
  );
}
