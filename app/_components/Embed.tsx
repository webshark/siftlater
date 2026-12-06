'use client';

import { useState, type ReactNode } from 'react';
import type { Embed as EmbedInfo } from '@/lib/embed.ts';
import { useText } from '@/app/_components/Lang.tsx';

// The item's picture with a play button; one tap swaps it for the site's own player, right on the page.
// The player is loaded only on that tap: nothing is fetched from YouTube, TikTok and the like (and they
// learn nothing about you) until you ask, and the page itself stays fast.
export function Embed({ embed, title, children }: { embed: EmbedInfo; title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const t = useText().controls;
  const action = t.play[embed.action] ?? embed.action;
  if (open)
    return (
      <div className={`embed embed--${embed.shape}`}>
        <iframe
          src={embed.src}
          title={`${embed.provider}: ${title}`}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen; clipboard-write"
          allowFullScreen
          // The player may run its scripts and open links in a new tab, but may not navigate this page away.
          sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox allow-forms"
          // Players such as YouTube's refuse to start when told nothing about where they are shown.
          referrerPolicy="strict-origin-when-cross-origin"
        />
      </div>
    );
  return (
    <div className="embed-poster">
      {children}
      <button type="button" className="embed-poster__play" onClick={() => setOpen(true)} aria-label={t.playFrom(action, embed.provider, title)}>
        <span className="embed-poster__icon" aria-hidden="true">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor"><path d={embed.shape === 'post' ? 'M4 5h16v2H4zm0 6h16v2H4zm0 6h10v2H4z' : 'M7 4l13 8-13 8z'} /></svg>
        </span>
        <span className="embed-poster__label">{action}</span>
      </button>
    </div>
  );
}
