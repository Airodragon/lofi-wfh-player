import Database from 'better-sqlite3'
import path from 'path'
import fs from 'fs'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const dataDir = path.join(__dirname, '..', 'data')
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true })
const dbPath = path.join(dataDir, 'radio.db')

const db = new Database(dbPath)

db.exec(`
  CREATE TABLE IF NOT EXISTS requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    spotify_uri TEXT NOT NULL,
    title TEXT NOT NULL,
    artist TEXT NOT NULL,
    album_art TEXT,
    duration_ms INTEGER NOT NULL,
    youtube_video_id TEXT,
    votes INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS vote_records (
    request_id INTEGER NOT NULL,
    session_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (request_id, session_id),
    FOREIGN KEY (request_id) REFERENCES requests(id)
  );

  CREATE TABLE IF NOT EXISTS request_rate (
    session_id TEXT PRIMARY KEY,
    last_request_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS playback (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    spotify_uri TEXT,
    title TEXT,
    artist TEXT,
    album_art TEXT,
    duration_ms INTEGER,
    youtube_video_id TEXT,
    started_at INTEGER,
    paused INTEGER NOT NULL DEFAULT 0
  );

  INSERT OR IGNORE INTO playback (id, paused) VALUES (1, 0);
`)

export interface RequestRow {
  id: number
  spotify_uri: string
  title: string
  artist: string
  album_art: string | null
  duration_ms: number
  youtube_video_id: string | null
  votes: number
  status: string
  created_at: number
}

export interface PlaybackRow {
  spotify_uri: string | null
  title: string | null
  artist: string | null
  album_art: string | null
  duration_ms: number | null
  youtube_video_id: string | null
  started_at: number | null
  paused: number
}

export function getPendingRequests(): RequestRow[] {
  return db
    .prepare(
      `SELECT * FROM requests WHERE status = 'pending' ORDER BY votes DESC, created_at ASC`,
    )
    .all() as RequestRow[]
}

export function insertRequest(row: Omit<RequestRow, 'id' | 'status' | 'votes'> & { votes?: number }) {
  const result = db
    .prepare(
      `INSERT INTO requests (spotify_uri, title, artist, album_art, duration_ms, youtube_video_id, votes, status, created_at)
       VALUES (@spotify_uri, @title, @artist, @album_art, @duration_ms, @youtube_video_id, @votes, 'pending', @created_at)`,
    )
    .run({
      ...row,
      votes: row.votes ?? 1,
      created_at: Date.now(),
    })
  return Number(result.lastInsertRowid)
}

export function incrementVote(requestId: number, sessionId: string): boolean {
  const existing = db
    .prepare(`SELECT 1 FROM vote_records WHERE request_id = ? AND session_id = ?`)
    .get(requestId, sessionId)
  if (existing) return false

  db.prepare(`INSERT INTO vote_records (request_id, session_id, created_at) VALUES (?, ?, ?)`).run(
    requestId,
    sessionId,
    Date.now(),
  )
  db.prepare(`UPDATE requests SET votes = votes + 1 WHERE id = ? AND status = 'pending'`).run(requestId)
  return true
}

export function markRequestPlayed(id: number) {
  db.prepare(`UPDATE requests SET status = 'played' WHERE id = ?`).run(id)
}

export function getLastRequestTime(sessionId: string): number | null {
  const row = db.prepare(`SELECT last_request_at FROM request_rate WHERE session_id = ?`).get(sessionId) as
    | { last_request_at: number }
    | undefined
  return row?.last_request_at ?? null
}

export function setLastRequestTime(sessionId: string) {
  db.prepare(
    `INSERT INTO request_rate (session_id, last_request_at) VALUES (?, ?)
     ON CONFLICT(session_id) DO UPDATE SET last_request_at = excluded.last_request_at`,
  ).run(sessionId, Date.now())
}

export function savePlayback(row: PlaybackRow) {
  db.prepare(
    `UPDATE playback SET spotify_uri = @spotify_uri, title = @title, artist = @artist,
     album_art = @album_art, duration_ms = @duration_ms, youtube_video_id = @youtube_video_id,
     started_at = @started_at, paused = @paused WHERE id = 1`,
  ).run(row)
}

export function getPlayback(): PlaybackRow {
  return db.prepare(`SELECT * FROM playback WHERE id = 1`).get() as PlaybackRow
}

export function setPaused(paused: boolean) {
  db.prepare(`UPDATE playback SET paused = ? WHERE id = 1`).run(paused ? 1 : 0)
}

export default db
