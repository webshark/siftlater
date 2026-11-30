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
        aria-label={iconOnly ? (kept ? 'Kept. Tap to stop keeping' : 'Keep') : undefined}
        aria-pressed={iconOnly ? kept : undefined}
        title={iconOnly ? (kept ? 'Kept' : 'Keep') : undefined}
      >
        <Icon name="star" filled={kept} />
        {!iconOnly && <span className="keep__label">{kept ? 'Kept' : 'Keep'}</span>}
      </button>
    </form>
  );
}
