'use client';

import { useEffect, useState } from 'react';
import { removeFromList } from '@/app/actions.ts';
import { Icon } from '@/app/_components/Icon.tsx';

// Two taps to delete: the first turns the button red, the second deletes. It turns back after 4 seconds.
export function DeleteButton({ id, title }: { id: number; title: string }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);

  return (
    <form action={removeFromList} onSubmit={(e) => !armed && (e.preventDefault(), setArmed(true))}>
      <input type="hidden" name="id" value={id} />
      <button
        type="submit"
        className={armed ? 'del del--confirm' : 'del'}
        aria-label={armed ? `Tap again to delete ${title} for good` : `Delete ${title}`}
        title={armed ? 'Tap again to delete for good' : 'Delete'}
      >
        <Icon name={armed ? 'check' : 'trash'} />
      </button>
      <span className="sr-only" role="status">{armed ? 'Tap again to delete for good' : ''}</span>
    </form>
  );
}
