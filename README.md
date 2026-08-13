# Lo-Fi WFH — Shared Radio

A full-screen lo-fi focus player with **shared radio** — visitors open the site and listen immediately. Song requests are vote-weighted and play in order of popularity.

**Default playback is YouTube.** The Spotify room is optional and off unless you enable it.

| Room | Playback | Notes |
|------|----------|-------|
| **YouTube** (default) | YouTube IFrame | Works with VPN; YouTube Premium does **not** unlock richer embed audio |
| **Spotify** (opt-in) | Web Playback SDK | Best quality; owner needs Premium; turn VPN **off** |

YouTube room search is **native YouTube** (what you pick is what plays). Spotify room search uses the Spotify API.

## Features

- Shared YouTube radio — everyone hears the same track in sync
- Optional Spotify room (env flag) with room picker + switch
- No visitor login — tap once to start audio (browser autoplay policy)
- Request songs — YouTube room searches YouTube (WYSIWYG); Spotify room searches Spotify; vote to bump tracks up the queue
- Vote to skip — majority of online listeners advances the track
- Community likes rotation — when the queue is empty, liked songs play in rotation; default track plays only when both are empty
- Chat with unread dot — 5-second cooldown; messages carry the current track context
- Presence panel — live listener list with avatars, sorted A–Z
- Room stats + Top Liked in the Leaderboard panel (trophy icon)
- Scene picker — lo-fi videos and artistic stills; Working From Home is the default
- Low-power mode — still images instead of video; auto-enabled on mobile, reduced-motion, and save-data
- Background videos load lazily — only the current scene downloads on first visit
- YouTube identity matching — community likes / autopilot still match Spotify metadata to YouTube; user requests in the YouTube room pick the video directly

## Owner setup (one time)

### 1. Spotify Developer app (for search / autopilot metadata)

1. Create app at [Spotify Developer Dashboard](https://developer.spotify.com/dashboard)
2. Add Redirect URIs:
   - `http://127.0.0.1:8888/callback` (for auth script)
3. Copy **Client ID** and **Client Secret**

**Spotify Premium is required** only if you enable the Spotify playback room (`SPOTIFY_ROOM_ENABLED=true`).

### 2. Configure `.env`

```bash
cp .env.example .env
```

```env
SPOTIFY_CLIENT_ID=your_client_id
SPOTIFY_CLIENT_SECRET=your_client_secret
SPOTIFY_PLAYLIST_ID=your_lofi_playlist_id
SPOTIFY_REFRESH_TOKEN=          # filled by auth script
SPOTIFY_ROOM_ENABLED=false      # set true to enable Spotify room (also set VITE_SPOTIFY_ROOM_ENABLED=true)
PORT=3001
YOUTUBE_API_KEY=                # optional; improves YouTube matching
YOUTUBE_DEFAULT_VIDEO_ID=XHjxj78AYc0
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

1. Open the site (YouTube room opens by default)
2. Tap **"Tap to join the live stream"** once
3. Click **Request** to search and add songs
4. Vote on queued tracks to bump them up

No credentials, no Spotify Connect.

**YouTube:** free IFrame playback. Occasional ads. Embeds cannot use YouTube Premium high-quality audio — the player requests the highest adaptive quality the IFrame API allows.

**Spotify room (if enabled):** disable VPN before entering if your network blocks Spotify.

### Re-enable Spotify room

Set both:

```env
# Backend
SPOTIFY_ROOM_ENABLED=true

# Frontend
VITE_SPOTIFY_ROOM_ENABLED=true
```

Then visitors see the room picker and **Switch room** in the top bar again.

## Background scenes

Drop videos into `assets/videos/` and photos into `assets/image/`. Similar filenames auto-pair for low-power mode.

## Keyboard shortcuts

| Key | Action |
|-----|--------|
| `Space` / `→` | Vote to skip |
| `F` | Full screen |

## Architecture

- **Frontend** (Vite + React): YouTube player by default; optional Spotify player + room picker
- **Backend** (Express + SQLite): queue, votes, Spotify API search, YouTube resolution
- **YouTube room**: server resolves YouTube video IDs; browser plays via off-screen IFrame (highres ABR)
- **Spotify room** (opt-in): server controls queue; browser tab is the Spotify Connect device

## Security

The API uses **signed session tokens** (no user accounts). Visitors complete a one-time Cloudflare Turnstile check, then receive a token valid for 7 days.

| Protection | What it stops |
|------------|---------------|
| Signed session tokens | Network-tab replay with fake UUIDs |
| WebSocket proof-of-presence | Skip/vote/request without an active tab |
| Session + IP rate limits | Session mint is IP-limited; authenticated actions are per-session (WiFi-safe) |
| Locked `/api/token` | Stealing the Spotify access token |
| Turnstile on session mint | Automated bot abuse |

### Required for production

```env
# Backend (Northflank)
SESSION_SECRET=           # openssl rand -hex 32
TURNSTILE_SECRET_KEY=     # Cloudflare Turnstile secret
TURSO_DATABASE_URL=       # libsql://… from Turso
TURSO_AUTH_TOKEN=

# Frontend (Vercel)
VITE_TURNSTILE_SITE_KEY=  # Cloudflare Turnstile site key
```

Create a Turnstile widget at [Cloudflare Dashboard](https://dash.cloudflare.com/) → Turnstile. Add your Vercel domain to allowed hostnames.

In local dev, Turnstile is skipped when keys are unset.

## Deploy (Vercel + Northflank + Turso)

**Vercel alone won't work** — this app needs an always-on Node server with WebSockets. Persistence lives in Turso so redeploys never wipe likes/leaderboard.

| Part | Platform | Why |
|------|----------|-----|
| Frontend | **Vercel** | Static React app |
| Backend | **Northflank** (free Developer Sandbox) | Express + WebSockets, always-on |
| Database | **Turso** (free tier) | Hosted SQLite; survives every redeploy |

Step-by-step: [scripts/deploy-northflank.md](scripts/deploy-northflank.md)

### 1. Turso database

```bash
turso auth login
turso db create lofi-wfh
turso db show lofi-wfh --url
turso db tokens create lofi-wfh
```

Set `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` on the API service.

### 2. Deploy backend on Northflank

1. Push this repo to GitHub
2. Create a combined service from the repo (Dockerfile at repo root)
3. Public port `3001` (or match `PORT`)
4. Add environment variables:

```env
SPOTIFY_CLIENT_ID=
SPOTIFY_CLIENT_SECRET=
SPOTIFY_REFRESH_TOKEN=
SPOTIFY_PLAYLIST_ID=
SPOTIFY_ROOM_ENABLED=false
NODE_ENV=production
PORT=3001
SESSION_SECRET=
TURNSTILE_SECRET_KEY=
ALLOWED_ORIGINS=https://your-app.vercel.app
TURSO_DATABASE_URL=libsql://…
TURSO_AUTH_TOKEN=
YOUTUBE_API_KEY=
```

5. Confirm health: `https://your-northflank-url/api/health`
6. Logs should show `Radio DB: libsql://…`

Run `npm run auth:spotify` locally first to get `SPOTIFY_REFRESH_TOKEN`.

### 3. Deploy frontend on Vercel

1. Import the same GitHub repo at [vercel.com](https://vercel.com)
2. Framework preset: **Vite**
3. Add environment variables:

```env
VITE_API_URL=https://your-northflank-url
VITE_SITE_URL=https://your-app.vercel.app
VITE_TURNSTILE_SITE_KEY=
# VITE_SPOTIFY_ROOM_ENABLED=true   # only if enabling Spotify room
```

`VITE_SITE_URL` powers canonical URLs, Open Graph tags, `sitemap.xml`, and `robots.txt`. Set it to your exact Vercel production URL after the first deploy.

4. Deploy

`vercel.json` is already configured for SPA routing.

### 4. Update Spotify Dashboard

No redirect URI changes needed for visitors — playback uses your server refresh token.

### 5. CORS

After Vercel gives you a URL, set Northflank's `ALLOWED_ORIGINS` to your exact Vercel URL (comma-separated if you have preview domains too):

```env
ALLOWED_ORIGINS=https://lofi-wfh.vercel.app,https://lofi-wfh-username.vercel.app
```

Redeploy the API after updating.

## Troubleshooting

| Issue | Fix |
|-------|-----|
| "Radio server offline" | Run `npm run dev` (starts both client + server) |
| No music after tap (YouTube) | Check if YouTube is blocked; try skip or another song |
| "No YouTube match" | Track not on YouTube — skip or request another song |
| Thin / low YouTube audio | Expected embed ceiling; Premium does not help IFrame audio |
| No music after tap (Spotify room) | Enable room flags; turn off VPN; Premium; re-run `npm run auth:spotify` |
| Search fails | YouTube room: network/`yt-search`; Spotify room: verify `SPOTIFY_REFRESH_TOKEN` |
| "Premium required" | Web Playback SDK needs a Spotify Premium account |
| Multiple tabs fighting | Only one browser tab should be the active player |

## Background Scenes

See scene picker in the top bar. Toggle **Low power** for still images instead of video.
