# Telegram features

Checked against the Bot API changelog up to 10.5 (November 2026).

## Used in Phase 1

| Feature                                                | Where                                                                                   |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| Command menu (`setMyCommands`)                         | Registered on every start                                                               |
| Menu button opening the Mini App (`setChatMenuButton`) | Registered on every start when `PUBLIC_URL` is set                                      |
| Inline keyboards                                       | Capture reply, task card, plan, snooze, timezone                                        |
| Forwarded messages (`forward_origin`)                  | Become items. Channel posts keep a `t.me` link back                                     |
| Webhook with secret token                              | `setWebhook(secret_token)`, checked on every request                                    |
| Mini App theme params                                  | Neutral colours follow Telegram's theme, live                                           |
| Header, background and bottom bar colours              | Set to the app's canvas                                                                 |
| BackButton                                             | On every screen except Now                                                              |
| BottomButton (MainButton)                              | Done on Now, "Start with #n" on Today                                                   |
| Haptic feedback                                        | Done, selections                                                                        |
| Fullscreen (`requestFullscreen`, 8.0)                  | Optional, in Settings                                                                   |
| Add to Home Screen (`addToHomeScreen`, 8.0)            | Offered in Settings when supported                                                      |
| Safe-area insets (8.0)                                 | Layout padding uses `--tg-safe-area-inset-*` and `--tg-content-safe-area-inset-*`       |
| CloudStorage                                           | UI preferences (fullscreen)                                                             |
| Login Widget                                           | Web login outside Telegram                                                              |
| `initData` validation                                  | Mini App login. HMAC-SHA256 with the `WebAppData` key, `auth_date` at most 24 hours old |

## Not supported, with the fallback

| Feature                      | Why                                                                                     | Fallback                                                          |
| ---------------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Checklists (`sendChecklist`) | Requires `business_connection_id`, so bots can only send them through business accounts | Split tasks are sub-items shown one at a time with inline buttons |

## Planned for Phase 2

| Feature                                     | Status in the API                                                       |
| ------------------------------------------- | ----------------------------------------------------------------------- |
| Topics in the private chat (one per area)   | Supported since 9.3/9.4; `setMySettings(has_topics_enabled)` since 10.5 |
| Streaming AI replies (`sendMessageDraft`)   | Open to all bots since 9.5                                              |
| Reactions as shortcuts (👍 done, 💤 snooze) | `message_reaction` updates, must be in `allowed_updates`                |
| Inline mode (`@bot buy milk`)               | Supported; can be switched on with `setMySettings`                      |
| Live-edited focus timer                     | `editMessageText`                                                       |
| Voice notes                                 | Transcription through a Whisper-compatible API                          |

## BotFather settings

- `/setdomain` → your domain. Needed for the Login Widget.
- The Mini App URL is set by the app through the menu button. You don't need `/newapp` unless you want a `t.me/<bot>/app` link.
