// Save just the settings this command changes. The rollback file includes a secret.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { green } from '../lib/whatsapp.ts';
import { whatsAppSetup } from '../lib/config.ts';
const cfg = whatsAppSetup();
if (!cfg) throw new Error('Set the Green-API credentials first.');
const dir = join(homedir(), '.siftlater');
const file = join(dir, `wa-rollback-${cfg.instance}.json`);
const previous = process.argv.includes('--restore-previous');
const restore = previous || process.argv.includes('--restore');
let settings;
if (restore) settings = JSON.parse(await readFile(previous ? file + '.previous' : file, 'utf8'));
else {
  const url = new URL(process.argv[2] || process.env.SITE_URL);
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('A public HTTPS site is required.');
  url.pathname = '/api/whatsapp';
  url.search = url.hash = '';
  if ((await green('getStateInstance')).stateInstance !== 'authorized') throw new Error('Link the bot number in Green-API first.');
  const old = await green('getSettings');
  settings = {
    webhookUrl: url.href,
    webhookUrlToken: cfg.secret,
    incomingWebhook: 'yes',
    stateWebhook: 'yes',
    outgoingWebhook: 'yes',
    outgoingAPIMessageWebhook: 'yes',
    outgoingMessageWebhook: 'yes',
    delaySendMessagesMilliseconds: 1000,
  };
  const backup = Object.fromEntries(Object.keys(settings).map((k) => [k, old[k] ?? '']));
  await mkdir(dir, { recursive: true, mode: 0o700 });
  // Keep the original rollback, including settings introduced after the pilot. On a
  // cutover also save the immediately preceding destination for a one-command rollback.
  let original;
  try { original = JSON.parse(await readFile(file, 'utf8')); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
  const store = async (path, value) => {
    const tmp = path + '.' + process.pid;
    await writeFile(tmp, JSON.stringify(value), { flag: 'wx', mode: 0o600 });
    await rename(tmp, path);
  };
  await store(file, { ...backup, ...original });
  if (old.webhookUrl !== settings.webhookUrl) await store(file + '.previous', backup);
}
const result = await green('setSettings', settings);
if (!result?.saveSettings) throw new Error('Green-API did not confirm the settings.');
if (restore && !previous) await rename(file, join(dir, `wa-restored-${cfg.instance}-${Date.now()}.json`));
console.log(restore ? 'Restored the prior webhook settings.' : 'Registered the WhatsApp webhook.');
