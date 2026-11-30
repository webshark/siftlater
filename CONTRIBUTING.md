# Contributing

Thanks for helping. Issues and pull requests are welcome.

## Before you start

- **Read [AGENTS.md](AGENTS.md).** It has the map of the code, the rules the code relies on (every query is
  scoped to a user, outside text is escaped before it reaches Telegram, links are fetched only from public
  addresses) and the gotchas. It applies to people as much as to coding agents.
- **Open an issue first for anything large,** so we can agree on the shape before you build it.
- **Security problems** go through [SECURITY.md](SECURITY.md), not a public issue.

## Running it

Node 22.6 or later. Copy `.env.example` to `.env.local` and fill in at least the database, the bot and an AI key.

```bash
npm ci
npm run dev          # the site on http://localhost:3000
npm run typecheck && npm test
npm run test:db      # when you touch lib/items.ts or the schema; runs on a separate "sift_test" database
```

## What a change needs

- The smallest change that works, with no new dependency when a few lines will do.
- `npm run typecheck && npm test` passing, and one small test in `lib/sift.test.ts` for non-trivial logic.
- A new optional feature gets a setting in `lib/config.ts`, a line on the Settings page, a row in
  [docs/configuration.md](docs/configuration.md) and a line in `.env.example`. It must keep working, or step
  aside quietly, when its setting is off or its key is missing.
- Schema changes go in `scripts/migrate.mjs` as additive statements.

By contributing you agree that your contribution is licensed under the [AGPL-3.0](LICENSE).
