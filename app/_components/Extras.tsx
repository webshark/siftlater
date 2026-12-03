// Sections for extenders that need more than a line in the Details panel (lib/extras.ts).
// Everything here came from outside: it is rendered as text, and links are built by mapsLink, never taken as given.
import { mapsLink, type ChecklistExtra, type PlaceExtra, type RecipeExtra } from '@/lib/extras.ts';
import { labels } from '@/lib/labels.ts';
import { CookMode } from '@/app/_components/CookMode.tsx';

type L = ReturnType<typeof labels>;

/** Items to tick off as you go, shared by recipes and checklists. Nothing is saved: a reload starts again. */
function TickList({ items }: { items: string[] }) {
  return (
    <ul className="ticks">
      {items.map((x, i) => (
        <li key={i}>
          <label dir="auto"><input type="checkbox" /> <span>{x}</span></label>
        </li>
      ))}
    </ul>
  );
}

export function ChecklistSection({ checklist, t }: { checklist: ChecklistExtra; t: L }) {
  return (
    <section className="panel">
      <h2 className="eyebrow">{t.checklist}</h2>
      <TickList items={checklist.items} />
    </section>
  );
}

export function RecipeSection({ recipe, t }: { recipe: RecipeExtra; t: L }) {
  const steps = Array.isArray(recipe.steps) ? recipe.steps : [];
  return (
    <section className="panel recipe">
      <div className="recipe__head">
        <h2 className="eyebrow">{t.ingredients}</h2>
        <CookMode />
      </div>
      {(recipe.servings || recipe.time) && (
        <dl className="recipe__facts">
          {recipe.servings && (<div><dt>{t.serves}</dt><dd dir="auto">{recipe.servings}</dd></div>)}
          {recipe.time && (<div><dt>{t.time}</dt><dd dir="auto">{recipe.time}</dd></div>)}
        </dl>
      )}
      <TickList items={recipe.ingredients} />
      {recipe.from === 'model' && <p className="muted recipe__note">Read from the video or post. Check the quantities against it.</p>}
      {steps.length > 0 && (
        <>
          <h2 className="eyebrow">{t.method}</h2>
          <ol className="recipe__steps">
            {steps.map((x, i) => (
              <li key={i} dir="auto">{x}</li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}

export function PlacesSection({ places, t }: { places: PlaceExtra[]; t: L }) {
  return (
    <section className="panel places">
      <h2 className="eyebrow">{t.places}</h2>
      <ul className="places__list">
        {places.map((p, i) => (
          <li key={i} className="place">
            <div>
              <p className="place__name" dir="auto">{p.name}</p>
              {p.area && <p className="muted" dir="auto">{p.area}</p>}
            </div>
            <a className="btn btn--soft" href={mapsLink(p)} target="_blank" rel="noopener noreferrer">Map</a>
          </li>
        ))}
      </ul>
    </section>
  );
}
