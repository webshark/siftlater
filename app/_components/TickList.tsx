'use client';

import { useEffect, useState } from 'react';
import { useText } from '@/app/_components/Lang.tsx';

// ponytail: ticks are kept in this browser only (localStorage), so a list resumes on reload but not on another
// device. Store them with the item if readers want them everywhere.
const storeKey = (key: string) => 'sift:ticks:' + key;

function load(key: string): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(storeKey(key)) ?? '[]');
    return Array.isArray(saved) ? saved.filter((s) => typeof s === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Items to tick off as you go (ingredients, a checklist, a tutorial's steps), with a progress ring. Ticks are
 * remembered by their text and which copy of it they are ("1 egg#1" is the second "1 egg"), so a list that changes
 * on re-read keeps the ticks that still match, and a line listed twice ticks one copy at a time. `storageKey` names
 * the list: the item page and a share page keep theirs apart.
 */
export function TickList({ items, storageKey }: { items: string[]; storageKey: string }) {
  const [ticked, setTicked] = useState<string[]>([]);
  const t = useText().controls;
  useEffect(() => setTicked(load(storageKey)), [storageKey]);

  function save(next: string[]) {
    setTicked(next);
    try {
      if (next.length) localStorage.setItem(storeKey(storageKey), JSON.stringify(next));
      else localStorage.removeItem(storeKey(storageKey));
    } catch {
      // Private browsing can refuse storage; the ticks still work until the page is left.
    }
  }

  const keys = items.map((x, i) => `${x}#${items.slice(0, i).filter((y) => y === x).length}`);
  const done = keys.filter((k) => ticked.includes(k)).length;
  const share = items.length ? done / items.length : 0;
  return (
    <div className="ticklist">
      {items.length > 1 && (
        <div className="ticklist__progress">
          <svg width="28" height="28" viewBox="0 0 36 36" aria-hidden="true">
            <circle cx="18" cy="18" r="15" fill="none" strokeWidth="4" className="ring__track" />
            <circle cx="18" cy="18" r="15" fill="none" strokeWidth="4" className="ring__done"
              strokeDasharray={`${(share * 94.2).toFixed(1)} 94.2`} transform="rotate(-90 18 18)" strokeLinecap="round" />
          </svg>
          <span role="status">{done === items.length ? t.allDone : t.ticked(done, items.length)}</span>
          {done > 0 && <button type="button" className="linklike" onClick={() => save([])}>{t.clear}</button>}
        </div>
      )}
      <ul className="ticks">
        {items.map((x, i) => (
          <li key={keys[i]}>
            <label dir="auto">
              <input
                type="checkbox"
                checked={ticked.includes(keys[i])}
                onChange={(e) => save(e.target.checked ? [...ticked, keys[i]] : ticked.filter((t) => t !== keys[i]))}
              />{' '}
              <span>{x}</span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}
