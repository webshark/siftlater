'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { useText } from '@/app/_components/Lang.tsx';

/** Keeps the screen on while cooking. Shown only where the browser can do it. */
export function CookMode() {
  const [can, setCan] = useState(false);
  const [on, setOn] = useState(false);
  const [tooltipDismissed, setTooltipDismissed] = useState(false);
  const tooltipId = useId();
  const t = useText().controls;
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

  useEffect(() => {
    if (!can) return;
    // Hover can show the tooltip while keyboard focus is elsewhere.
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setTooltipDismissed(true);
    };
    document.addEventListener('keydown', dismiss);
    return () => document.removeEventListener('keydown', dismiss);
  }, [can]);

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
    <span className="cook-mode" data-tooltip-dismissed={tooltipDismissed} onPointerEnter={() => setTooltipDismissed(false)}>
      <button
        type="button"
        className="btn btn--soft"
        aria-pressed={on}
        aria-describedby={tooltipId}
        onFocus={() => setTooltipDismissed(false)}
        onClick={toggle}
      >
        {on ? t.keptOn : t.keepOn}
      </button>
      <span id={tooltipId} className="cook-mode__tooltip" role="tooltip">
        {t.keepOnTip}
      </span>
    </span>
  );
}
