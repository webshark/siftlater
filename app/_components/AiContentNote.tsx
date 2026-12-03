import { isHttp } from '@/app/_components/format.ts';

export function AiContentNote({ url }: { url: string | null }) {
  return (
    <p className="muted" lang="en" dir="ltr">
      <small>
        <span aria-hidden="true">* </span>
        AI summaries and enrichments can contain mistakes.{' '}
        {isHttp(url) ? (
          <><a href={url} target="_blank" rel="noopener noreferrer">Review the original content</a>.</>
        ) : (
          'Review the original content when available.'
        )}
      </small>
    </p>
  );
}
