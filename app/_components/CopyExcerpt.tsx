'use client';

import { useEffect, useRef, useState } from 'react';
import { useText } from '@/app/_components/Lang.tsx';

export function CopyExcerpt({ text, label }: { text: string; label: string }) {
  const [status, setStatus] = useState('');
  const t = useText().controls;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  async function copy() {
    clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(text);
      setStatus(t.copied);
    } catch {
      setStatus(t.copyFailed);
    }
    timer.current = setTimeout(() => setStatus(''), 3000);
  }
  return (
    <div className="excerpt-copy">
      <button type="button" className="btn btn--soft" onClick={copy}>{label}</button>
      <span className="muted" role="status">{status}</span>
    </div>
  );
}
