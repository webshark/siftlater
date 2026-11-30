'use client';

import { useState } from 'react';

// The public link with one button: the phone's share sheet where there is one, copy otherwise.
export function ShareLink({ url, title }: { url: string; title: string }) {
  const [copied, setCopied] = useState(false);
  const share = async () => {
    if (navigator.share) return navigator.share({ url, title }).catch(() => {});
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="later">
      <label className="sr-only" htmlFor="share-url">Public link</label>
      <input id="share-url" className="field" readOnly value={url} dir="ltr" onFocus={(e) => e.currentTarget.select()} />
      <button type="button" className="btn btn--dark" onClick={share}>{copied ? 'Copied' : 'Share link'}</button>
    </div>
  );
}
