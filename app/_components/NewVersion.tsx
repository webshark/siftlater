'use client';

import { useEffect, useState } from 'react';
import { useText } from '@/app/_components/Lang.tsx';

const EVERY = 60_000;

// A small tag in the corner once a newer version is live than the one this page was loaded from, so an open
// tab does not keep running old code. Checks when the tab or its window comes back into view and every minute
// while shown: a host may keep an open tab on its old version for hours, and then this tag is the only sign.
// ponytail: polling. Not worth a push for something this rare.
export function NewVersion({ version }: { version?: string }) {
  const [stale, setStale] = useState(false);
  const t = useText().controls;
  useEffect(() => {
    if (!version || stale) return;
    let last = 0;
    const check = async () => {
      // Switching tabs fires both events below; one request is enough.
      if (document.visibilityState !== 'visible' || Date.now() - last < 10_000) return;
      last = Date.now();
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
    // Coming back from another app does not hide the tab first when its window stayed on screen.
    window.addEventListener('focus', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
    };
  }, [version, stale]);
  if (!stale) return null;
  return (
    <button type="button" className="new-version" onClick={() => location.reload()}>
      {t.newVersion}
    </button>
  );
}
