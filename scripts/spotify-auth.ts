import 'dotenv/config'
import http from 'http'
import fs from 'fs'
import path from 'path'
import { exec } from 'child_process'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const envPath = path.join(__dirname, '..', '.env')

const CLIENT_ID = process.env.SPOTIFY_CLIENT_ID ?? process.env.VITE_SPOTIFY_CLIENT_ID ?? ''
const CLIENT_SECRET = process.env.SPOTIFY_CLIENT_SECRET ?? ''
const REDIRECT_URI = process.env.SPOTIFY_REDIRECT_URI ?? 'http://127.0.0.1:8888/callback'
const PORT = 8888

if (!CLIENT_ID) {
  console.error('Set SPOTIFY_CLIENT_ID in .env first')
  process.exit(1)
}

const SCOPES = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-read-playback-state',
  'user-modify-playback-state',
  'playlist-read-private',
].join(' ')

const params = new URLSearchParams({
  client_id: CLIENT_ID,
  response_type: 'code',
  redirect_uri: REDIRECT_URI,
  scope: SCOPES,
})

const authUrl = `https://accounts.spotify.com/authorize?${params}`

function openBrowser(url: string) {
  const cmd =
    process.platform === 'darwin'
      ? `open "${url}"`
      : process.platform === 'win32'
        ? `start "" "${url}"`
        : `xdg-open "${url}"`

  exec(cmd, (err) => {
    if (err) {
      console.warn('Could not open browser automatically. Copy the URL above into your browser.')
    }
  })
}

const server = http.createServer(async (req, res) => {
  if (!req.url?.startsWith('/callback')) {
    res.writeHead(404)
    res.end('Not found')
    return
  }

  const url = new URL(req.url, `http://127.0.0.1:${PORT}`)
  const code = url.searchParams.get('code')
  const error = url.searchParams.get('error')

  if (error || !code) {
    res.writeHead(400, { 'Content-Type': 'text/html' })
    res.end(`<h1>Auth failed</h1><p>${error ?? 'no authorization code'}</p>`)
    console.error('Auth failed:', error ?? 'no code')
    server.close()
    process.exit(1)
    return
  }

  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: REDIRECT_URI,
  })

  const headers: Record<string, string> = {
    'Content-Type': 'application/x-www-form-urlencoded',
  }

  if (CLIENT_SECRET) {
    headers.Authorization = `Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64')}`
  } else {
    body.set('client_id', CLIENT_ID)
  }

  const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers,
    body,
  })

  if (!tokenRes.ok) {
    const text = await tokenRes.text()
    res.writeHead(500, { 'Content-Type': 'text/html' })
    res.end(`<h1>Token exchange failed</h1><pre>${text}</pre>`)
    console.error('Token exchange failed:', text)
    server.close()
    process.exit(1)
    return
  }

  const data = (await tokenRes.json()) as { refresh_token?: string }
  if (!data.refresh_token) {
    res.writeHead(500, { 'Content-Type': 'text/html' })
    res.end('<h1>No refresh token</h1><p>Remove this app from Spotify account settings and try again.</p>')
    console.error('No refresh token returned')
    server.close()
    process.exit(1)
    return
  }

  const envContent = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf-8') : ''
  const lines = envContent.split('\n').filter((l) => !l.startsWith('SPOTIFY_REFRESH_TOKEN='))
  lines.push(`SPOTIFY_REFRESH_TOKEN=${data.refresh_token}`)
  fs.writeFileSync(envPath, lines.filter(Boolean).join('\n') + '\n')

  res.writeHead(200, { 'Content-Type': 'text/html' })
  res.end('<h1>Spotify connected!</h1><p>You can close this tab and run <code>npm run dev</code></p>')
  console.log('\nSaved SPOTIFY_REFRESH_TOKEN to .env')
  console.log('Done! Run: npm run dev')
  server.close()
  process.exit(0)
})

server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is in use. Kill the other process or wait, then retry.`)
  } else {
    console.error('Server error:', err.message)
  }
  process.exit(1)
})

server.listen(PORT, '127.0.0.1', () => {
  console.log('Waiting for Spotify callback on http://127.0.0.1:8888/callback')
  console.log('\nIf browser does not open, visit this URL:\n')
  console.log(authUrl)
  console.log('\nPress Ctrl+C to cancel.\n')
  openBrowser(authUrl)
})
