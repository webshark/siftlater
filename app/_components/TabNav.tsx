import type { Tab } from '@/lib/items.ts';
import type { Strings } from '@/lib/i18n/index.ts';

export const tabParam = (tab: Tab) => tab === 'keep' ? 'favorites' : tab;

// Plain links, so the whole inbox state lives in the URL.
export function TabNav({
  active,
  counts,
  variant,
  t,
}: {
  active: Tab | null;
  counts: Record<Tab, number>;
  variant: 'bar' | 'dock';
  t: Strings;
}) {
  const order: Tab[] = ['new', 'viewed', 'keep', 'archive', 'all'];
  return (
    <nav className={`tabs tabs--${variant}`} aria-label={t.tabs.label}>
      {order.map((tab) => (
        <a key={tab} className="tab" href={`/?tab=${tabParam(tab)}`} aria-current={active === tab ? 'page' : undefined}>
          <span>{variant === 'dock' ? t.tabs.short[tab] : t.tabs.long[tab]}</span>
          <span className="tab__n">{counts[tab]}</span>
        </a>
      ))}
    </nav>
  );
}
