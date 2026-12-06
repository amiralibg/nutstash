# Brand

The mark is a single freehand stroke that loops once and thins to nothing (**A**). At 32px and below it becomes a dot with a fading trail (**B**). Periwinkle on black; the wordmark is **wisp**, lowercase, in Geist.

| Colour     | Hex       | Used for                |
| ---------- | --------- | ----------------------- |
| Black      | `#000`    | Icon background, canvas |
| Periwinkle | `#8d9aff` | The mark, the accent    |
| Ink        | `#f2f2f5` | Wordmark on dark        |

## Sources

| File                 | What it is                                  |
| -------------------- | ------------------------------------------- |
| `src/mark.svg`       | Mark A, the large mark (`currentColor`)     |
| `src/mark-small.svg` | Mark B, for favicon, menu bar and tray      |
| `export.mjs`         | Builds every asset below from the two marks |

## Export

```sh
pnpm --filter @wisp/web exec playwright install chromium   # once
pnpm brand
```

| Output                                   | For                                           |
| ---------------------------------------- | --------------------------------------------- |
| `apps/web/public/favicon.svg`, `.ico`    | Browser tab (mark B)                          |
| `apps/web/public/icon-192/512.png`       | PWA icons                                     |
| `apps/web/public/icon-maskable-512.png`  | Android adaptive icon                         |
| `apps/web/public/apple-touch-icon.png`   | iOS home screen                               |
| `apps/web/public/og-image.png`           | Link previews                                 |
| `out/macos/icon.icns`                    | macOS app (Big Sur grid, no shadow)           |
| `out/windows/icon.ico`                   | Windows app (16–256)                          |
| `out/linux/*.png`                        | Linux app (32–1024)                           |
| `out/menubar/iconTemplate(@2x).png`      | macOS menu bar template (the system tints it) |
| `out/tray/tray-{light,dark}-{16,32}.png` | Windows and Linux tray                        |
| `out/bot-avatar.png`                     | Telegram profile photo (640×640)              |
| `out/github-social.png`                  | GitHub social preview (1280×640)              |
| `out/readme-header.png`                  | README header                                 |
| `out/wordmark(-light).png`               | Wordmark on dark and on light                 |

ICO and ICNS are assembled by the script itself; no extra tools needed.

## Set them by hand

- **Telegram:** in [@BotFather](https://t.me/BotFather), `/setuserpic` → your bot → send `out/bot-avatar.png` as a photo.
- **GitHub:** Settings → General → Social preview → upload `out/github-social.png`.
