import { requireUser } from '@/lib/session.ts';
import { sharedLinks } from '@/lib/bot.ts';
import { saveLinks } from '@/app/actions.ts';

export const metadata = { title: 'Save · SiftLater' };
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

  if (p.saved !== undefined) {
    const n = Number(one(p, 'saved')) || 0;
    return (
      <main className="nf">
        <h1>{n ? 'Saved' : 'Nothing new'}</h1>
        <p>{n ? `${n === 1 ? 'It' : 'They'} will be on your list in a moment. You can close this tab.` : 'That was already on your list, or it is not a link SiftLater can open.'}</p>
        <a className="btn btn--dark" href="/">Open your list</a>
      </main>
    );
  }

  // Apps put the link in either field, often with words around it ("Watch this: https://..."), so look in both.
  const urls = sharedLinks(one(p, 'url'), one(p, 'text'));
  if (!urls.length)
    return (
      <main className="nf">
        <h1>No link</h1>
        <p>There was no web link in what was shared.</p>
        <a className="btn btn--dark" href="/">Open your list</a>
      </main>
    );

  return (
    <main className="nf">
      <h1>Save {urls.length === 1 ? 'this' : `these ${urls.length}`}?</h1>
      <ul className="save-links">
        {urls.map((u) => <li key={u}>{u}</li>)}
      </ul>
      <form action={saveLinks}>
        {urls.map((u) => <input key={u} type="hidden" name="url" value={u} />)}
        <button type="submit" className="btn btn--dark" autoFocus>Save to SiftLater</button>
      </form>
    </main>
  );
}
