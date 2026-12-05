'use client';

import { useEffect, useState } from 'react';
import { countdown } from '@/lib/when.ts';

const zoned = (v: string) => /(?:Z|[+-]\d\d:\d\d)$/.test(v);

/** "In 12 days", worked out in the reader's browser against their own calendar. Shows nothing until then. */
export function Countdown({ at, end, past }: { at: string; end?: string | null; past: string }) {
  const [left, setLeft] = useState<{ text: string; days: number } | null>(null);
  useEffect(() => {
    const local = new Intl.DateTimeFormat('en-CA');
    const dayOf = (v: string) => (zoned(v) ? local.format(new Date(v)) : v.slice(0, 10));
    const day = dayOf(at);
    if (/^\d{4}-\d\d-\d\d$/.test(day)) setLeft(countdown(day, local.format(new Date()), past, end ? dayOf(end) : null));
  }, [at, end, past]);
  if (!left) return null;
  const tone = left.days < 0 ? 'past' : left.days <= 3 ? 'soon' : 'later';
  return <span className={`countdown countdown--${tone}`}>{left.text}</span>;
}
