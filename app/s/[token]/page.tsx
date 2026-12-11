import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getShared } from '@/lib/items.ts';
import { uiLanguage } from '@/lib/session.ts';
import { strings } from '@/lib/i18n/index.ts';
import { SharedView } from '@/app/_components/SharedView.tsx';

// The public page behind a share link. No sign-in: the random token in the address is the key.
// It shows only the public parts of an item (see getShared).

type Props = { params: Promise<{ token: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const item = await getShared((await params).token);
  if (!item) return { title: 'SiftLater' };
  const title = item.title ?? strings(await uiLanguage()).share.shared;
  // Link previews in chat apps use these. Stored screenshots stay out of the preview.
  return {
    title,
    description: item.summary ?? undefined,
    openGraph: { title, description: item.summary ?? undefined, images: item.thumbnail ? [item.thumbnail] : undefined, siteName: 'SiftLater' },
  };
}

export default async function SharedPage({ params }: Props) {
  const { token } = await params;
  const item = await getShared(token);
  if (!item) notFound();
  return <SharedView item={item} token={token} />;
}
