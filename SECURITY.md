# Security

## Reporting a problem

Please report security problems privately, not in a public issue: use **Report a vulnerability** on this
repository's [Security tab](https://github.com/webshark/siftlater/security/advisories/new). Say what you found,
how to reproduce it, and what it lets someone do.

Once a fix is out, the advisory is published with credit to you, unless you
would rather not be named.

## What counts

Anything that lets someone other than the owner read, change or delete saved items, notes or settings; sign in
without the password; act through the owner's bot; make the site fetch private network addresses; or turn saved
content into instructions to the AI or into clickable links in the bot.

## Supported versions

Only the latest commit on `main`. Self-hosters should pull new versions and run `npm run db:migrate` before
deploying. The [Security section of the README](README.md#security) explains how to set SiftLater up safely.
