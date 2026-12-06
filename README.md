<p><img src="brand/out/readme-header.png" alt="wisp" width="800"></p>

# wisp

A self-hosted second brain for people with ADHD. You throw thoughts at a Telegram bot, it holds them, and it hands you back one thing to do at a time.

Wisp was called Nutstash until v0.1.x. It is turning into a freeform black canvas of loose text, tasks, ink and images that fades what you neglect; the plan is in [docs/canvas-plan.md](docs/canvas-plan.md) and progress in [docs/canvas-log.md](docs/canvas-log.md). Until v0.2.0 the canvas lives at `/canvas` next to the list described below.

I built it because things fell out of my head constantly, switching projects cost me twenty minutes each time, and long task lists made me freeze. Wisp is the part of my brain that remembers.

<p>
  <img src="docs/images/canvas.png" alt="The Wisp canvas: a brief on the left with Now and Going quiet, loose text and tasks on black, a periwinkle loop around a project, notes in the margin" width="820">
</p>

## How it works

- **Capture in under five seconds.** Any message to the bot becomes an item: text, forwards from any chat or channel, photo captions. No forms.
- **Sort later.** Rules (and optional AI) guess the area, project, date and a first step. You confirm or correct with one tap, and corrections teach the rules.
- **One thing, not a list.** `/now` shows a single task and the reason it was picked. Done, Skip, Too big, Snooze.
- **No shame.** Nothing turns red. Missed soft dates quietly become today. After three skips you get a way out, including "Let it go".
- **It comes to you.** A morning brief with your 3 things, an evening shutdown that asks what's still in your head, both on your schedule and outside quiet hours.
- **Works without AI.** AI is off by default. Everything above works with simple rules. Turn on Claude or any OpenAI-compatible model if you want first steps and better guesses.

The web panel, which also runs inside Telegram as a Mini App, adds one Inbox with today's plan on top where you add, edit and sort everything (keyboard: `j`/`k`, `1`-`9`, `Enter`), Projects with "where I left off" notes, and Settings.

## Quickstart (5 minutes)

You need a server with Docker and a domain with HTTPS pointing at it. For HTTPS without a reverse proxy, see [docs/deployment.md](docs/deployment.md#plain-compose-with-caddy).

1. **Create a bot.** Message [@BotFather](https://t.me/BotFather), send `/newbot`, keep the token. Then send `/setdomain`, pick your bot and enter your domain, so the web login works.
2. **Find your Telegram ID.** Message [@userinfobot](https://t.me/userinfobot). It replies with a number.
3. **Configure.**
   ```bash
   mkdir wisp && cd wisp
   curl -fsSLO https://raw.githubusercontent.com/amiralibg/wisp/main/docker-compose.yml
   curl -fsSL https://raw.githubusercontent.com/amiralibg/wisp/main/.env.example -o .env
   ```
   Fill in `.env`: `TELEGRAM_BOT_TOKEN`, `ALLOWED_TELEGRAM_IDS`, `PUBLIC_URL`, and three secrets you generate:
   ```bash
   openssl rand -hex 24   # POSTGRES_PASSWORD
   openssl rand -hex 32   # TELEGRAM_WEBHOOK_SECRET
   openssl rand -hex 32   # SESSION_SECRET
   ```
4. **Start.**
   ```bash
   docker compose up -d
   ```
   The web container listens on port 8080. Point your HTTPS proxy at it. On startup the API registers the webhook, the command menu and the Mini App menu button with Telegram.
5. **Say hi.** Send `/start` to your bot, pick your timezone, then send it anything on your mind.

## Configuration

Every setting is an environment variable, validated at startup. A bad or missing value stops the container with a message naming the variable.

| Variable                  | Required           | Default                          | What it does                                                                   |
| ------------------------- | ------------------ | -------------------------------- | ------------------------------------------------------------------------------ |
| `TELEGRAM_BOT_TOKEN`      | no                 |                                  | Token from @BotFather. Turns on the bot and Telegram login                     |
| `ALLOWED_TELEGRAM_IDS`    | with Telegram      |                                  | Comma-separated user IDs allowed to use this instance. Each gets separate data |
| `PUBLIC_URL`              | in production      |                                  | `https://` origin of the instance, used for the webhook and the Mini App       |
| `TELEGRAM_WEBHOOK_SECRET` | in production      |                                  | 32+ characters. Goes in the webhook URL and Telegram's secret header           |
| `OWNER_EMAIL`             | without Telegram   |                                  | The owner's sign-in email                                                      |
| `OWNER_PASSWORD_HASH`     | with `OWNER_EMAIL` |                                  | argon2id hash from `docker compose run --rm api node dist/hash-password.mjs`   |
| `BLOBS_DIR`               | no                 | `/data/blobs`                    | Where canvas images are stored (a volume in Compose)                           |
| `SESSION_SECRET`          | yes                |                                  | 32+ characters. Signs web login sessions                                       |
| `POSTGRES_PASSWORD`       | yes                |                                  | Database password. Letters and digits only                                     |
| `DEFAULT_TIMEZONE`        | no                 | `UTC`                            | Used until a user picks their timezone                                         |
| `AI_PROVIDER`             | no                 | `none`                           | `none`, `anthropic`, or `openai` (any OpenAI-compatible server)                |
| `AI_MODEL`                | no                 | `claude-haiku-5-5` for anthropic | Model name. Required for `openai`                                              |
| `ANTHROPIC_API_KEY`       | with anthropic     |                                  |                                                                                |
| `OPENAI_BASE_URL`         | no                 | `https://api.openai.com/v1`      | e.g. `http://ollama:11434/v1`                                                  |
| `OPENAI_API_KEY`          | no                 |                                  | Leave empty for a local Ollama                                                 |
| `TELEGRAM_MODE`           | no                 | `webhook` in production          | `polling` for local development                                                |
| `LOG_LEVEL`               | no                 | `info`                           |                                                                                |
| `WEB_PORT`                | no                 | `8080`                           | Host port of the web container                                                 |
| `WISP_IMAGE_PREFIX`       | no                 | `ghcr.io/amiralibg`              | Where to pull images from                                                      |
| `WISP_VERSION`            | no                 | `latest`                         | Image tag to run, e.g. `0.1.0`                                                 |

## Bot commands

| Command           |                                                                  |
| ----------------- | ---------------------------------------------------------------- |
| `/now`            | One task to do now. `/now low` tells it your energy is low today |
| `/today`          | Your tasks for today                                             |
| `/plan`           | Pick today's tasks again, with swap and energy buttons           |
| `/shutdown`       | Evening shutdown on demand                                       |
| `/start`, `/help` | Setup and help                                                   |

Capture hints, all optional and removed from the title: `#work` area, `+billing` project (created if new), `~30m` estimate, `!low` / `!high` energy, dates in plain words (`tomorrow 5pm`, `next friday`). A date after `by`, `due` or `before`, or with `!due`, is a hard deadline. Other dates are soft.

## FAQ

**Does my data leave my server?** Only if you turn on AI, and then only the text of an item plus your area and project names. [docs/ai-providers.md](docs/ai-providers.md) lists exactly what is sent.

**Can my partner or team use the same instance?** Yes. Add their Telegram IDs to `ALLOWED_TELEGRAM_IDS`. Every user's data is separate.

**Do I need Redis?** No. Background jobs run on Postgres with pg-boss.

**Can I run it without a domain?** The bot can run with `TELEGRAM_MODE=polling` without a public URL. The web login and the Mini App need HTTPS on a real domain, because Telegram requires it.

**How do I back up?** `scripts/backup.sh`. See [docs/backups.md](docs/backups.md).

**How do I get my data out?** Settings → Export everything gives you a JSON file.

## Docs

- [Architecture](docs/architecture.md)
- [Telegram features and fallbacks](docs/telegram.md)
- [AI providers and privacy](docs/ai-providers.md)
- [Deployment: Dokploy, plain Compose, Caddy](docs/deployment.md)
- [Backups and restore](docs/backups.md)
- [Design decisions](docs/decisions.md)
- [Contributing](CONTRIBUTING.md)

## License

[MIT](LICENSE)
