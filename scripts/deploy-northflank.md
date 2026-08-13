# Deploy backend to Northflank + Turso (free hobby stack)

This replaces Railway. The Node/WebSocket API runs on **Northflank**; likes, leaderboard, queue, and chat live in **Turso** so redeploys never wipe data.

## 1. Create a Turso database

```bash
# Install CLI: https://docs.turso.tech/cli
turso auth login
turso db create lofi-wfh
turso db show lofi-wfh --url
turso db tokens create lofi-wfh
```

Copy:

- `TURSO_DATABASE_URL` — e.g. `libsql://lofi-wfh-….turso.io`
- `TURSO_AUTH_TOKEN` — the token from `tokens create`

Optional: import an existing local dump:

```bash
sqlite3 data/radio.db .dump > /tmp/radio.sql
turso db shell lofi-wfh < /tmp/radio.sql
```

## 2. Deploy the API on Northflank

1. Sign up at [northflank.com](https://northflank.com) (Developer Sandbox = free always-on).
2. Create a project → **Combined service** from this GitHub repo.
3. Build: Dockerfile (repo root) or Buildpack with start command `npm run start`.
4. Networking: public HTTP port **3001** (or set `PORT` to match).
5. Add environment variables:

```env
NODE_ENV=production
PORT=3001
SESSION_SECRET=          # openssl rand -hex 32
ALLOWED_ORIGINS=https://your-app.vercel.app
TURSO_DATABASE_URL=libsql://…
TURSO_AUTH_TOKEN=…
SPOTIFY_CLIENT_ID=
SPOTIFY_CLIENT_SECRET=
SPOTIFY_REFRESH_TOKEN=
SPOTIFY_PLAYLIST_ID=
SPOTIFY_ROOM_ENABLED=false
YOUTUBE_API_KEY=
YOUTUBE_DEFAULT_VIDEO_ID=XHjxj78AYc0
TURNSTILE_SECRET_KEY=
```

6. Deploy. Confirm health: `https://your-service…/api/health`
7. Logs should show `Radio DB: libsql://…` (not a local file path).

## 3. Point Vercel at the new API

Set frontend env:

```env
VITE_API_URL=https://your-northflank-url
```

Redeploy Vercel. Update `ALLOWED_ORIGINS` on Northflank if the Vercel URL changed.

## Local development

Without Turso env vars, the server uses a local file DB:

```env
# omit TURSO_* — uses file under RADIO_DATA_DIR (default ./data/radio.db)
RADIO_DATA_DIR=./data
```

Or point local at Turso by setting `TURSO_DATABASE_URL` + `TURSO_AUTH_TOKEN`.
