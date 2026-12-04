import type { MetadataRoute } from 'next';

// Nothing here is for search engines: every page is private or already says noindex (app/layout.tsx).
// Share links under /s/ stay open so the preview bots that obey robots.txt (X, LinkedIn) can still show a card;
// their pages carry the same noindex, which a crawler can only read if it is allowed to fetch them.
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: '*', allow: '/s/', disallow: '/' } };
}
