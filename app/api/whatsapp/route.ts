import { after } from 'next/server';
import { safeEqual } from '@/lib/auth.ts';
import { whatsAppSetup } from '@/lib/config.ts';
import { acceptWaEvent, runWaJob } from '@/lib/wa-handler.ts';
import { scheduleWebhook } from '@/lib/wa-schedule.ts';
import { parseWaEvent } from '@/lib/wa-events.ts';

export const maxDuration = 300;

export async function POST(request: Request) {
  const cfg = whatsAppSetup();
  if (!cfg || !safeEqual(request.headers.get('authorization') ?? '', `Bearer ${cfg.secret}`))
    return new Response('Unauthorized', { status: 401 });
  const body = await request.json().catch(() => null);
  try { await scheduleWebhook(body, cfg.instance); } catch { return new Response('Retry later', { status: 503 }); }
  const event = parseWaEvent(body, cfg.instance);
  if (event) {
    try {
      if (await acceptWaEvent(cfg.instance, event))
        after(async () => {
          await runWaJob(cfg.instance, event.id);
        });
    } catch {
      return new Response('Retry later', { status: 503 });
    }
  }
  return new Response('ok');
}
