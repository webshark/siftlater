// Pointing the chat apps at this site from the Settings page, so a setup with no terminal can finish.
// The commands (npm run webhook, npm run webhook:whatsapp) do the same from a clone.
import { siteUrl, tg } from './telegram.ts';
import { green, waWebhookSettings } from './whatsapp.ts';
import { WEBHOOK_SECRET_MIN, whatsAppSetup } from './config.ts';

export type ChatApp = 'telegram' | 'whatsapp';
export type Hook = { app: ChatApp; state: 'here' | 'none' | 'elsewhere' | 'unknown'; host?: string };

/**
 * This site's public address, or null where registering it would be wrong: a preview deployment (the bot
 * would stop answering in production), a local server, or anything that is not https. Never taken from the
 * request, which the visitor writes.
 */
export function webhookSite(): string | null {
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== 'production') return null;
  try {
    const url = new URL(siteUrl());
    const local = /^(localhost|127\.|\[::1\]|0\.0\.0\.0$)/.test(url.hostname);
    return url.protocol === 'https:' && !url.username && !url.password && !local ? url.origin : null;
  } catch {
    return null;
  }
}

const telegramSecret = () => {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET ?? '';
  return process.env.TELEGRAM_BOT_TOKEN && secret.length >= WEBHOOK_SECRET_MIN ? secret : null;
};

/** Button taps arrive as "callback_query"; without it in allowed_updates they never reach the site. */
export const telegramWebhook = (site: string, secret: string) =>
  ({ url: `${site}/api/telegram`, secret_token: secret, allowed_updates: ['message', 'callback_query'] });

/** Compares where an app sends now with where it should. Only the other address's host is kept. */
export function hookState(current: unknown, want: string): Pick<Hook, 'state' | 'host'> {
  if (typeof current !== 'string' || !current) return { state: 'none' };
  if (current === want) return { state: 'here' };
  try {
    return { state: 'elsewhere', host: new URL(current).host };
  } catch {
    return { state: 'elsewhere', host: 'another address' };
  }
}

// The Settings page waits for this, so a slow provider gets three seconds and then counts as unknown.
const soon = <T>(call: Promise<T>): Promise<T | null> =>
  Promise.race([call, new Promise<null>((done) => setTimeout(done, 3000, null))]).catch(() => null);

/** Where each configured chat app sends now. Null where this site cannot be registered at all. */
export async function webhookStatus(): Promise<Hook[] | null> {
  const site = webhookSite();
  if (!site) return null;
  const wa = whatsAppSetup();
  const [tgInfo, waInfo] = await Promise.all([
    telegramSecret() ? soon(tg('getWebhookInfo', {})) : null,
    wa ? soon(green('getSettings')) : null,
  ]);
  const hooks: Hook[] = [];
  if (telegramSecret()) {
    const taps = !tgInfo?.allowed_updates || tgInfo.allowed_updates.includes('callback_query');
    const found = tgInfo ? hookState(tgInfo.url, `${site}/api/telegram`) : { state: 'unknown' as const };
    hooks.push({ app: 'telegram', ...(found.state === 'here' && !taps ? { state: 'none' } : found) });
  }
  if (wa) {
    const want = waWebhookSettings(site, wa.secret);
    const found = waInfo ? hookState(waInfo.webhookUrl, want.webhookUrl) : { state: 'unknown' as const };
    const whole = waInfo?.webhookUrlToken === want.webhookUrlToken && waInfo?.incomingWebhook === 'yes';
    hooks.push({ app: 'whatsapp', ...(found.state === 'here' && !whole ? { state: 'none' } : found) });
  }
  return hooks;
}

/** Points one chat app at this site. Returns a short line for the person who pressed the button; no secrets. */
export async function registerWebhook(app: ChatApp): Promise<string> {
  const site = webhookSite();
  if (!site) return 'This address cannot be registered: it must be the public https address of the production site.';
  try {
    if (app === 'telegram') {
      const secret = telegramSecret();
      if (!secret) return `Set TELEGRAM_BOT_TOKEN and a TELEGRAM_WEBHOOK_SECRET of ${WEBHOOK_SECRET_MIN} or more characters first.`;
      await tg('setWebhook', telegramWebhook(site, secret));
      return 'Connected. Telegram now sends to this site.';
    }
    const wa = whatsAppSetup();
    if (!wa) return 'Set the Green-API values first.';
    if ((await green('getStateInstance')).stateInstance !== 'authorized') return 'Link the bot number in Green-API first.';
    const settings = waWebhookSettings(site, wa.secret);
    // The command keeps the instance's earlier settings in a file; a server cannot. So this only fills an
    // empty destination or refreshes its own, and leaves moving a number between sites to the command.
    if (hookState((await green('getSettings')).webhookUrl, settings.webhookUrl).state === 'elsewhere')
      return 'This number sends to another address. Move it with: npm run webhook:whatsapp';
    if (!(await green('setSettings', settings))?.saveSettings) return 'Green-API did not confirm the settings.';
    return 'Connected. WhatsApp now sends to this site.';
  } catch (e) {
    return e instanceof Error ? e.message : 'Could not connect.';
  }
}
