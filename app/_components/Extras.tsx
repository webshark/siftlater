// Sections for enrichments that need more than a line in the Details panel (lib/extras.ts).
// Everything here came from outside: it is rendered as text, and links are built by mapsLink, never taken as given.
import { mapsLink, type ChecklistExtra, type PlaceExtra, type RecipeExtra } from '@/lib/extras.ts';
import { labels } from '@/lib/labels.ts';
import { CookMode } from '@/app/_components/CookMode.tsx';
import { Icon, type IconName } from '@/app/_components/Icon.tsx';

type L = ReturnType<typeof labels>;

const placeIcons: Record<NonNullable<PlaceExtra['kind']>, IconName> = {
  restaurant: 'utensils', cafe: 'coffee', bar: 'wine', hotel: 'bed', shop: 'bag', sight: 'landmark',
};

function IconBadge({ name }: { name: IconName }) {
  return <span className="extra-badge"><Icon name={name} /></span>;
}

function SectionHeading({ icon, children }: { icon: IconName; children: string }) {
  return <h2 className="eyebrow extra-heading"><IconBadge name={icon} />{children}</h2>;
}

/** Items to tick off as you go, shared by recipes and checklists. Nothing is saved: a reload starts again. */
export function TickList({ items }: { items: string[] }) {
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
      <SectionHeading icon="checklist">{t.checklist}</SectionHeading>
      <TickList items={checklist.items} />
    </section>
  );
}

export function RecipeSection({ recipe, t }: { recipe: RecipeExtra; t: L }) {
  const steps = Array.isArray(recipe.steps) ? recipe.steps : [];
  return (
    <section className="panel recipe">
      <div className="recipe__head">
        <SectionHeading icon="basket">{t.ingredients}</SectionHeading>
        <CookMode />
      </div>
      {(recipe.servings || recipe.time) && (
        <dl className="recipe__facts">
          {recipe.servings && (<div><dt className="fact-label"><Icon name="users" size={14} />{t.serves}</dt><dd dir="auto">{recipe.servings}</dd></div>)}
          {recipe.time && (<div><dt className="fact-label"><Icon name="clock" size={14} />{t.time}</dt><dd dir="auto">{recipe.time}</dd></div>)}
        </dl>
      )}
      <TickList items={recipe.ingredients} />
      {recipe.from === 'model' && <p className="muted recipe__note">Read from the video or post. Check the quantities against it.</p>}
      {steps.length > 0 && (
        <>
          <SectionHeading icon="steps">{t.method}</SectionHeading>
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
      <SectionHeading icon="pin">{t.places}</SectionHeading>
      <ul className="places__list">
        {places.map((p, i) => (
          <li key={i} className="place">
            <IconBadge name={p.kind ? placeIcons[p.kind] : 'pin'} />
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
