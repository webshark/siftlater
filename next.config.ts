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
          // same-origin, not no-referrer: other sites still get no referrer, but with no-referrer browsers send
          // "Origin: null" on the app's own posts over plain http (a self-hosted LAN address), and Next refuses
          // every server action, sign-in included, as a possible CSRF.
          { key: 'Referrer-Policy', value: 'same-origin' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          // The Content-Security-Policy is set per request in proxy.ts (it carries a nonce); see lib/embed.ts.
        ],
      },
    ];
  },
};

export default config;
