# Deployment

Three ways to run it. All of them use the same `docker-compose.yml` and the same images.

Before any of them: create the bot, set `/setdomain`, and fill in `.env` as in the [README quickstart](../README.md#quickstart-5-minutes).

## Dokploy

1. In Dokploy, create a **Compose** application from this repository (or paste `docker-compose.yml`).
2. Under **Environment**, paste your `.env` values.
3. Under **Domains**, add your domain for the `web` service on port `8080`, with HTTPS.
4. Deploy.

The `migrate` service runs first and exits. `api` and `worker` start after it. When `api` is up it registers the webhook at `https://<domain>/api/telegram/webhook/<secret>`.

To pin a version instead of `latest`, set `WISP_VERSION=0.1.0`. To try the canvas before v0.2.0, set `WISP_VERSION=next`: every pre-release tag (`v0.2.0-alpha.N`) publishes there.

Upgrading to v0.2.0 (the canvas): on the first start the API lays out every user's tasks, areas, projects and notes on their canvas, once. The old tables stay untouched and read-only for one release, so a backup taken before the upgrade is still a full v0.1 backup. New things to set: a `blobs-data` volume is created for canvas images (back it up, `scripts/backup.sh` does), and you can add `OWNER_EMAIL` + `OWNER_PASSWORD_HASH` to sign in without Telegram. The Mini App menu button is replaced by the command list.

Upgrading from Nutstash (v0.1.x): the images are now `wisp-api` and `wisp-web`, and the variables are `WISP_IMAGE_PREFIX` and `WISP_VERSION` (the old `NUTSTASH_*` names still work for now). The Postgres role and database keep their old `nutstash` names, so your data stays put. With plain Compose, the project name changed from `nutstash` to `wisp`, which would start an empty database volume; add `COMPOSE_PROJECT_NAME=nutstash` to `.env` to keep using the old one. Dokploy sets its own project name, so nothing changes there.

## Plain Compose behind your own proxy

```bash
docker compose up -d
```

The web container listens on `${WEB_PORT:-8080}`. Point your existing proxy (Traefik, nginx, Caddy) at it with HTTPS.

## Plain Compose with Caddy

For a server with nothing else on ports 80 and 443:

```bash
CADDY_DOMAIN=wisp.example.com docker compose --profile caddy up -d
```

Caddy gets a certificate from Let's Encrypt automatically. Set `PUBLIC_URL=https://wisp.example.com` in `.env` too.

## Updating

```bash
docker compose pull
docker compose up -d
```

Migrations run on every start and skip what is already applied. Take a backup first ([backups.md](backups.md)).

## Checks after deploying

```bash
curl https://<domain>/api/health          # {"status":"ok"}
docker compose ps                         # api, web, postgres healthy; migrate exited 0
docker compose logs api | grep webhook    # "telegram webhook registered"
```

Then send `/start` to the bot.

## Troubleshooting

| Symptom                                      | Likely cause                                                                                  |
| -------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Container exits with "Invalid configuration" | The message lists every bad variable. Fix `.env` and start again                              |
| Bot doesn't answer                           | `PUBLIC_URL` doesn't match the domain, or the proxy doesn't forward `/api/telegram/webhook/*` |
| Login button says "Bot domain invalid"       | Run `/setdomain` in @BotFather with the same domain                                           |
| Mini App opens a blank page                  | The menu button points at `PUBLIC_URL`; check it loads in a browser                           |
| 502 from the proxy                           | `web` isn't healthy yet, or the proxy points at the wrong port (it's 8080)                    |
