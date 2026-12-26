<div align="center">

<img src="docs/banner.svg" alt="Krikbuzz Live: real-time cricket match centre" width="100%">

<br>

[![Open the live app](https://img.shields.io/badge/Open_the_live_app-d3086a?style=for-the-badge)](https://krikbuzz-live-m352.onrender.com)
[![Health check](https://img.shields.io/badge/Health_check-05805a?style=for-the-badge)](https://krikbuzz-live-m352.onrender.com/api/health)

![React](https://img.shields.io/badge/React-17105c?style=flat-square&logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-2b1d8f?style=flat-square&logo=typescript&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-05805a?style=flat-square&logo=nodedotjs&logoColor=white)
![WebSocket](https://img.shields.io/badge/WebSocket-6a3fe0?style=flat-square)
![Postgres](https://img.shields.io/badge/Postgres-336791?style=flat-square&logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-b3261e?style=flat-square&logo=redis&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-ffb000?style=flat-square)

[Try it](#-try-it-in-two-minutes) &nbsp;|&nbsp; [Screens](#-screens) &nbsp;|&nbsp; [Features](#-what-i-built) &nbsp;|&nbsp; [Architecture](#-architecture) &nbsp;|&nbsp; [API](#-api) &nbsp;|&nbsp; [Tests](#-tests)

</div>

> [!NOTE]
> The free host sleeps when idle, so the first visit can take about a minute.

---

## 🏏 Try it in two minutes

<table>
<tr>
<th width="50%">🙋 As a fan</th>
<th width="50%">🛠️ As the admin</th>
</tr>
<tr>
<td valign="top">

1. Open the live app and tap **Join in**
2. Enter a name, email and password (6+ characters)
3. Tap **Create account**. No email verification

Already registered? Tap **Join in**, then **I already have an account**.

</td>
<td valign="top">

**Email:** `admin@krikbuzz.live`<br>
**Password:** `Kb-CyzdaLWUFyHq`

1. Tap **Join in**, then **I already have an account**
2. Log in to see **Match controls**
3. Bowl a dot, 1, four, six, wicket, wide or no ball

Roles are checked on the server. A fan calling the same API gets `403`.

</td>
</tr>
</table>

**Things to try**

| Try this | What you will see |
| --- | --- |
| 🎯 Pick **0-5**, **6-10** or **11+** for the next over | 10 points for the right range, 3 for the next one |
| 💬 Send a friendly message, then an abusive one | The first appears live, the second is blocked |
| 🤖 Ask "Who is the top scorer?" | An answer taken from the ball data |
| 🌧️ Ask "Will it rain?" | A polite refusal |
| 🔥 Tap an emoji | Everyone watching sees it |


## ✨ What I built

| Area | How it works |
| --- | --- |
| 🎮 **Live demo match** | My own simulator bowls a ball every 2 seconds and loops forever |
| 📊 **Correct scorecard** | Every ball has a sequence number. One set of cricket rules drives score, predictions and answers |
| ⚡ **Realtime** | WebSocket fan-out. After a reconnect, missed balls replay in order before live ones |
| 🔐 **Accounts and roles** | Hashed passwords, signed tokens, fan and admin roles on the server, login rate limit |
| 🎯 **Predictions** | Locked when the over starts, one pick per fan per over, live leaderboard |
| 💬 **Fan chat** | 5 messages per 10 seconds, English and Hinglish word list plus AI moderation |
| 🧠 **AI** | Ball commentary, answers that never invent a number, innings summary with 3 highlights |
| 📈 **Scaling** | Redis pub/sub keeps two server instances in sync |

## 🏆 Bonus features

| 🔔 Wicket alerts | 📲 Installable app | 🎙️ Voice questions |
| :---: | :---: | :---: |
| Push notifications, switched on with the bell icon | A PWA that shows the last scorecard offline | Tap the mic on the Ask tab, in supported browsers |

## ➕ Extra features I added

- 🔥 Live crowd reactions
- 🕹️ Admin match controls inside the app
- 🎆 Full-scoreboard animation for a four, six or wicket
- 📉 Run race and runs-per-over charts
- 📌 Compact scoreboard on other tabs and a mini score while scrolling
- 🔄 "Caught up on missed balls" notice after a reconnect
- 🔗 Share score button
- ❓ More Ask questions: best economy, best strike rate, dot balls

---

## 🧩 Architecture

```mermaid
flowchart LR
  W[📱 React app] -- REST --> A[Express API]
  W -- WebSocket --> H[WebSocket hub]
  S[Ball simulator] --> R[Cricket rules] --> DB[(Postgres)]
  S --> P{{Redis pub/sub}} --> H
  A --> DB
  S -. async .-> L[🧠 LLM]
  A -. moderation and question routing .-> L
```

| Part | Choice |
| --- | --- |
| Frontend (`frontend/`) | React, TypeScript, Vite, service worker |
| Backend (`backend/`) | Node, Express, TypeScript, `ws` |
| Storage | Postgres (embedded PGlite for local use) |
| Scale-out | Redis pub/sub |
| AI | Gemini, Groq or OpenRouter |
| Hosting | Docker on Render |

## 🔌 API

<details>
<summary><b>Show all endpoints</b></summary>
<br>

| Method and path | Auth |
| --- | --- |
| `GET /api/health` | none |
| `POST /api/auth/signup`, `POST /api/auth/login` | none |
| `GET /api/matches`, `GET /api/matches/:id/balls?since=<seq>` | none |
| `POST /api/matches/:id/predictions` `{innings, over, bucket}` | fan |
| `GET /api/matches/:id/leaderboard` | none |
| `POST /api/matches/:id/chat` `{text}` | fan |
| `POST /api/matches/:id/ask` `{question}` | fan |
| `POST /api/matches/:id/react` `{reaction}` | fan |
| `POST /api/matches/:id/simulate` | admin |
| `WS /ws?matchId=demo&since=<seq>` | none |

Overs are numbered from 1.

</details>

