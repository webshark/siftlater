import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWaEvent } from './wa-events.ts';
import { green, trustedUrl, waText, waAudio, waContact, waSend } from './whatsapp.ts';
import { whatsAppSetup } from './config.ts';
import { linksOf, parseTap } from './bot.ts';

test('WhatsApp accepts the observed button envelope only for its own instance and private sender', () => {
  const payload = {
    typeWebhook: 'incomingMessageReceived',
    instanceData: { idInstance: 123 },
    idMessage: 'event',
    senderData: { chatId: '123456@c.us', sender: '123456@c.us' },
    messageData: {
      typeMessage: 'interactiveButtonsResponse',
      interactiveButtonsResponse: { stanzaId: 'original', selectedId: 'keep', selectedDisplayText: 'Done' },
      quotedMessage: { stanzaId: 'original' },
    },
  };
  assert.deepEqual(parseWaEvent(payload, '123'), { id: 'event', chat: '123456@c.us', kind: 'button', text: 'keep', target: 'original' });
  assert.equal(parseWaEvent(payload, '124'), null);
  for (const senderData of [
    { chatId: '123456@g.us', sender: '123456@c.us' },
    { chatId: '123456@c.us', sender: '234567@c.us' },
  ])
    assert.equal(parseWaEvent({ ...payload, senderData }, '123'), null);
  payload.messageData.quotedMessage.stanzaId = 'other';
  assert.equal(parseWaEvent(payload, '123'), null);
  const parse = (messageData: object) => parseWaEvent({ ...payload, messageData }, '123');
  assert.equal(parse({ typeMessage: 'textMessage', textMessageData: { textMessage: 'Keep' } })?.target, undefined);
  assert.equal(parse({ typeMessage: 'quotedMessage', extendedTextMessageData: { text: 'Keep', stanzaId: 'first' } })?.target, 'first');
  for (const text of ['❤', '✅', ''])
    assert.equal(
      parse({ typeMessage: 'reactionMessage', extendedTextMessageData: { text }, quotedMessage: { stanzaId: 'first' } })?.text,
      text,
    );
  assert.equal(
    parse({
      typeMessage: 'imageMessage',
      fileMessageData: { isForwarded: true, caption: 'A caption', downloadUrl: 'https://example.org/image' },
    })?.forwarded,
    true,
  );
  assert.equal(parse({ typeMessage: 'documentMessage', fileMessageData: { mimeType: 'application/pdf' } }), null);
});

test('only an application-created link survives WhatsApp formatting', () => {
  assert.equal(waText('<b>x.yes</b> &lt;b&gt; https://evil.test/a 127.0.0.1'), '*x[.]yes* <b> [link] 127[.]0[.]0[.]1');
  // Our own bold and italic become WhatsApp's marks, added after the host rule so neither can join a host.
  assert.equal(waText('<b>Title</b>\nSaved ✓ · <i>Filed under AI and dev.</i>'), '*Title*\nSaved ✓ · _Filed under AI and dev._');
  assert.equal(waText('<i>evil.com</i> <i>.com now</i> <i>.</i>'), '_evil[.]com_ .com now .', 'no mark before a leading dot');
  assert.equal(waText('<b> spaced </b> <b>one\ntwo</b> <b></b>'), ' *spaced*  one\ntwo ', 'WhatsApp formats one tight line only');
  assert.equal(waText('<i>evil</i>.com evil.<b>com</b> x<b>y</b>'), 'evil[.]com evil[.]com xy', 'a mark never touches text outside its span');
  assert.equal(waText("<b>$$ $&amp; $'</b>"), "*$$ $& $'*", 'a dollar sign in a title is only a dollar sign');
  assert.equal(waText('<i>a_b</i> <b>a*b</b> \uE000x\uE001'), 'a_b a*b x', 'text that carries a mark of its own gets none');
  // An accent, an invisible joiner, an underscore or a look-alike dot must not carry a host name through.
  assert.equal(waText('cafe\u0301.com e\u200d.com x\ufe0f.com a\u2024com b\ufe52com evil_.com'),
    'cafe\u0301[.]com e\u200d[.]com x\ufe0f[.]com a[.]com b[.]com evil_[.]com');
  assert.equal(waText('3.5 hours for $4.50. Version 1.2.3'), '3.5 hours for $4.50. Version 1[.]2[.]3');
  for (const url of ['https://site.example.evil.test/item/1', 'https://evil.test', 'https://site.example/login?next=https://evil.test'])
    assert.equal(trustedUrl(url, 'https://site.example'), null);
  assert.equal(trustedUrl('https://site.example/item/42', 'https://site.example'), 'https://site.example/item/42');
});

test('Telegram keeps forwarded caption links, written notes and the Later menu', () => {
  const caption = 'Keep these https://example.org/a https://example.org/b';
  assert.deepEqual(linksOf({ caption }), { urls: ['https://example.org/a', 'https://example.org/b'], note: 'Keep these' });
  assert.equal(linksOf({ caption, forward_origin: {} }).note, '');
  assert.deepEqual(parseTap('later:4:r'), { kind: 'later', id: 4, run: true });
  assert.deepEqual(parseTap('l:week:4:r'), { kind: 'triage', action: 'later', later: 'week', id: 4, run: true });
});

test('Green client sends native IDs and a multipart MP3, and hides token-bearing errors', async (t) => {
  const values = {
    GREEN_API_URL: 'https://123.api.greenapi.com',
    GREEN_API_MEDIA_URL: 'https://123.media.greenapi.com',
    GREEN_API_TOKEN: 'secret-token',
    GREEN_API_INSTANCE: '123',
    GREEN_API_WEBHOOK_TOKEN: 'test-secret-'.repeat(2),
  };
  for (const [k, v] of Object.entries(values)) {
    const old = process.env[k];
    process.env[k] = v;
    t.after(() => {
      if (old === undefined) delete process.env[k];
      else process.env[k] = old;
    });
  }
  const mock = t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    if (init.body instanceof FormData) assert.equal((init.body.get('file') as File).name, 'sift.mp3');
    else {
      assert.equal(JSON.parse(String(init.body)).buttons[0].buttonText, '⭐ Favorite');
      assert.deepEqual(
        JSON.parse(String(init.body)).buttons.map((b: { buttonId: string }) => b.buttonId),
        ['keep', 'later', 'done'],
      );
    }
    assert.equal(init.redirect, 'error');
    return Response.json({ idMessage: 'id' });
  });
  assert.equal(await waSend('123456@c.us', 'card', ['keep', 'later', 'done']), 'id');
  await waAudio('123456@c.us', new Uint8Array([73, 68, 51]));
  const number = process.env.WHATSAPP_NUMBER;
  delete process.env.WHATSAPP_NUMBER;
  t.after(() => { if (number !== undefined) process.env.WHATSAPP_NUMBER = number; });
  assert.equal(await waContact('123456@c.us'), false, 'with no number of its own, the bot sends no contact card');
  assert.equal(mock.mock.callCount(), 2);
  process.env.GREEN_API_MEDIA_URL = '';
  assert.ok(whatsAppSetup());
  await assert.rejects(waAudio('123456@c.us', new Uint8Array()), /not configured/);
  mock.mock.mockImplementation(async () => {
    throw new Error(values.GREEN_API_TOKEN);
  });
  await assert.rejects(green('sendMessage', {}), (e) => e instanceof Error && !e.message.includes(values.GREEN_API_TOKEN));
  process.env.GREEN_API_URL = 'https://greenapi.com.evil.test';
  assert.equal(whatsAppSetup(), null);
  process.env.GREEN_API_URL = values.GREEN_API_URL;
  process.env.GREEN_API_WEBHOOK_TOKEN = 'short-secret';
  assert.equal(whatsAppSetup(), null, 'a guessable webhook secret turns WhatsApp off');
});

test('WhatsApp still accepts pairing drafts opened before the number form was introduced', async () => {
  const { waPairingCode } = await import('./wa-storage.ts');
  const code = 'a'.repeat(32);
  const draft = `Please connect this WhatsApp chat to my SiftLater account.\n\nPairing code: ${code}`;
  assert.match(draft, /^Please connect this WhatsApp chat to my SiftLater account/);
  assert.equal(waPairingCode(draft.replaceAll('\n', '\r\n')), code);
  assert.equal(waPairingCode(code), code);
  assert.equal(waPairingCode(draft + ' from another account'), null);
});

test('WhatsApp pairing requires an international phone number', async () => {
  const { internationalNumber } = await import('./wa-storage.ts');
  assert.equal(internationalNumber('+1 (415) 555-0123'), '14155550123');
  assert.equal(internationalNumber('00 972 52-555-0123'), '972525550123');
  assert.equal(internationalNumber('+44 (0)20 7946 0958'), '442079460958');
  for (const bad of [null, '', '0525550123', '+01234567890', '+14155550123 ext 9', '+1234567890123456'])
    assert.equal(internationalNumber(bad), null);
});

test('the bot speaks the language of the user whose work is running', async () => {
  const { forUser } = await import('./usage.ts');
  const { say } = await import('./i18n/bot.ts');
  assert.equal(say().saved, 'Saved.', 'outside any user, the default (English)');
  // Two users' work interleaved: each keeps its own language across awaits.
  const [he, en] = await Promise.all([
    forUser({ id: 1, language: 'he' }, async () => { await new Promise((r) => setTimeout(r, 5)); return say().saved; }),
    forUser({ id: 2, language: 'en' }, async () => { await new Promise((r) => setTimeout(r, 1)); return say().saved; }),
  ]);
  assert.equal(he, 'נשמר.');
  assert.equal(en, 'Saved.');
  // Hebrew passes through the WhatsApp text cleaner unchanged.
  assert.equal(waText(say().buttons.keep), say().buttons.keep);
  await forUser({ id: 1, language: 'he' }, async () => assert.equal(waText(`<b>${say().week}</b>`), '*השבוע שלך ב־SiftLater*'));
});
