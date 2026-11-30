'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

const FAST = 5_000; // while something is being worked on, or the page was just opened or returned to
const SLOW = 60_000; // otherwise
const FAST_WINDOW = 120_000;

// Re-renders the page from the server while it is on screen, so links sent to the bot show up without a
// manual reload. It checks every 5 seconds for two minutes after the page is opened or returned to, and
// whenever an item is still being worked on; after that once a minute, so an idle tab does not keep the
// database awake. Paused while the tab is hidden.
// ponytail: plain polling. Switch to a push (server-sent events) if it ever needs to be instant.
export function AutoRefresh({ busy = false }: { busy?: boolean }) {
  const router = useRouter();
  useEffect(() => {
    let fastUntil = Date.now() + FAST_WINDOW;
    let last = Date.now();
    const tick = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (!busy && now > fastUntil && now - last < SLOW) return;
      last = now;
      router.refresh();
    };
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      // Coming back to the tab usually means something was just sent: check now and stay quick for a while.
      fastUntil = Date.now() + FAST_WINDOW;
      last = 0;
      tick();
    };
    const timer = setInterval(tick, FAST);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [router, busy]);
  return null;
}
