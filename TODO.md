# TODO

Design decisions: [docs/decisions.md](docs/decisions.md).

## Phase 1: MVP (current)

- [x] 1. Monorepo scaffold, Hono API with `/health`, Docker Compose skeleton
- [x] 2. DB schema, Drizzle migrations, `migrate` service, area seed
- [x] 3. Bot: text capture → item saved → confirmation with area/project buttons and Undo
- [ ] 4. Bot: forwarded messages with a link back to the source
- [ ] 5. Triage: capture hints, chrono-node dates, keyword rules and correction learning
- [ ] 6. Triage: AI provider interface (Anthropic, OpenAI-compatible, none) as a pg-boss job
- [ ] 7. `/now` with scoring and Done / Skip / Too big / Snooze buttons
- [ ] 8. `/today` and `/plan`
- [ ] 9. Worker: morning brief and evening shutdown on each user's schedule
- [ ] 10. Web: Telegram login (widget and `initData`), session cookie, Now view
- [ ] 11. Web: Inbox triage with keyboard shortcuts
- [ ] 12. Web: Projects and Settings
- [ ] 13. Mini App polish: theme, safe areas, buttons, haptics, fullscreen, home-screen shortcut
- [ ] 14. CI: lint, typecheck, test; multi-arch images to GHCR on tags
- [ ] 15. Docs: README, CONTRIBUTING, CODE_OF_CONDUCT, SECURITY, CHANGELOG, docs/*
- [ ] 16. `scripts/backup.sh` and restore steps
- [ ] 17. Deploy to the VPS with Dokploy, then use it for a week

## Later

- Remove the capture Undo button automatically after 60 s (needs the worker; for now a late press explains and drops the button)
- Phase 2 tables when their features land: focus_sessions, api_tokens

- Per-user AI keys stored encrypted (`ENCRYPTION_KEY`)
- Evening shutdown: "pick tomorrow's first thing"
- Everything in Phase 2 and Phase 3 of the original brief
