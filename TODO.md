# TODO

Design decisions: [docs/decisions.md](docs/decisions.md).

## Phase 1: MVP (deployed, in daily use)

- [x] 1. Monorepo scaffold, Hono API with `/health`, Docker Compose skeleton
- [x] 2. DB schema, Drizzle migrations, `migrate` service, area seed
- [x] 3. Bot: text capture → item saved → confirmation with area/project buttons and Undo
- [x] 4. Bot: forwarded messages with a link back to the source
- [x] 5. Triage: capture hints, chrono-node dates, keyword rules and correction learning
- [x] 6. Triage: AI provider interface (Anthropic, OpenAI-compatible, none) as a pg-boss job
- [x] 7. `/now` with scoring and Done / Skip / Too big / Snooze buttons
- [x] 8. `/today` and `/plan`
- [x] 9. Worker: morning brief and evening shutdown on each user's schedule
- [x] 10. Web: Telegram login (widget and `initData`), session cookie, Now view
- [x] 11. Web: Inbox triage with keyboard shortcuts
- [x] 12. Web: Projects and Settings
- [x] 13. Mini App polish: theme, safe areas, buttons, haptics, fullscreen, home-screen shortcut
- [x] 14. CI: lint, typecheck, test; multi-arch images to GHCR on tags
- [x] 15. Docs: README, CONTRIBUTING, CODE_OF_CONDUCT, SECURITY, CHANGELOG, docs/*
- [x] 16. `scripts/backup.sh` and restore steps
- [x] 17. Deploy to the VPS with Dokploy (2026-12-05)
- [ ] 18. Use it daily for a week, then plan Phase 2

## Later

- OpenAPI docs page for the REST API (for the CLI and contributors)
- Phase 2 tables when their features land: focus_sessions, api_tokens

- Per-user AI keys stored encrypted (`ENCRYPTION_KEY`)
- Evening shutdown: "pick tomorrow's first thing"
- Everything in Phase 2 and Phase 3 of the original brief
