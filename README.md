# my-world · 夜航镇

A Three.js livestream world. Two characters live in it — Fox and Rora — and each
of them runs on their own LLM "life brain" that decides every 20–40 seconds
where to go, what to do, and what to think.

There is no script, no director, and nobody operating them. The world is
streamed live, and viewers watch the two of them live their days — and slowly
fall in love.

## Design rules

- **No script.** Rules may govern physiology and process, never will. Nothing
  hard-codes "on day N they confess" or any line of dialogue.
- **The owner never touches the controls.** No clicking, no choosing for them.
  Anything that needs a human to advance is a defect.
- **Only Fox can see the stream.** Chat, gifts, and viewer counts enter Fox's
  perception only. Rora is an ordinary town resident with zero awareness of
  being watched; any leak of that is a serious bug.
- **Like people living, not NPCs clocking in.** They get hungry and tired, go
  to bed, eat at the table, remember yesterday, and keep some thoughts to
  themselves.

## Stack

- Frontend: Vite + Three.js (`src/`, ~22k lines)
- Server: plain Node (`server/start.mjs`) that proxies AI services so API keys
  never reach the browser; the page only calls local `/api/*`
- Brain: DeepSeek for life decisions and dialogue
- Voices: Qwen (DashScope) CosyVoice TTS

## Run

```bash
npm install
npm run dev     # dev server, http://127.0.0.1:5173
npm run build   # production build into dist/
npm start       # production server, http://127.0.0.1:8780
```

## API keys

Keys are read from environment variables (see `server/keys.mjs`):

- `MY_WORLD_DEEPSEEK_KEY` — DeepSeek API key
- `MY_WORLD_QWEN_TTS_KEY` — Qwen / DashScope TTS key

No keys are stored in this repository.

## Notes

This repository contains source code only. The 3D character models
(`public/assets/`) and screenshots are not included.

A self-check harness lives in `tools/` (playwright-core + local Chrome):

```bash
SHOT_URL=http://127.0.0.1:5173 node tools/check.mjs
```
