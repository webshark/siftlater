// The scheduled jobs for a SiftLater that is not on Vercel (Docker, a VPS): the same jobs as vercel.ts.
// Daily and digest at the top of every hour, the WhatsApp retry every 10 minutes (hourly on Vercel, where waking
// the database costs money). Never run this next to a
// Vercel deployment of the same database: the jobs would run twice (each is guarded, but needlessly). The site
// beside it needs SIFT_PAGE_CACHE=off: this process cannot drop the site's cached item pages.
//   node --env-file=.env.local --experimental-strip-types scripts/scheduler.mjs          keeps running
//   node --env-file=.env.local --experimental-strip-types scripts/scheduler.mjs daily    one job, once
import { dailyJob, digestJob, whatsAppRetryJob } from '../lib/jobs.ts';

const jobs = { daily: dailyJob, digest: digestJob, 'whatsapp-retry': whatsAppRetryJob };
const running = new Set();

async function run(name) {
  if (running.has(name)) return console.log(`${name}: last run still going, skipped`);
  running.add(name);
  try {
    await jobs[name]();
  } catch (e) {
    console.error(`${name} failed:`, e instanceof Error ? e.message.slice(0, 200) : 'unknown error');
  } finally {
    running.delete(name);
  }
}

const only = process.argv[2];
if (only) {
  if (!jobs[only]) throw new Error(`Unknown job "${only}". One of: ${Object.keys(jobs).join(', ')}`);
  await run(only);
} else {
  console.log('scheduler: daily and digest hourly, whatsapp-retry every 10 minutes');
  // ponytail: a timer, not cron. Each job runs once in every hour (or 10 minutes) it sees, starting at once,
  // so a restart does not skip a user's 09:00. A repeat within the hour is harmless: each job is guarded.
  let hour = -1, slot = -1;
  const tick = () => {
    const now = Date.now();
    if (Math.floor(now / 3_600_000) !== hour) {
      hour = Math.floor(now / 3_600_000);
      run('daily').then(() => run('digest'));
    }
    if (Math.floor(now / 600_000) !== slot) {
      slot = Math.floor(now / 600_000);
      run('whatsapp-retry');
    }
  };
  tick();
  setInterval(tick, 15_000);
}
