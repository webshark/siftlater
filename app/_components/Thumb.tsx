import type { ReactNode } from 'react';
import type { Item } from '@/lib/items.ts';
import { KIND_ICON, topicColor } from '@/lib/topics.ts';

// The colored tile with the kind icon is always rendered; a real image sits on top of it,
// so a missing or broken image still looks intentional.
export function Thumb({
  item,
  contain = false,
  working = false,
  iconSize = 68,
  imageSrc,
  children,
}: {
  item: Pick<Item, 'id' | 'kind' | 'topic' | 'topic_color' | 'thumbnail' | 'has_image' | 'has_cover'>;
  /** Where a stored screenshot is served from, when not the signed-in route (the public share page). */
  imageSrc?: string;
  contain?: boolean;
  working?: boolean;
  iconSize?: number;
  children?: ReactNode;
}) {
  const c = topicColor(item.topic, item.topic_color);
  const src = item.has_image || item.has_cover ? (imageSrc ?? `/api/image/${item.id}`) : item.thumbnail;
  const cls = ['thumb', contain ? 'thumb--contain' : '', working ? 'thumb--working' : ''].filter(Boolean).join(' ');
  return (
    <span className={cls} style={{ background: c.tile, color: c.ink }}>
      <span className="thumb__blob thumb__blob--a" aria-hidden="true" />
      <span className="thumb__blob thumb__blob--b" aria-hidden="true" />
      <svg
        className="thumb__icon"
        aria-hidden="true"
        width={iconSize}
        height={iconSize}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={KIND_ICON[item.kind] ?? KIND_ICON.article} />
      </svg>
      {src && <img className="thumb__img" src={src} alt="" loading="lazy" referrerPolicy="no-referrer" />}
      {children}
    </span>
  );
}
