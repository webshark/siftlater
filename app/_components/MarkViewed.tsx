'use client';

import { useEffect } from 'react';
import { viewed } from '@/app/actions.ts';

// Records that the item was opened, once its page is really on screen. Done from the browser on purpose:
// the page may be prepared ahead of time when a link is hovered, and that must not count as reading it.
export function MarkViewed({ id }: { id: number }) {
  useEffect(() => {
    void viewed(id).catch(() => {});
  }, [id]);
  return null;
}
