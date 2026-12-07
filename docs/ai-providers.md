# AI providers

AI is optional and off by default (`AI_PROVIDER=none`). Without it Wisp works the same: the brief, the notes beside items and the `@time` chips all come from plain rules.

## What AI does

| Feature            | When                                                                                                       | Model slot |
| ------------------ | ---------------------------------------------------------------------------------------------------------- | ---------- |
| AI brief           | When you open the canvas, at most every 30 minutes, if you turned **AI brief** on in Settings              | smart      |
| Notes beside items | Part of the AI brief: up to four short notes next to specific lines ("Moved 3 times. Smaller first step?") | smart      |
| Patterns           | Part of the AI brief: up to two things it notices across the canvas                                        | smart      |
| Start here         | When you ask for a first step on a task                                                                    | fast       |
| Fuzzy dates        | When an `@token` is neither one of the fixed forms nor something chrono-node can read                      | fast       |

AI adds to the rule-based brief; it never replaces the Now, Later today and Going quiet lists. Its notes sit beside items until you dismiss them, and a first step is written under a task only when you press **Start here**. The one change it makes by itself: a fuzzy `@token` gets a due time, and the words you typed stay as they were.

Three switches, all must be on:

1. The server has a provider (`AI_PROVIDER`).
2. **AI** is on for you in Settings (on by default once the server has a provider). Covers start here and fuzzy dates.
3. **AI brief** is on for you in Settings (off by default). Covers the brief, notes and patterns.

Each user gets at most `AI_DAILY_CAP` model calls per UTC day (200 by default). Past the cap, everything falls back to the rules until the next day.

## Exactly what is sent

**For the AI brief**, the canvas summary below. Item and line ids are replaced by short refs (`b1`, `b1.2`) and mapped back on the server.

```text
Now: 2026-12-07 (Monday) 09:30, timezone Europe/Berlin
Today's one thing: none

Memory:
- I'm sharp before noon
- remind me about water

Canvas:
[b1] in "Admin", untouched 2 d
  b1.1: [ ] call the bank @3pm (due 2026-12-07 15:00, moved 3×)
  b1.2: [x] pay rent
[b2], untouched 9 d
  b2.1: [ ] renew passport
```

That is: your memory lines, and for each text block its loop name, how many days since you last touched it, and its lines with their due time and how often you postponed them. At most the 120 most recently touched blocks, 40 lines each, 300 characters a line.

**For start here**: the task line and the other lines of its block.

**For a fuzzy date**: the text after `@`, the current local date and time, and your timezone.

**Never sent** to the model provider: images, voice audio (that goes only to the transcription endpoint, if you set one), link previews, your name, your email, your Telegram ID, the Let go archive, other users' data.

All calls are made by the server. The browser and the desktop app never talk to a model provider.

## Voice notes

With `WHISPER_MODEL` set, a voice note sent to the bot is transcribed and captured as text, so `@3pm`, `remember:` and task detection work as if you had typed it. The audio is sent to the transcription endpoint and not stored. Without it, or when transcription fails or the daily cap is reached, the note lands on the canvas as playable audio. Each transcription counts as one call against `AI_DAILY_CAP`. It works with any provider setting, including `AI_PROVIDER=none`.

```env
WHISPER_MODEL=whisper-1
# WHISPER_BASE_URL defaults to OPENAI_BASE_URL, WHISPER_API_KEY to OPENAI_API_KEY.
# A local faster-whisper or whisper.cpp server:
# WHISPER_BASE_URL=http://whisper:8000/v1
```

## Caching

Answers are kept in the `ai_cache` table: the latest brief (reused for 30 minutes), start-here steps and parsed dates (7 days, keyed by a hash of the input). The nightly job removes expired rows. Usage counts are in `ai_usage`.

## Anthropic (Claude)

```env
AI_PROVIDER=anthropic
ANTHROPIC_API_KEY=sk-ant-...
# AI_MODEL_SMART=claude-sonnet-5-5   (default)
# AI_MODEL_FAST=claude-haiku-5-5     (default)
```

Calls use structured outputs, so replies always match the expected shape. The brief runs at medium effort, the small lookups at low effort. System prompts are cached.

## OpenAI-compatible (OpenAI, OpenRouter, Groq, Ollama, LM Studio)

```env
AI_PROVIDER=openai
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_API_KEY=sk-...
AI_MODEL_SMART=gpt-5
AI_MODEL_FAST=gpt-5-mini
```

`AI_MODEL_SMART` is required; `AI_MODEL_FAST` falls back to it. A local Ollama on the same Docker network:

```env
AI_PROVIDER=openai
OPENAI_BASE_URL=http://ollama:11434/v1
AI_MODEL_SMART=qwen3:14b
AI_MODEL_FAST=qwen3:4b
```

The app asks for a JSON-schema response. Small local models sometimes wrap JSON in a code fence; that is handled. A reply that doesn't match the schema is dropped.

`AI_MODEL` from v0.1 still works: it fills both slots when they aren't set.

## Failures

A failed call is logged and counts against the cap. The canvas shows the rule-based brief, the task keeps no suggested step, and a fuzzy `@token` keeps its "?" chip so you can pick a time by hand.
