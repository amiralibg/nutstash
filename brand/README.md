# Brand

The mark is a small flame with a bright heart: the will-o'-the-wisp, a light that holds what matters to you. Periwinkle rising to near white, a white core, on a near-black tile with a faint glow. The wordmark is **wisp**, lowercase, in Geist.

At 32px and below the flame loses its blur and the heart gets bigger, so it stays a flame and not a smudge. The menu bar and tray use a one-colour silhouette with the heart cut out.

_(December 2026: replaced the earlier freehand stroke, which read as a "9" and fell apart small. The two runners-up were a glowing orb with an orbit, the hub, and a flame with a curled tip.)_

| Colour     | Hex       | Used for                          |
| ---------- | --------- | --------------------------------- |
| Black      | `#000`    | Canvas                            |
| Night      | `#0a0b17` | Icon tile (with a `#1c1f42` glow) |
| Periwinkle | `#8d9aff` | The mark, the accent              |
| Deep       | `#4f5cf0` | Base of the flame                 |
| Ink        | `#f2f2f5` | Wordmark on dark                  |

## Sources

| File                 | What it is                                  |
| -------------------- | ------------------------------------------- |
| `src/mark.svg`       | The flame with its glow, for large sizes    |
| `src/mark-small.svg` | No blur, a bigger heart: favicon, 16–32px   |
| `src/mark-mono.svg`  | One colour (`currentColor`): menu bar, tray |
| `export.mjs`         | Builds every asset below from the three     |

## Export

```sh
pnpm --filter @wisp/web exec playwright install chromium   # once
pnpm brand
```

| Output                                   | For                                           |
| ---------------------------------------- | --------------------------------------------- |
| `apps/web/public/favicon.svg`, `.ico`    | Browser tab (small mark)                      |
| `apps/web/public/icon-192/512.png`       | PWA icons                                     |
| `apps/web/public/icon-maskable-512.png`  | Android adaptive icon                         |
| `apps/web/public/apple-touch-icon.png`   | iOS home screen                               |
| `apps/web/public/og-image.png`           | Link previews                                 |
| `out/macos/icon.icns`                    | macOS app (Big Sur grid, no shadow)           |
| `out/windows/icon.ico`                   | Windows app (16–256)                          |
| `out/linux/*.png`                        | Linux app (32–1024)                           |
| `out/menubar/iconTemplate(@2x).png`      | macOS menu bar template (the system tints it) |
| `out/tray/tray-{light,dark}-{16,32}.png` | Windows and Linux tray                        |
| `out/bot-avatar.png`                     | Telegram profile photo (640×640, circle-safe) |
| `out/bot-description.png`                | Telegram "What can this bot do?" (640×360)    |
| `out/github-social.png`                  | GitHub social preview (1280×640)              |
| `out/readme-header.png`                  | README header                                 |
| `out/wordmark(-light).png`               | Wordmark on dark and on light                 |

ICO and ICNS are assembled by the script itself; no extra tools needed.

## Set them by hand

- **Telegram**, in [@BotFather](https://t.me/BotFather):
  - `/setname` → your bot → `Wisp`
  - `/setuserpic` → send `out/bot-avatar.png` **as a photo** (not as a file)
  - `/mybots` → your bot → Edit Bot → Edit Description Picture → send `out/bot-description.png`
  - `/setdescription` → `Send me anything: a thought, a link, a photo, a voice note. It lands on your Wisp canvas as a task (tap "Make it a note" if it isn't one). /now shows what needs you.`
  - `/setabouttext` → `Your mind, held for you. Everything you send lands on your Wisp canvas.`
  - A new username means a new bot (`/newbot`); a bot's username can't be changed. With a new token, update `TELEGRAM_BOT_TOKEN`, run `/setdomain` for the web login, and restart. The webhook and commands register themselves.
- **GitHub:** Settings → General → Social preview → upload `out/github-social.png`.
