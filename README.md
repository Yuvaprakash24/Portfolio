# Portfolio

Source for [yuvaprakashsai.web.app](https://yuvaprakashsai.web.app/), a static site with no build step.

- `public/index.html`: all page content
- `public/style.css`: styles, light and dark
- `public/app.js`: the animations, the career trace, the skill search and the Ctrl K menu
- `public/voice.js`, `public/voice-worklet.js`: the voice agent panel, loaded the first time someone opens it
- `public/resume.pdf`: the resume linked from the page
- `server/`: the voice agent's server (FastAPI and Socket.IO, relaying audio to the Gemini Live API)

## Preview locally

```
python -m http.server 5520 --directory public
```

Then open http://localhost:5520.

## Deploy

```
npm install -g firebase-tools
firebase login
firebase deploy --only hosting
```

This deploys two Firebase Hosting sites in the `yuvaprakashsai-portfolio` project (see `firebase.json` and `.firebaserc`):

- `main` → https://yuvaprakashsai.web.app, the portfolio itself
- `legacy` → https://yuvaprakashsai-portfolio.web.app, the old address, which permanently redirects every path to the same path on the new address

## Voice agent

"Talk to me" opens a voice call with an AI version of me. The browser streams 16 kHz mic audio over Socket.IO to `server/`, which relays it to the Gemini Live API and streams the 24 kHz spoken reply back as it's generated, with live captions. The model answers only from `server/data/profile.json`, which goes into its instruction at the start of each call. Keep that file in step with the resume.

Guardrails in the server: only the allowed websites can connect, at most 4 calls at once, 5 minutes per call and 12 calls per visitor per hour (all set in `.env`). Audio and transcripts are relayed, never stored or logged.

Run it locally (from `server/`):

```
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env    # then add your GEMINI_API_KEY
uvicorn app.main:app --port 8000
```

On localhost the site uses http://127.0.0.1:8000 automatically (127.0.0.1 rather than localhost, so the browser doesn't attach your localhost cookies, which can get the connection refused with a 431 error). In production, the buttons stay hidden until the server's address is set in the `voice-server` meta tag in `public/index.html`. `server/Dockerfile` runs it on any host that supports WebSockets.

### Hosting

`render.yaml` deploys `server/` to Render's free plan (Singapore) as the `portfolio-voice` service. Create it in Render with New > Blueprint, pick this repo, and paste the Gemini key when Render asks for `GEMINI_API_KEY`. Pushes that change `server/` redeploy it automatically.

Free Render services sleep after 15 minutes without traffic and take about a minute to wake, so an uptime monitor (UptimeRobot or cron-job.org) requests `/health` every 5 minutes to keep it awake. That one service uses about 744 of the 750 free hours a month, so don't keep another free service awake in the same Render workspace.

