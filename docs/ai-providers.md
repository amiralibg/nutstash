# AI providers

AI is optional and off by default (`AI_PROVIDER=none`). Without it, capture hints, keyword rules and the classifier that learns from your corrections do the sorting, and "Too big" asks you for the steps.

## What AI does

| Feature           | When                                                        | Model call                                                                  |
| ----------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------- |
| Triage            | In the background after each capture, if the user has AI on | Area, project, a short title, a first step, an estimate, energy, a due date |
| Split suggestions | When you press "Too big"                                    | 3 to 5 small steps                                                          |

AI never picks your next task. The `/now` scoring is plain code.

AI only fills gaps. If you typed `#life ~10m` or tapped an area yourself, AI does not change it. The title you wrote stays; the AI's rewrite is stored as a suggestion.

## Exactly what is sent

For triage:

```text
Now: 2026-12-04 (Friday) 10:00, timezone Europe/Berlin
Areas: Inbox, Work, Life, Health, Admin
Projects: billing (Work), Travel (Life)

Captured text:
renew passport before the trip
```

For a split: the task's title, and its first step if you wrote one.

Never sent: other items, project notes, your name, your Telegram ID, your chat history.

Each user can turn AI off in Settings, and the server owner can turn it off for everyone with `AI_PROVIDER=none`.

## Anthropic (Claude)

```env
AI_PROVIDER=anthropic
ANTHROPIC_API_KEY=sk-ant-...
# AI_MODEL=claude-haiku-5-5   (default; cheap and fast for classification)
```

Calls use structured outputs, so replies always match the expected shape, at low effort. The system prompt is cached.

## OpenAI-compatible (OpenAI, OpenRouter, Groq, Ollama, LM Studio)

```env
AI_PROVIDER=openai
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_API_KEY=sk-...
AI_MODEL=gpt-5-mini
```

A local Ollama on the same Docker network:

```env
AI_PROVIDER=openai
OPENAI_BASE_URL=http://ollama:11434/v1
AI_MODEL=qwen3:8b
```

The app asks for a JSON schema response. Small local models sometimes wrap JSON in a code fence; that is handled. A reply that doesn't match the schema is dropped and the item keeps its rule-based guess.

## Failures

A failed triage retries three times with backoff, then gives up quietly. The item is already saved and sorted by rules, so nothing is lost.
