'use client';
import { useEffect, useRef, useState } from 'react';

/** Keeps the screen on while cooking. Shown only where the browser can do it. */
export function CookMode() {
  const [can, setCan] = useState(false);
  const [on, setOn] = useState(false);
  const lock = useRef<WakeLockSentinel | null>(null);

  useEffect(() => {
    setCan('wakeLock' in navigator);
    // The browser drops the lock when the tab is hidden; take it again on return.
    const again = () => {
      if (document.visibilityState === 'visible' && lock.current?.released) navigator.wakeLock.request('screen').then((l) => (lock.current = l)).catch(() => setOn(false));
    };
    document.addEventListener('visibilitychange', again);
    return () => {
      document.removeEventListener('visibilitychange', again);
      lock.current?.release().catch(() => {});
    };
  }, []);

  if (!can) return null;
  const toggle = async () => {
    if (on) {
      await lock.current?.release().catch(() => {});
      lock.current = null;
      return setOn(false);
    }
    try {
      lock.current = await navigator.wakeLock.request('screen');
      setOn(true);
    } catch {
      setOn(false); // refused, for example on low battery
    }
  };
  return (
    <button type="button" className="btn btn--soft" aria-pressed={on} onClick={toggle}>
      {on ? 'Screen stays on' : 'Keep screen on'}
    </button>
  );
}
