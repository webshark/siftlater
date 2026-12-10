import { isHttp } from '@/app/_components/format.ts';
import { uiLanguage } from '@/lib/session.ts';
import { dirOf, strings } from '@/lib/i18n/index.ts';

// In the interface's language and direction, also inside an item that reads the other way.
export async function AiContentNote({ url }: { url: string | null }) {
  const lang = await uiLanguage();
  const t = strings(lang).common;
  return (
    <p className="muted ai-note" lang={lang} dir={dirOf(lang)} data-ui>
      <small>
        <span aria-hidden="true">* </span>
        {t.aiNote}{' '}
        {isHttp(url) ? (
          <><a href={url} target="_blank" rel="noopener noreferrer">{t.aiReview}</a>.</>
        ) : (
          t.aiReviewLater
        )}
      </small>
    </p>
  );
}
