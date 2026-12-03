import { toggleKeep } from '@/app/actions.ts';
import { Icon } from '@/app/_components/Icon.tsx';

// The new value is sent, so the action never has to read the row first.
export function KeepButton({ id, kept, iconOnly = false }: { id: number; kept: boolean; iconOnly?: boolean }) {
  return (
    <form action={toggleKeep} className="keep-form">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="kept" value={String(!kept)} />
      <button
        type="submit"
        className={['keep', kept ? 'keep--on' : '', iconOnly ? 'keep--icon' : ''].filter(Boolean).join(' ')}
        aria-label="Favorite"
        aria-pressed={kept}
        title={kept ? 'Remove from Favorites' : 'Add to Favorites'}
      >
        <Icon name="star" filled={kept} />
        {!iconOnly && <span className="keep__label">{kept ? 'Favorited' : 'Favorite'}</span>}
      </button>
    </form>
  );
}
