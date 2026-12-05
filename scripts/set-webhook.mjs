// Points your Telegram bot at your SiftLater: npm run webhook -- https://your-siftlater.vercel.app
// Reads TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET from .env.local itself, so a value the shell happens to
// export cannot point someone else's bot here. Prints no secrets.
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const env = parseEnv(readFileSync(new URL('../.env.local', import.meta.url), 'utf8'));
const site = process.argv[2]?.replace(/\/+$/, '');
const token = env.TELEGRAM_BOT_TOKEN;
const secret = env.TELEGRAM_WEBHOOK_SECRET;
const stop = (why) => {
  console.error(why);
  process.exit(1);
};
if (!site?.startsWith('https://')) stop('Give the site address, starting with https://, for example: npm run webhook -- https://your-site.vercel.app');
if (!token || !secret) stop('TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET must be set in .env.local');
if (secret.length < 24) stop('TELEGRAM_WEBHOOK_SECRET must be at least 24 random characters');

const api = async (method, body = {}) => {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!json.ok) stop(`Telegram refused ${method}: ${json.description}`);
  return json.result;
};

// Button taps arrive as "callback_query"; without it in allowed_updates they never reach the site.
await api('setWebhook', { url: `${site}/api/telegram`, secret_token: secret, allowed_updates: ['message', 'callback_query'] });
const bot = await api('getMe');
const hook = await api('getWebhookInfo');
console.log(`@${bot.username} now sends to ${hook.url} (${hook.allowed_updates?.join(', ')}).`);
if (hook.last_error_message) console.log(`Telegram's last error before this: ${hook.last_error_message}`);
