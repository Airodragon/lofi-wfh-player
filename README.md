# Lo-Fi WFH — Shared Radio

A full-screen lo-fi focus player with **shared radio** — visitors open the site and listen immediately. No Spotify Connect required. Song requests are vote-weighted and play in order of popularity.

Playback supports **two independent rooms** — pick on open:

| Room | Playback | VPN | Premium |
|------|----------|-----|---------|
| **Spotify** | Web Playback SDK (best quality) | Turn VPN **off** | Owner needs Premium |
| **YouTube** | YouTube IFrame (free) | Works with VPN | No |

Each room has its own queue, now-playing track, and online count. Search still uses Spotify metadata on the server.

## Features

- Two rooms — Spotify or YouTube playback
- Shared radio per room — everyone in a room hears the same track
- No visitor login — tap once to start audio (browser autoplay policy)
- Request songs — search Spotify, vote to bump tracks up the queue
- Live online count in the top bar
- Video/photo backgrounds with low-power mode
- **Switch room** anytime from the top bar

## Owner setup (one time)

### 1. Spotify Developer app

1. Create app at [Spotify Developer Dashboard](https://developer.spotify.com/dashboard)
2. Add Redirect URIs:
   - `http://127.0.0.1:8888/callback` (for auth script)
3. Copy **Client ID** and **Client Secret**

**Spotify Premium is required** for Web Playback SDK.

### 2. Configure `.env`

```bash
cp .env.example .env
```

```env
SPOTIFY_CLIENT_ID=your_client_id
SPOTIFY_CLIENT_SECRET=your_client_secret
SPOTIFY_PLAYLIST_ID=your_lofi_playlist_id
SPOTIFY_REFRESH_TOKEN=          # filled by auth script
PORT=3001
```

### 3. Authorize once

```bash
npm install
npm run auth:spotify
```

This opens Spotify login once and saves `SPOTIFY_REFRESH_TOKEN` to `.env`.

### 4. Run

```bash
npm run dev
```

Opens:
- Frontend: [http://127.0.0.1:5173](http://127.0.0.1:5173)
- Backend: [http://127.0.0.1:3001](http://127.0.0.1:3001)

## Visitor experience

1. Open the site and **choose a room** (Spotify or YouTube)
2. Tap **"Tap to start listening"** once
3. Click **Request** to search and add songs
4. Vote on queued tracks to bump them up
5. Use **Switch room** in the top bar to change rooms

No credentials, no Spotify Connect.

**Spotify room:** disable VPN before entering if your network blocks Spotify.

**YouTube room:** free playback; occasional ads; some tracks may not match perfectly.

## Background scenes

Drop videos into `assets/videos/` and photos into `assets/image/`. Similar filenames auto-pair for low-power mode.

## Keyboard shortcuts

| Key | Action |
|-----|--------|
| `Space` / `→` | Vote to skip |
| `F` | Full screen |

## Architecture

- **Frontend** (Vite + React): room picker, Spotify or YouTube player, WebSocket client
- **Backend** (Express + SQLite): per-room queue, votes, Spotify API, YouTube resolution
- **Spotify room**: server controls queue; browser tab is the Spotify Connect device
- **YouTube room**: server resolves YouTube video IDs; browser plays via hidden IFrame

## Security

The API uses **signed session tokens** (no user accounts). Visitors complete a one-time Cloudflare Turnstile check, then receive a token valid for 7 days.

| Protection | What it stops |
|------------|---------------|
| Signed session tokens | Network-tab replay with fake UUIDs |
| WebSocket proof-of-presence | Skip/vote/request without an active tab |
| IP rate limits | Session farming and queue flooding |
| Locked `/api/token` | Stealing the Spotify access token |
| Turnstile on session mint | Automated bot abuse |

### Required for production

```env
# Backend (Railway)
SESSION_SECRET=           # openssl rand -hex 32
TURNSTILE_SECRET_KEY=     # Cloudflare Turnstile secret

# Frontend (Vercel)
VITE_TURNSTILE_SITE_KEY=  # Cloudflare Turnstile site key
```

Create a Turnstile widget at [Cloudflare Dashboard](https://dash.cloudflare.com/) → Turnstile. Add your Vercel domain to allowed hostnames.

In local dev, Turnstile is skipped when keys are unset.

## Deploy (Vercel + Railway)

**Vercel alone won't work** — this app needs a always-on Node server with WebSockets and SQLite. Use:

| Part | Platform | Why |
|------|----------|-----|
| Frontend | **Vercel** | Static React app |
| Backend | **Railway** | Express + WebSockets + SQLite |

> **Note:** Background videos are ~65MB total. If Vercel rejects the deploy (size limit), host videos on a CDN or deploy everything on Railway only.

### 1. Deploy backend on Railway

1. Push this repo to GitHub
2. Create a project at [railway.app](https://railway.app) → **Deploy from GitHub**
3. Add environment variables:

```env
SPOTIFY_CLIENT_ID=
SPOTIFY_CLIENT_SECRET=
SPOTIFY_REFRESH_TOKEN=
SPOTIFY_PLAYLIST_ID=
NODE_ENV=production
SESSION_SECRET=
TURNSTILE_SECRET_KEY=
ALLOWED_ORIGINS=https://your-app.vercel.app
```

4. Generate a public domain in Railway (e.g. `https://lofi-wfh-production.up.railway.app`)
5. Confirm health check: `https://your-railway-url/api/health`

Run `npm run auth:spotify` locally first to get `SPOTIFY_REFRESH_TOKEN`, then paste it into Railway.

**Optional:** Add a [Railway volume](https://docs.railway.app/guides/volumes) mounted at `/app/data` so the queue DB survives redeploys.

### 2. Deploy frontend on Vercel

1. Import the same GitHub repo at [vercel.com](https://vercel.com)
2. Framework preset: **Vite**
3. Add environment variables:

```env
VITE_API_URL=https://your-railway-url.up.railway.app
VITE_SITE_URL=https://your-app.vercel.app
VITE_TURNSTILE_SITE_KEY=
```

`VITE_SITE_URL` powers canonical URLs, Open Graph tags, `sitemap.xml`, and `robots.txt`. Set it to your exact Vercel production URL after the first deploy.

4. Deploy

`vercel.json` is already configured for SPA routing.

### 3. Update Spotify Dashboard

No redirect URI changes needed for visitors — playback uses your server refresh token.

### 4. Update Railway CORS

After Vercel gives you a URL, set Railway's `ALLOWED_ORIGINS` to your exact Vercel URL (comma-separated if you have preview domains too):

```env
ALLOWED_ORIGINS=https://lofi-wfh.vercel.app,https://lofi-wfh-username.vercel.app
```

Redeploy Railway after updating.

## Troubleshooting

| Issue | Fix |
|-------|-----|
| "Radio server offline" | Run `npm run dev` (starts both client + server) |
| No music after tap (Spotify room) | Turn off VPN; confirm Premium; re-run `npm run auth:spotify` |
| No music after tap (YouTube room) | Check if YouTube is blocked; try skip or another song |
| "No YouTube match" | Track not on YouTube — skip or request another song |
| VPN blocks Spotify | Use **YouTube room** instead |
| Search fails | Verify `SPOTIFY_REFRESH_TOKEN` in `.env` |
| "Premium required" | Web Playback SDK needs a Spotify Premium account |
| Multiple tabs fighting | Only one browser tab should be the active player |

## Background Scenes

See scene picker in the top bar. Toggle **Low power** for still images instead of video.
