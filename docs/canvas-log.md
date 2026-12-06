# Canvas log

One entry per phase of the [canvas plan](canvas-plan.md): how to demo it, benchmark numbers for engine changes, and open questions. Newest at the bottom.

## Phase 0: rename to Wisp (in progress)

**Done** (PR "chore: rename Nutstash to Wisp"):

- Packages are `@wisp/*`; the root package is `wisp`.
- Images are `wisp-api` and `wisp-web`. The compose file reads `WISP_IMAGE_PREFIX` / `WISP_VERSION`, falling back to the old `NUTSTASH_*` names so a running Dokploy setup keeps resolving.
- Pre-release tags (`v0.2.0-alpha.N`) publish `:next`, never `:latest`. This is how each phase gets deployed before v0.2.0.
- UI, bot strings, menu button, manifest, page title, export file name (`wisp-export-*`, format id `wisp-export`), backup file names, docs and README say Wisp. The wordmark in the side nav is `wisp`.
- Kept on purpose: the Postgres role and database default to `nutstash`, so existing volumes keep working. The compose project name is now `wisp`; plain-Compose installs set `COMPOSE_PROJECT_NAME=nutstash` (see `docs/deployment.md`).
- Plan sections 2 and 4 re-checked against `main` after #19 to #27 and corrected.
- `docs/canvas-prototype.html` is in `.prettierignore`: `main` was failing `format:check` after #28 because of it.

**Demo:** open the web app: the tab title, the manifest name and the side-nav wordmark say Wisp. `/help` in the bot says "How to use Wisp".

**Manual steps for the owner:**

1. Rename the GitHub repo `amiralibg/nutstash` → `amiralibg/wisp` (Settings → General). GitHub redirects the old URLs; then run `git remote set-url origin git@github.com:amiralibg/wisp.git` in local clones.
2. In @BotFather: `/setname` → "Wisp". Keep the username.
3. In Dokploy: if the env sets `NUTSTASH_VERSION` or `NUTSTASH_IMAGE_PREFIX`, rename them to `WISP_*` (the old names keep working for now). To follow the canvas phases, set `WISP_VERSION=next`.
4. Final v0.1.x under the old image names: from the `v0.1.0` tag, cut a `release/0.1` branch whose API logs, at startup, "Nutstash is now Wisp: switch to ghcr.io/amiralibg/wisp-api and wisp-web", keep the old `nutstash-*` image names in `release.yml` there, and tag `v0.1.1`. Then add a note to the old GHCR package pages.

**Open questions:** none yet. Brand mark options are waiting for a pick (below, once shown).
