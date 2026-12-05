'use client';

import Link, { useLinkStatus } from 'next/link';
import { useState, type ReactNode } from 'react';
import { rememberFrom } from './BackLink.tsx';

// A link to an item that starts loading its page the moment you show intent (pointer over it, finger down,
// keyboard focus), so by the time the click lands the page is usually already there. The page comes from
// the item cache, so this is cheap. A page prepared this way is used for at most 30 seconds (staleTimes in
// next.config.ts), so a change made elsewhere in the meantime is not hidden for long. Nothing is loaded for
// links you never go near.
export function ItemLink({ href, className, children, ...rest }: { href: string; className?: string; children: ReactNode; 'aria-label'?: string }) {
  const [intent, setIntent] = useState(false);
  const warm = () => setIntent(true);
  return (
    <Link href={href} className={className} prefetch={intent ? true : false} onMouseEnter={warm} onTouchStart={warm} onFocus={warm} onClick={() => rememberFrom(href)} {...rest}>
      {children}
      <Opening />
    </Link>
  );
}

// Shown on the link only if opening takes noticeably long (a slow connection, a server waking up), so a tap
// never looks ignored. A loading page was tried instead and made fast opens slower: once a placeholder is
// shown, React keeps it on screen for at least 300 ms.
function Opening() {
  const { pending } = useLinkStatus();
  return pending ? <span className="opening" aria-hidden="true" /> : null;
}
