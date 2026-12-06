import { toggleKeep } from '@/app/actions.ts';
import { Icon } from '@/app/_components/Icon.tsx';
import type { Strings } from '@/lib/i18n/index.ts';

// The new value is sent, so the action never has to read the row first.
export function KeepButton({ id, kept, iconOnly = false, t }: { id: number; kept: boolean; iconOnly?: boolean; t: Strings['controls'] }) {
  return (
    <form action={toggleKeep} className="keep-form">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="kept" value={String(!kept)} />
      <button
        type="submit"
        className={['keep', kept ? 'keep--on' : '', iconOnly ? 'keep--icon' : ''].filter(Boolean).join(' ')}
        aria-label={t.favorite}
        aria-pressed={kept}
        title={kept ? t.removeFavorite : t.addFavorite}
      >
        <Icon name="star" filled={kept} />
        {!iconOnly && <span className="keep__label">{kept ? t.favorited : t.favorite}</span>}
      </button>
    </form>
  );
}
