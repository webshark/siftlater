# Email channel: plan and sketch

Status: plan only. Nothing here is built, and it is not decided yet whether to build it. The code blocks
are sketches to show shape, not code to paste.

## What this is

A third way to save to SiftLater: forward or send an email to an address such as `save@siftlater.com`.
Every link in the email is saved the same way as a link sent to the Telegram bot, and the card arrives on
Telegram as usual.

Cloudflare receives the mail (Email Routing), a small Email Worker checks it and posts it to SiftLater,
and SiftLater saves the links. Free on both sides.

## Decisions

| Question | Decision | Why |
|---|---|---|
| Who receives the mail | Cloudflare Email Routing with an Email Worker | Free, no extra company holding the mail, and the Worker sees the sender checks (SPF/DKIM/DMARC). |
| DNS | Move `siftlater.com` to Cloudflare nameservers | Email Routing only works on domains whose DNS Cloudflare runs. The domain stays registered where it is; the site keeps running on Vercel. |
| The other option | An MX-based service (Forward Email, CloudMailin and similar) on Vercel DNS | Fewer setup steps, but one more company, and on some free plans the webhook address sits in public DNS records. Kept as the fallback. |
| What gets saved | Links only, at first | An email with no link (a newsletter) is ignored. Saving whole newsletters as items can come later. |
| Who may send | Only the owner's own address, and only when the email passed DMARC | The `From` line alone can be faked. Anything else is dropped without a reply. |
| How SiftLater trusts the Worker | A shared secret in a header, compared in constant time | The same idea as the Telegram webhook's secret header. |
| Duplicates | No seen-table | A link saved twice is already recognized through `canonicalUrl()`. ponytail: add a `Message-ID` table if retries ever cause trouble. |

## Setup guide (when it gets built)

Each step says where to click. Do them in this order; the site must keep working at every step.

1. **Add the domain to Cloudflare.** Cloudflare dashboard → Add a domain → `siftlater.com` → Free plan.
   Cloudflare imports the DNS records it can find.
2. **Check the site's records.** In Cloudflare → DNS, make sure the two records Vercel needs are there,
   with the exact values Vercel shows under Project → Settings → Domains (an `A` record for
   `siftlater.com` and a `CNAME` for `www`). Set both to **DNS only** (grey cloud), not proxied.
3. **Switch the nameservers.** Cloudflare shows two nameservers. Where the domain is registered
   (Vercel → Domains → `siftlater.com` → Nameservers), replace Vercel's with Cloudflare's. Wait until
   Cloudflare says the domain is active (minutes to a few hours). Check that `https://www.siftlater.com`
   still opens and that Vercel shows the domain as valid.
4. **Turn on Email Routing.** Cloudflare → Email → Email Routing → Get started. Let it add its MX and TXT
   records.
5. **Create the Worker.** Workers & Pages → Create → the sketch below. Under its Settings → Variables, add
   `SIFT_EMAIL_SECRET` (a long random string, as a secret) and `SIFT_URL`
   (`https://www.siftlater.com/api/email`).
6. **Route the address to the Worker.** Email Routing → Routing rules → Custom address → `save` → action
   "Send to a Worker" → the Worker from step 5.
7. **Set SiftLater's side.** In Vercel → Project → Environment Variables (Production): the same
   `SIFT_EMAIL_SECRET`, and `SIFT_EMAIL_FROM` set to the owner's own address. Redeploy.
8. **Test.** Send an email with one link from the owner's address: a card arrives on Telegram. Send one
   from any other address: nothing happens. Check the Worker's logs if the first one does not arrive.

## Sketches

Cloudflare Email Worker (lives on Cloudflare, not in this repo's app):

```js
import PostalMime from 'postal-mime';

export default {
  async email(message, env) {
    // Cloudflare's own sender checks. Confirm the exact header text on the first real email.
    const auth = message.headers.get('authentication-results') || '';
    if (!/dmarc=pass/i.test(auth)) return; // dropped silently
    const mail = await PostalMime.parse(message.raw);
    await fetch(env.SIFT_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-sift-email-secret': env.SIFT_EMAIL_SECRET },
      body: JSON.stringify({ from: message.from, subject: mail.subject, text: mail.text || mail.html || '' }),
    });
  },
};
```

SiftLater side, `app/api/email/route.ts`:

```ts
// Check the secret (constant-time), check `from` against emailFrom() from lib/config.ts,
// find links with linksOf(text), save each one through the normal path (one failure must not stop
// the others), and answer 200 quickly with the work in after(). Anything else: 200 with no effect.
```

## What changes in the repo

- `app/api/email/route.ts`: the route above.
- `lib/config.ts`: `emailSecret()` and `emailFrom()`; the feature is off when either is missing.
- `proxy.ts`: let `/api/email` through without a session (it carries its own secret), and add it to the
  list of exemptions in `AGENTS.md`.
- Settings page, README table and `.env.example`: one line each for the two settings.
- `lib/sift.test.ts`: one test that a wrong secret or a stranger's address saves nothing.
- `docs/email-setup.md`: the setup guide above, written out with screenshots of each step.

## Open questions

- Save link-less emails (newsletters) as items, or keep ignoring them?
- One address (`save@`) or a hard-to-guess one, as a second guard behind the sender check?
