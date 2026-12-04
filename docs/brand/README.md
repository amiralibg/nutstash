# Brand

The mark is an acorn: amber cap, cream nut, on the warm ink of the dark theme. Colours come from the app's tokens in `apps/web/src/styles.css`.

| Colour | Hex       | Used for                  |
| ------ | --------- | ------------------------- |
| Ink    | `#26221c` | Icon background, wordmark |
| Amber  | `#eba443` | Cap and stem              |
| Canvas | `#f7f3ec` | Nut, banner background    |

## Files

| File                  | What it is                                                       |
| --------------------- | ---------------------------------------------------------------- |
| `icon.svg`            | App icon with rounded corners (favicon, manifest icons)          |
| `icon-square.svg`     | Full-bleed square, for places that crop it themselves            |
| `icon-maskable.svg`   | Full-bleed with extra margin, for Android adaptive icons         |
| `acorn.svg`           | The mark alone, no background                                    |
| `bot-avatar.png`      | 640×640 Telegram profile photo                                   |
| `bot-description.png` | 640×360 picture shown in an empty chat ("What can this bot do?") |

The web icons, the manifest icons and `og-image.png` live in `apps/web/public`.

## Regenerate the PNGs

After changing an SVG:

```sh
pnpm --filter @nutstash/web brand
cd apps/web/public && magick favicon-32.png -define icon:auto-resize=32,16 favicon.ico && rm favicon-32.png
```

## Set them on your bot

In [@BotFather](https://t.me/BotFather):

1. `/setuserpic`, pick your bot, send `bot-avatar.png` **as a photo** (not as a file).
2. `/mybots` → your bot → **Edit Bot** → **Edit Description Picture**, send `bot-description.png`.
3. Optional: `/setdescription` with "Throw thoughts at it. Get back one thing to do." so the text under the picture matches.
