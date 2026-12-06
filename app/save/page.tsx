import { requireUser, uiText } from '@/lib/session.ts';
import { sharedLinks } from '@/lib/bot.ts';
import { saveLinks } from '@/app/actions.ts';

export const generateMetadata = async () => ({ title: `${(await uiText()).save.title} · SiftLater` });
// The Save button's action reads the links after answering (processItem), within this function's time.
export const maxDuration = 300;

type Params = Record<string, string | string[] | undefined>;
const one = (p: Params, k: string) => (typeof p[k] === 'string' ? p[k] : '');

// Where the phone's Share menu (share_target in app/manifest.ts) and the bookmarklet on the Settings page send a
// link. Showing it is all this page does; saving takes a tap on the button (a server action, which checks where the
// form came from), so a link on another site cannot fill someone's list. ponytail: one tap even from the phone's
// own Share menu; save straight away there if the tap gets in the way.
export default async function SavePage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireUser();
  const p = await searchParams;
  const t = (await uiText()).save;

  if (p.saved !== undefined) {
    const n = Number(one(p, 'saved')) || 0;
    return (
      <main className="nf">
        <h1>{n ? t.saved : t.nothingNew}</h1>
        <p>{n ? t.savedText(n) : t.nothingNewText}</p>
        <a className="btn btn--dark" href="/">{t.openList}</a>
      </main>
    );
  }

  // Apps put the link in either field, often with words around it ("Watch this: https://..."), so look in both.
  const urls = sharedLinks(one(p, 'url'), one(p, 'text'));
  if (!urls.length)
    return (
      <main className="nf">
        <h1>{t.noLink}</h1>
        <p>{t.noLinkText}</p>
        <a className="btn btn--dark" href="/">{t.openList}</a>
      </main>
    );

  return (
    <main className="nf">
      <h1>{t.ask(urls.length)}</h1>
      <ul className="save-links" dir="ltr">
        {urls.map((u) => <li key={u}>{u}</li>)}
      </ul>
      <form action={saveLinks}>
        {urls.map((u) => <input key={u} type="hidden" name="url" value={u} />)}
        <button type="submit" className="btn btn--dark" autoFocus>{t.button}</button>
      </form>
    </main>
  );
}
