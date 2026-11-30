import type { NextConfig } from 'next';

const config: NextConfig = {
  // linkedom is a Node library with optional native bits; keep it out of the bundle.
  serverExternalPackages: ['linkedom'],
  // A page prepared ahead of a click (see ItemLink) may be used for at most 30 seconds, the shortest allowed.
  // The default is 5 minutes, long enough to show an item as it was before a change made from Telegram.
  experimental: { staleTimes: { static: 30 } },
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          // The Content-Security-Policy is set per request in proxy.ts (it carries a nonce); see lib/embed.ts.
        ],
      },
    ];
  },
};

export default config;
