// Reclaim queued or interrupted work. Run with the same database and instance as the webhook.
import { whatsAppSetup } from '../lib/config.ts';
import { checkInstance, runScheduleQueue } from '../lib/wa-schedule.ts';
import { reconcileCard } from '../lib/wa-storage.ts';
import { drainWa } from '../lib/wa-handler.ts';
const cfg = whatsAppSetup();
if (!cfg) throw new Error('WhatsApp is not configured');
await checkInstance(cfg.instance).catch((e) => console.warn('Connection check failed:', e.message));
await runScheduleQueue(cfg.instance);
await reconcileCard(cfg.instance);
const { done, failed } = await drainWa(cfg.instance, 10 * 60_000);
console.log(`Processed ${done} WhatsApp notifications${failed ? `, ${failed} failed and will be tried again` : ''}.`);
