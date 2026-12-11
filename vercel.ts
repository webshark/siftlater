import type { VercelConfig } from '@vercel/config/v1';

// Keep this file plain. Builds from GitHub read it without fully running it: an entry that is computed
// (a shared object, a template string, a ternary) comes out empty and the deploy is refused. Literal
// entries are what is known to work.
//
// The daily run and the digest fire every hour, on the hour. Each one picks the users whose own clock shows 09:00
// (their time zone, else SIFT_TIMEZONE), and the digest also checks each user's digest day, so none of that needs
// a redeploy. The WhatsApp retry runs every 10 minutes and does nothing when WhatsApp is not set up.
export const config: VercelConfig = {
  framework: 'nextjs',
  // Match only the pushed commit, so ordinary future pushes keep their usual deployment behavior.
  ignoreCommand: "git log -1 --format=%s | grep -Fq '[no deploy]'",
  // Creates or updates the tables first, only where SIFT_MIGRATE_ON_BUILD is on (scripts/migrate.mjs).
  buildCommand: 'node scripts/migrate.mjs --on-build && npm run build',
  regions: ['fra1'],
  functions: {
    'app/api/digest/route.ts': { experimentalTriggers: [{ type: 'schedule/v1beta' }] },
    'app/api/whatsapp-retry/route.ts': { experimentalTriggers: [{ type: 'schedule/v1beta' }] },
    'app/api/daily/route.ts': { experimentalTriggers: [{ type: 'schedule/v1beta' }] },
  },
  schedules: {
    'whatsapp-retry': { schedule: '*/10 * * * *', function: 'api/whatsapp-retry' },
    'weekly-digest': { schedule: '0 * * * *', function: 'api/digest' },
    daily: { schedule: '0 * * * *', function: 'api/daily' },
  },
};
