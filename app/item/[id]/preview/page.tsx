import { notFound } from 'next/navigation';
import { SharedView } from '@/app/_components/SharedView.tsx';
import { previewShare } from '@/lib/items.ts';
import { requireUser, uiText } from '@/lib/session.ts';

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ screenshot?: string }> };

export default async function PreviewPage({ params, searchParams }: Props) {
  const user = await requireUser();
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const item = await previewShare(user.id, id, (await searchParams).screenshot === '1');
  if (!item) notFound();
  const t = (await uiText()).item;
  return (
    <>
      <div className="wrap wrap--item">
        <a className="btn btn--soft" href={`/item/${id}#share`}>{t.backToSharing}</a>
        <p className="muted">{t.privatePreview}</p>
      </div>
      <SharedView item={item} />
    </>
  );
}
