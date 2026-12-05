'use client';

import { useEffect, useRef, useState } from 'react';

/** A catalog picture (a cover, a poster, an app icon). One that fails to load is removed, not shown broken. */
export function Art({ src, shape }: { src: string; shape: 'poster' | 'square' | 'icon' | 'wide' }) {
  const [failed, setFailed] = useState(false);
  const img = useRef<HTMLImageElement>(null);
  // An image that failed before the page became interactive fired its error with no one listening.
  useEffect(() => {
    if (img.current?.complete && img.current.naturalWidth === 0) setFailed(true);
  }, []);
  if (failed) return null;
  return (
    <img ref={img} className={`art art--${shape}`} src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
  );
}
