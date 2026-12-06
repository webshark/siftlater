import { hideSetup } from '@/app/actions.ts';
import { Icon } from '@/app/_components/Icon.tsx';
import type { SetupStep } from '@/app/_components/format.ts';
import type { Strings } from '@/lib/i18n/index.ts';

/** The inbox's "finish setting up" list, until every step is done or the user hides it. */
export function Setup({ steps, t }: { steps: SetupStep[]; t: Strings['setup'] }) {
  if (steps.every((s) => s.done)) return null;
  return (
    <aside className="panel panel--sm setup" aria-labelledby="setup-title">
      <div className="setup__head">
        <h2 className="eyebrow" id="setup-title">{t.title}</h2>
        <form action={hideSetup}>
          <button type="submit" className="linklike">{t.hide}</button>
        </form>
      </div>
      <ol className="setup__steps">
        {steps.map((s) => (
          <li key={s.title} className={s.done ? 'setup__step is-done' : 'setup__step'}>
            <span className="setup__mark" aria-hidden="true">{s.done && <Icon name="check" size={14} />}</span>
            <div>
              <strong>{s.title}</strong>
              {s.done ? <span className="sr-only">{t.done}</span> : <p className="muted">{s.text}</p>}
            </div>
            {!s.done && <a className="btn btn--soft" href={s.href}>{s.action}</a>}
          </li>
        ))}
      </ol>
    </aside>
  );
}
