'use client';

import { useState } from 'react';
import { Icon } from '@/app/_components/Icon.tsx';
import { useText } from '@/app/_components/Lang.tsx';

// The phone's share sheet where there is one, copy otherwise. `copied` says "Copied" for two seconds.
function useShare(url: string, title: string) {
  const [copied, setCopied] = useState(false);
  const share = async () => {
    if (navigator.share) return navigator.share({ url, title }).catch(() => {});
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return { copied, share };
}

// The public link with one button.
export function ShareLink({ url, title }: { url: string; title: string }) {
  const { copied, share } = useShare(url, title);
  const t = useText().controls;
  return (
    <div className="later">
      <label className="sr-only" htmlFor="share-url">{t.publicLink}</label>
      <input id="share-url" className="field" readOnly value={url} dir="ltr" onFocus={(e) => e.currentTarget.select()} />
      <button type="button" className="btn btn--dark" onClick={share}>{copied ? t.copied : t.shareLink}</button>
    </div>
  );
}

/** The item bar's Share button (an icon on phones). Without a public link yet, it goes to the Share panel. */
export function ShareButton({ url, title }: { url: string | null; title: string }) {
  const { copied, share } = useShare(url ?? '', title);
  const t = useText().controls;
  const label = <><Icon name="share" /><span>{copied ? t.copied : t.share}</span></>;
  return url ? (
    <button type="button" className="btn btn--soft icon-phone" title={t.shareTitle} onClick={share}>{label}</button>
  ) : (
    <a className="btn btn--soft icon-phone" href="#share" title={t.makeLink}>{label}</a>
  );
}
