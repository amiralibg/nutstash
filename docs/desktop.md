# Desktop app

Wisp for macOS, Windows and Linux, built with Tauri v2. It is the same canvas as the web app, plus quick capture from anywhere and a menu bar (tray) icon.

## Install

Download the build for your system from the [GitHub releases](https://github.com/amiralibg/wisp/releases): `.dmg` for macOS (Apple Silicon or Intel), `.msi` or `.exe` for Windows, `.AppImage`, `.deb` or `.rpm` for Linux.

The builds are not signed, so the first launch needs one extra step:

- **macOS**: right-click Wisp in Applications → Open → Open. Or run `xattr -dr com.apple.quarantine /Applications/Wisp.app`.
- **Windows**: SmartScreen says "Windows protected your PC". Click More info → Run anyway.
- **Linux**: `chmod +x Wisp*.AppImage`, then run it.

## Connect it to your server

1. Open Wisp. It asks for your server's address, e.g. `https://wisp.example.com`.
2. In a browser where you're signed in, open Settings → Devices → Add a device. A code appears for 10 minutes.
3. Type the code into the desktop app and press Connect.

The app gets its own device token, stored in the system keychain (Keychain on macOS, Credential Manager on Windows, the Secret Service on Linux). Remove the device in Settings → Devices to sign it out.

## Quick capture

Press **⌃⌥Space** (macOS) or **Ctrl+Alt+Space** (Windows, Linux) anywhere. Type, press Enter: it lands in the `# Inbox` loop like a message to the bot, so `@3pm` makes a task and `remember:` goes to memory. Shift+Enter adds a line, Esc closes. Without a connection, captures wait on the computer and go out when the server is reachable again.

After the first capture, Wisp asks once whether to open at login, so the hotkey always works. You can change that later in the menu bar menu (Open at login).

## Menu bar and tray

Closing the window keeps Wisp running in the menu bar (macOS) or the tray (Windows, Linux). The icon's menu has Open Wisp, Quick capture, Open at login and Quit. On macOS the menu bar shows today's one thing and how many things are due now; elsewhere that's in the tooltip.

## Offline

The canvas is kept on the computer (IndexedDB), so it opens and works without a connection. Changes sync when the server is reachable again.

## Build it yourself

You need Rust (stable), Node and pnpm, plus on Linux the WebKitGTK packages listed in `.github/workflows/desktop.yml`.

```sh
pnpm install
pnpm --filter @wisp/desktop app:dev     # against the web dev server on :5173
pnpm --filter @wisp/desktop app:build   # bundles in apps/desktop/src-tauri/target/release/bundle
```

CI builds all four targets on every `v*` tag and attaches them to the release.

## How it fits together

- `apps/desktop/src-tauri`: the shell. Windows, the tray, the global hotkey, autostart, the keychain. `src/lib.rs` has everything.
- `apps/web/src/desktop`: the web side. `bridge.ts` talks to the shell, `Connect.tsx` pairs, `Capture.tsx` is the capture window, `Chrome.tsx` is the title bar.
- The webview's origin is `tauri://localhost` (`http://tauri.localhost` on Windows). The API allows those origins through CORS, and the app sends `Authorization: Bearer <token>` instead of cookies.
- No visible title bar: the canvas runs under a transparent drag strip (52px on macOS under the native traffic lights, 48px elsewhere) that shows the one thing. Windows and Linux get small glass window controls at the top right.
