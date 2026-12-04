# Contributing

Thanks for wanting to help. Nutstash is small on purpose, so read [the design rules](#design-rules) before proposing a feature.

## Setup

You need Node 26, pnpm, Docker, and a separate Telegram bot for development (make one with @BotFather, so your real bot keeps its webhook).

```bash
pnpm install
cp .env.example .env    # set TELEGRAM_BOT_TOKEN (dev bot), ALLOWED_TELEGRAM_IDS, SESSION_SECRET,
                        # and DATABASE_URL=postgres://nutstash:nutstash@localhost:54329/nutstash
docker compose -f docker-compose.dev.yml up -d
pnpm dev                # api + bot (long polling) on :8000, worker, web on :5173
```

In development the web login page has a "Continue as developer" button, because the Telegram login only works on a real domain.

## Checks

```bash
pnpm lint && pnpm typecheck && pnpm test     # tests need Docker (Testcontainers)
pnpm --filter @nutstash/web e2e              # Playwright smoke tests
pnpm format
```

CI runs all of these on every pull request.

## Changing the database

Edit `packages/db/src/schema.ts`, then:

```bash
pnpm --filter @nutstash/db generate --name what_changed
```

Commit the generated SQL in `packages/db/migrations`.

## Adding a language

Copy `apps/web/src/i18n/en.json` and `apps/api/src/bot/i18n/en.json`, translate the values, and register the language next to `en` in each `index.ts`. Layout uses logical CSS properties, so right-to-left languages work.

## Pull requests

- One change per PR. Small is better.
- Conventional commit titles: `feat(bot): ...`, `fix(web): ...`, `docs: ...`.
- Add or update tests for behaviour changes.
- Update `CHANGELOG.md` under "Unreleased".

## Design rules

1. Capture takes under five seconds. No required fields.
2. Sort later. The system guesses, the user confirms.
3. Show one thing, not a list.
4. No shame. Nothing red, no overdue counters, no broken streaks.
5. The system comes to the user.
6. Vague tasks get a concrete first step.
7. Every feature works without AI.

A feature that breaks one of these needs a very good reason.
