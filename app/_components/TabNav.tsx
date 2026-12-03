import type { Tab } from '@/lib/items.ts';

const LABELS: Record<Tab, string> = { new: 'New', viewed: 'Viewed', keep: 'Favorites', archive: 'Archive', all: 'Everything' };
const SHORT: Record<Tab, string> = { new: 'New', viewed: 'Viewed', keep: 'Favorites', archive: 'Archive', all: 'All' };

export const tabParam = (tab: Tab) => tab === 'keep' ? 'favorites' : tab;

// Plain links, so the whole inbox state lives in the URL.
export function TabNav({
  active,
  counts,
  variant,
}: {
  active: Tab | null;
  counts: Record<Tab, number>;
  variant: 'bar' | 'dock';
}) {
  const order: Tab[] = ['new', 'viewed', 'keep', 'archive', 'all'];
  return (
    <nav className={`tabs tabs--${variant}`} aria-label="Sections">
      {order.map((t) => (
        <a key={t} className="tab" href={`/?tab=${tabParam(t)}`} aria-current={active === t ? 'page' : undefined}>
          <span>{variant === 'dock' ? SHORT[t] : LABELS[t]}</span>
          <span className="tab__n">{counts[t]}</span>
        </a>
      ))}
    </nav>
  );
}
