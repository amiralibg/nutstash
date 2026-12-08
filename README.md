<p><img src="brand/out/readme-header.png" alt="wisp" width="800"></p>

# wisp

A self-hosted second brain for people with ADHD: one black canvas of loose text, tasks, ink and images. It fades what you neglect, remembers what matters to you, and tells you what needs attention. Throw thoughts at it from anywhere; they wait in your Inbox.

I built it because things fell out of my head constantly, switching projects cost me twenty minutes each time, and long task lists made me freeze. Wisp is the part of my brain that remembers. (It was called Nutstash until v0.1.x.)

<p>
  <img src="docs/images/canvas.png" alt="The Wisp canvas: a brief on the left with Now and Going quiet, loose text and tasks on black, a periwinkle loop around a project, notes in the margin" width="820">
</p>

## How it works

- **Click anywhere and type.** No boxes, no forms. `[ ]` at the start of a line makes a task; Enter keeps the list going.
- **Times in plain words.** `@3pm`, `@tomorrow`, `@fri 14:30`, `@dec 18` give a line a time. When it's due, the brief and the margin say so.
- **Draw.** Ink anything. Close a loop around some notes and it becomes a project area.
- **Things fade when you neglect them.** After two days untouched a block starts to fade; by day seven it's a ghost. Open tasks going quiet show up in the brief with **Keep** and **Let go**. Nothing turns red.
- **The one thing.** Press and hold anything to make it today's focus; everything else dims. It clears at 4am.
- **It remembers you.** `remember: I work best before noon` teaches the canvas something, and the brief uses it.
- **Let go is safe.** Anything you delete waits in an archive for 30 days. ⌘K finds any line, including let-go ones.
- **Capture from anywhere.** The Telegram bot (optional) drops messages, forwards, photos, voice notes and links into your Inbox, newest on top. `/now` is a pocket brief.
- **Works without AI.** Everything above is plain rules. AI is optional.
- **Yours.** Self-hosted, multi-user, works offline in the browser and syncs when it's back.

## Quickstart

You need a server with Docker and a domain with HTTPS pointing at it. For HTTPS without a reverse proxy, see [docs/deployment.md](docs/deployment.md#plain-compose-with-caddy).

1. **Get the files.**
   ```bash
   mkdir wisp && cd wisp
   curl -fsSLO https://raw.githubusercontent.com/amiralibg/wisp/main/docker-compose.yml
   curl -fsSL https://raw.githubusercontent.com/amiralibg/wisp/main/.env.example -o .env
   ```
2. **Configure.** In `.env`, set `PUBLIC_URL` and three secrets:

   ```bash
   openssl rand -hex 24   # POSTGRES_PASSWORD
   openssl rand -hex 32   # SESSION_SECRET
   openssl rand -hex 32   # TELEGRAM_WEBHOOK_SECRET (only with Telegram)
   ```

   Then choose how you sign in:
   - **Email and password:** set `OWNER_EMAIL`, then make the password hash and paste it as `OWNER_PASSWORD_HASH`:
     ```bash
     docker compose run --rm api node dist/hash-password.mjs
     ```
   - **Telegram** (also turns on the capture bot): create a bot with [@BotFather](https://t.me/BotFather) (`/newbot`, then `/setdomain` with your domain), set `TELEGRAM_BOT_TOKEN`, and put your numeric ID (ask [@userinfobot](https://t.me/userinfobot)) in `ALLOWED_TELEGRAM_IDS`.

   Both can be on at once.

3. **Start.**
   ```bash
   docker compose up -d
   ```
   The web container listens on port 8080 on localhost. Point your HTTPS proxy at it.
4. **Open your domain** and sign in. With Telegram, send `/start` to your bot and pick your timezone.

Coming from Nutstash? Your data moves onto the canvas by itself on the first start of v0.2.0. See the upgrade note in [docs/deployment.md](docs/deployment.md).

## Configuration

Every setting is an environment variable, validated at startup. A bad or missing value stops the container with a message naming the variable.

| Variable                  | Required           | Default                           | What it does                                                                    |
| ------------------------- | ------------------ | --------------------------------- | ------------------------------------------------------------------------------- |
| `TELEGRAM_BOT_TOKEN`      | no                 |                                   | Token from @BotFather. Turns on the bot and Telegram login                      |
| `ALLOWED_TELEGRAM_IDS`    | with Telegram      |                                   | Comma-separated user IDs allowed to use this instance. Each gets separate data  |
| `PUBLIC_URL`              | in production      |                                   | `https://` origin of the instance, for the webhook and links back to the canvas |
| `TELEGRAM_WEBHOOK_SECRET` | in production      |                                   | 32+ characters. Goes in the webhook URL and Telegram's secret header            |
| `OWNER_EMAIL`             | without Telegram   |                                   | The owner's sign-in email                                                       |
| `OWNER_PASSWORD_HASH`     | with `OWNER_EMAIL` |                                   | argon2id hash from `docker compose run --rm api node dist/hash-password.mjs`    |
| `BLOBS_DIR`               | no                 | `/data/blobs`                     | Where canvas images are stored (a volume in Compose)                            |
| `SESSION_SECRET`          | yes                |                                   | 32+ characters. Signs web login sessions                                        |
| `POSTGRES_PASSWORD`       | yes                |                                   | Database password. Letters and digits only                                      |
| `DEFAULT_TIMEZONE`        | no                 | `UTC`                             | Used until a user picks their timezone                                          |
| `AI_PROVIDER`             | no                 | `none`                            | `none`, `anthropic`, or `openai` (any OpenAI-compatible server)                 |
| `AI_MODEL_SMART`          | with openai        | `claude-sonnet-5-5` for anthropic | The AI brief, notes and patterns                                                |
| `AI_MODEL_FAST`           | no                 | `claude-haiku-5-5` for anthropic  | "Start here" and fuzzy dates. Falls back to the smart model for `openai`        |
| `AI_DAILY_CAP`            | no                 | `200`                             | Model calls per user per day                                                    |
| `WHISPER_MODEL`           | no                 |                                   | Turns on voice transcription, e.g. `whisper-1`                                  |
| `WHISPER_BASE_URL`        | no                 | `OPENAI_BASE_URL`                 | Any OpenAI-compatible `/audio/transcriptions` endpoint                          |
| `WHISPER_API_KEY`         | no                 | `OPENAI_API_KEY`                  |                                                                                 |
| `VAPID_PUBLIC_KEY`        | for web push       |                                   | From `npx web-push generate-vapid-keys`. Reminders by push                      |
| `VAPID_PRIVATE_KEY`       | for web push       |                                   |                                                                                 |
| `VAPID_SUBJECT`           | no                 | `PUBLIC_URL`                      | `mailto:` or `https:` contact for push services                                 |
| `ANTHROPIC_API_KEY`       | with anthropic     |                                   |                                                                                 |
| `OPENAI_BASE_URL`         | no                 | `https://api.openai.com/v1`       | e.g. `http://ollama:11434/v1`                                                   |
| `OPENAI_API_KEY`          | no                 |                                   | Leave empty for a local Ollama                                                  |
| `TELEGRAM_MODE`           | no                 | `webhook` in production           | `polling` for local development                                                 |
| `LOG_LEVEL`               | no                 | `info`                            |                                                                                 |
| `WEB_PORT`                | no                 | `8080`                            | Host port of the web container                                                  |
| `WISP_IMAGE_PREFIX`       | no                 | `ghcr.io/amiralibg`               | Where to pull images from                                                       |
| `WISP_VERSION`            | no                 | `latest`                          | Image tag to run, e.g. `0.2.0`                                                  |

## Bot commands

| Command  |                                                                                 |
| -------- | ------------------------------------------------------------------------------- |
| `/now`   | The one thing, what's due now (Done, +1h), later today, how much is going quiet |
| `/start` | Welcome and timezone                                                            |
| `/help`  | How capture works                                                               |

Anything else you send lands in your Inbox. `@time` works, `remember:` goes to memory, messages within two minutes of each other become one note, and the reply has **Undo** and **Make it a task**.

## FAQ

**Does my data leave my server?** Only if you turn on AI. [docs/ai-providers.md](docs/ai-providers.md) lists exactly what is sent.

**Can my partner or team use the same instance?** Yes. Add their Telegram IDs to `ALLOWED_TELEGRAM_IDS`. Every user's canvas is separate.

**Does it work offline?** Yes, in the browser: the canvas lives in IndexedDB and syncs with the server when you're back online.

**Do I need Redis?** No. Background jobs run on Postgres with pg-boss.

**How do I back up?** `scripts/backup.sh` saves the database and the images. See [docs/backups.md](docs/backups.md).

**How do I get my data out?** Settings → Export everything gives you a JSON file.

## Docs

- [Canvas plan](docs/canvas-plan.md) and [build log](docs/canvas-log.md)
- [Architecture](docs/architecture.md)
- [Telegram features](docs/telegram.md)
- [AI providers and privacy](docs/ai-providers.md)
- [Deployment: Dokploy, plain Compose, Caddy](docs/deployment.md)
- [Backups and restore](docs/backups.md)
- [Design decisions](docs/decisions.md)
- [Contributing](CONTRIBUTING.md)

## License

[MIT](LICENSE)
