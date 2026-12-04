# Security

## Reporting a vulnerability

Please don't open a public issue. Use GitHub's private reporting: **Security → Report a vulnerability** on this repository. I aim to reply within a week.

## What's in scope

- Telegram login verification (Login Widget and Mini App `initData`)
- The webhook secret checks
- Data separation between users on one instance
- Anything that sends user data somewhere it shouldn't go

## How the app protects you

- Only Telegram IDs in `ALLOWED_TELEGRAM_IDS` can use an instance. Everyone else gets no data stored.
- Login data is verified with HMAC against the bot token and must be less than 24 hours old.
- Sessions are httpOnly, Secure, SameSite=Lax cookies. No tokens in JavaScript.
- Every database query is scoped to the signed-in user.
- The webhook checks a secret in both the URL and Telegram's secret-token header.
- AI calls send only an item's text and area and project names. See [docs/ai-providers.md](docs/ai-providers.md).
