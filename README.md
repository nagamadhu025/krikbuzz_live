# Krikbuzz Live

A real-time cricket match centre: ball-by-ball scoring, over predictions, fan chat and questions answered from match data.
An always-live demo match (`demo`) is bowled by the built-in simulator, one ball every 2 seconds, looping forever.

![Desktop](docs/desktop.png)
<img src="docs/mobile.png" alt="Mobile screens" width="800" />

## Quick start

Needs Node 20 or newer. No database or API key is required.

```bash
# terminal 1
cd backend && cp -n .env.example .env && npm ci && npm run dev    # http://localhost:4000

# terminal 2
cd frontend && npm ci && npm run dev                              # http://localhost:5173
```

The admin account is `ADMIN_EMAIL` / `ADMIN_PASSWORD` from `backend/.env`. Set a password before first start if you copied the example.

**Windows PowerShell** (run one line at a time, in two terminals):

```powershell
# terminal 1
cd backend
if (!(Test-Path .env)) { Copy-Item .env.example .env }
npm ci
npm run dev

# terminal 2
cd frontend
npm ci
npm run dev
```

If scripts are disabled, use `npm.cmd` instead of `npm`.

**Turn on AI:** put one of `GEMINI_API_KEY`, `GROQ_API_KEY` or `OPENROUTER_API_KEY` in `backend/.env` and restart.

**PWA, offline and wicket alerts** need the production build:

```bash
cd frontend && npm run build
cd ../backend && npm run build && STATIC_DIR=../frontend/dist npm start   # http://localhost:4000
```

In PowerShell, from the project folder:

```powershell
cd frontend
npm run build
cd ../backend
npm run build
$env:STATIC_DIR="../frontend/dist"
npm start
```

**Scaled setup** (Postgres, Redis, two API instances behind nginx): copy `.env.example` to `.env` if it is missing, edit it, then `docker compose up --build` and open http://localhost:8080.

## Architecture

```mermaid
flowchart LR
  W[React PWA] -- REST --> A
  W -- WebSocket --> H
  subgraph API instance x N
    A[Express API]
    H[WebSocket hub]
    S[Ball simulator, one leader]
    R[Cricket rules reducer]
  end
  S --> R --> DB[(Postgres or PGlite)]
  S --> P{{Redis pub/sub}} --> H
  A --> DB
  S -. async, batched .-> L[LLM]
  A -. moderation, question routing .-> L
```

| Folder | Contents |
| --- | --- |
| `backend/src/engine` | Pure cricket rules (`state.ts`) and the simulator |
| `backend/src/ai` | LLM client, commentary, moderation, Ask, innings summary |
| `backend/src` | Routes, auth, predictions, WebSocket hub, bus, storage, push |
| `frontend/src` | Mobile-first React app, service worker in `public/sw.js` |

### Decisions worth knowing

- **One source of truth.** Every delivery is a row with a per-match `seq`. Scoreboard, predictions and Ask are all derived from those rows by one reducer, so they cannot disagree, and a restart resumes mid-over.
- **No lost balls on reconnect.** The hub registers a socket before reading history, buffers live messages during replay, then flushes anything newer. If Redis delivers out of order across instances, the gap is filled from storage.
- **The feed never waits for AI.** Each ball ships instantly with a rule-based line. LLM lines arrive later as `commentary` messages, batched to respect free-tier limits, and only while someone is watching. Lines containing a number that isn't in that ball are discarded.
- **Ask cannot invent numbers.** A rule router (with the LLM as fallback for unusual phrasing) only picks an intent. The answer is composed in code from stored balls. Predictions, weather, history and unknown players are refused.
- **Moderation fails safe.** An English and Hinglish word list runs first; the LLM then judges context. If the LLM is down, the list still applies.

## API

| Method and path | Auth | Notes |
| --- | --- | --- |
| `GET /api/health` | none | `{"status":"ok"}` |
| `POST /api/auth/signup`, `/login` | none | returns `{token, user}` |
| `GET /api/matches`, `/matches/:id` | none | list, or scorecard plus recent balls |
| `GET /api/matches/:id/balls?since=seq` | none | every ball after `seq` |
| `POST /api/matches/:id/predictions` | fan | `{innings, over, bucket}`; 409 if locked or repeated |
| `GET /api/matches/:id/leaderboard` | none | |
| `GET`, `POST /api/matches/:id/chat` | POST: fan | 429 over 5 per 10s, 422 if abusive |
| `POST /api/matches/:id/ask` | fan | `{question}` gives `{answer}` |
| `POST /api/matches/:id/simulate` | **admin** | `{count?: 1-30, outcome?: "six"\|"wicket"\|...}` |
| `POST /api/matches/:id/react` | fan | `{reaction: fire, clap, wow or heartbreak}` |
| `WS /ws?matchId=demo&since=seq` | none | replays missed balls, then live |

WebSocket message types: `ball`, `state`, `commentary`, `chat`, `summary`, `leaderboard`, `presence`, `caughtup`, `reaction`.

**Rules as implemented**

- `over` is 1-based: the first over of an innings is `1`.
- A prediction is accepted for any over that hasn't started; the app offers the next one. It scores 10 for the right bucket and 3 for a neighbouring bucket. Overs never bowled are voided.
- `seq` keeps increasing when the demo starts a new game.

## Evaluation map

| Area | What to look at |
| --- | --- |
| Auth and roles | scrypt hashes, signed tokens, role read from the database on every request, per-account login limit, security headers |
| Live feed and data model | `seq` per match, one reducer (`engine/state.ts`) for scorecard, predictions and Ask |
| Realtime | `hub.ts`: buffered then paged replay; 50-fan test and `test/load.mjs` |
| Predictions | locked at the first ball of the over, one per fan per over (database constraint), 10 / 3 scoring |
| Fan chat | 5 per 10s (shared across instances), word list plus LLM moderation |
| AI features | commentary checked against ball data, Ask composes numbers from storage only, innings summary |
| Engineering | contract, unit and AI tests, CI, this README, loading/empty/error states, keyboard and screen-reader support |
| Bonus | wicket push with confirmation, installable offline PWA, voice Ask |

Extras: live crowd reactions, admin match controls in the app, run race chart, sticky mini score, share score.

## Tests

```bash
cd backend
npm test
```

The tests cover the REST and WebSocket contract, 50 simultaneous fans, replay order, locking and scoring, 422/429, the AI paths against a stand-in LLM server, and 30,000 simulated balls against cricket invariants.

Check a running server, including a live link:

```bash
node test/load.mjs https://your-app.onrender.com
```

It connects 50 fans, drops and reconnects 10 of them, and fails on any missed ball or a spread over 1 second.
`test/scale.mjs` checks two live instances sharing Postgres and Redis.

**Not yet verified:** a real LLM provider key, the Docker images, a deployed link, and push and voice on a physical phone.

## Deploy

`render.yaml` and the root `Dockerfile` run API and web as one service with Postgres. In Render: New, Blueprint, pick the repo, then enter `ADMIN_PASSWORD` and an LLM key.
To host the frontend separately, set `VITE_API_URL` at build time and `CORS_ORIGIN` on the API.
Render's free web service sleeps after 15 idle minutes and takes about a minute to wake, so point an uptime monitor at `/api/health` while being evaluated.
Its free Postgres expires 30 days after creation.

After deploying: run the load test, ask a question, send an abusive chat message, turn on wicket alerts and install the app from your phone.

## Push to GitHub

Create an empty repository on GitHub, then from this folder:

```bash
git remote add origin https://github.com/<you>/krikbuzz-live.git
git push -u origin main
```

`.env` files are git-ignored. Never commit API keys.

## Model choices

Defaults are `gemini-3.1-flash-lite`, `openai/gpt-oss-20b` (Groq) and `openrouter/free`. Providers retire models often, so override with `LLM_MODEL` if one is rejected. With several keys set, the others act as fallbacks.
