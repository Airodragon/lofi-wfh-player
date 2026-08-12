#!/usr/bin/env bash
# Deploy backend to Railway. Run after: npx @railway/cli login
set -euo pipefail

RAILWAY="npx @railway/cli"
SERVICE_NAME="lofi-wfh-api"
DEFAULT_PROJECT_ID="17420c0f-3d1f-4eb7-a95e-12dbd5912f87"

cd "$(dirname "$0")/.."

if ! $RAILWAY whoami &>/dev/null; then
  echo "Run first: npx @railway/cli login"
  exit 1
fi

if [ ! -f .env ]; then
  echo "Missing .env — copy from .env.example and fill Spotify credentials"
  exit 1
fi

set -a
source .env
set +a

VERCEL_URL="${VERCEL_URL:-https://lofi-wfh-player.vercel.app}"
PROJECT_ID="${RAILWAY_PROJECT_ID:-$DEFAULT_PROJECT_ID}"

if [ -z "${SESSION_SECRET:-}" ]; then
  SESSION_SECRET=$(openssl rand -hex 32)
  echo "SESSION_SECRET=${SESSION_SECRET}" >> .env
  echo "Generated SESSION_SECRET and saved to .env"
fi

ensure_project_linked() {
  if $RAILWAY status &>/dev/null; then
    echo "Using linked Railway project."
    return
  fi
  echo "Linking to Railway project ${PROJECT_ID}..."
  $RAILWAY link --project "$PROJECT_ID"
}

ensure_service() {
  echo "Linking service ${SERVICE_NAME}..."
  $RAILWAY service link "$SERVICE_NAME" 2>/dev/null || true
}

ensure_project_linked
ensure_service

echo "Setting environment variables..."
RAILWAY_VARS=(
  --set "NODE_ENV=production"
  --set "RADIO_DATA_DIR=/data"
  --set "SESSION_SECRET=${SESSION_SECRET}"
  --set "SPOTIFY_CLIENT_ID=${SPOTIFY_CLIENT_ID}"
  --set "SPOTIFY_CLIENT_SECRET=${SPOTIFY_CLIENT_SECRET}"
  --set "SPOTIFY_REFRESH_TOKEN=${SPOTIFY_REFRESH_TOKEN}"
  --set "SPOTIFY_PLAYLIST_ID=${SPOTIFY_PLAYLIST_ID}"
  --set "SPOTIFY_ROOM_ENABLED=${SPOTIFY_ROOM_ENABLED:-false}"
  --set "ALLOWED_ORIGINS=${VERCEL_URL}"
)
if [ -n "${YOUTUBE_API_KEY:-}" ]; then
  RAILWAY_VARS+=(--set "YOUTUBE_API_KEY=${YOUTUBE_API_KEY}")
fi
if [ -n "${YOUTUBE_DEFAULT_VIDEO_ID:-}" ]; then
  RAILWAY_VARS+=(--set "YOUTUBE_DEFAULT_VIDEO_ID=${YOUTUBE_DEFAULT_VIDEO_ID}")
fi
if [ -n "${TURNSTILE_SECRET_KEY:-}" ]; then
  RAILWAY_VARS+=(--set "TURNSTILE_SECRET_KEY=${TURNSTILE_SECRET_KEY}")
fi
$RAILWAY variables "${RAILWAY_VARS[@]}"

echo "Deploying..."
$RAILWAY up --detach

echo ""
echo "Done. Backend URL:"
$RAILWAY status 2>/dev/null || true
echo ""
echo "Next — deploy frontend:"
echo "  vercel --prod"
