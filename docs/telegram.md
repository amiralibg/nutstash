# Telegram

Telegram is optional. With `TELEGRAM_BOT_TOKEN` set, the bot is a way to capture and a pocket brief; everything else happens on the canvas. Checked against the Bot API changelog up to 10.5 (November 2026).

| Feature                               | Where                                                                          |
| ------------------------------------- | ------------------------------------------------------------------------------ |
| Command menu (`setMyCommands`)        | `/now`, `/start`, `/help`, registered on every start                           |
| Menu button                           | The command list. The Mini App is gone; replies link to the canvas             |
| Inline keyboards                      | Capture reply (Undo, Make it a note / task, Open the canvas), `/now`, timezone |
| Forwarded messages (`forward_origin`) | Captured with a `t.me` link back for channel posts                             |
| Photos, voice notes                   | Stored as image and voice items on the canvas                                  |
| Webhook with secret token             | `setWebhook(secret_token)`, checked on every request                           |
| Login Widget                          | Web sign-in with Telegram, next to email sign-in                               |

## What a capture does

Every message lands in the `# Inbox` loop on your canvas, newest on top. Text arrives as a task: its first line gets `[ ]`, the rest stays as plain lines under it. `remember:` lines go to memory. Messages within two minutes of each other join one block. A bare link becomes a link card with the page's title. The reply says where it landed and offers **Undo** and **Make it a note** (then **Make it a task** to flip back) for 24 hours.

## Not used

Mini App (dropped in v0.2.0: the canvas is a full web app and PWA), inline mode, business connections, payments.
