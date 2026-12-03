// Reclaim queued or interrupted work. Run with the same database and instance as the webhook.
import { whatsAppSetup } from '../lib/config.ts';
import { runScheduleQueue } from '../lib/wa-schedule.ts';
import { reconcileCard } from '../lib/wa-storage.ts';
import { runWaJob } from '../lib/wa-handler.ts';
const cfg = whatsAppSetup();
if (!cfg) throw new Error('WhatsApp is not configured');
await runScheduleQueue(cfg.instance);
await reconcileCard(cfg.instance);
let completed = 0;
while (completed < 50 && (await runWaJob(cfg.instance))) completed++;
console.log(`Processed ${completed} WhatsApp notifications.`);
