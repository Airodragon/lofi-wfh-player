import Database from 'better-sqlite3'
import path from 'path'
import fs from 'fs'
import { fileURLToPath } from 'url'
import type { Room } from '../shared/radio.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const dataDir = process.env.RADIO_DATA_DIR ?? path.join(__dirname, '..', 'data')
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true })
const dbPath = path.join(dataDir, 'radio.db')
console.log(`Radio DB: ${dbPath}`)

const db = new Database(dbPath)

db.exec(`
  CREATE TABLE IF NOT EXISTS requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room TEXT NOT NULL DEFAULT 'spotify',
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
    session_id TEXT NOT NULL,
    room TEXT NOT NULL DEFAULT 'spotify',
    last_request_at INTEGER NOT NULL,
    PRIMARY KEY (session_id, room)
  );

  CREATE TABLE IF NOT EXISTS skip_rate (
    session_id TEXT NOT NULL,
    room TEXT NOT NULL DEFAULT 'spotify',
    last_skip_vote_at INTEGER NOT NULL,
    PRIMARY KEY (session_id, room)
  );

  CREATE TABLE IF NOT EXISTS playback (
    room TEXT PRIMARY KEY,
    spotify_uri TEXT,
    title TEXT,
    artist TEXT,
    album_art TEXT,
    duration_ms INTEGER,
    youtube_video_id TEXT,
    started_at INTEGER,
    paused INTEGER NOT NULL DEFAULT 0
  );
`)

function migrateSchema() {
  const requestCols = db.prepare(`PRAGMA table_info(requests)`).all() as { name: string }[]
  if (!requestCols.some((c) => c.name === 'room')) {
    db.exec(`ALTER TABLE requests ADD COLUMN room TEXT NOT NULL DEFAULT 'spotify'`)
  }
  if (!requestCols.some((c) => c.name === 'youtube_video_id')) {
    db.exec(`ALTER TABLE requests ADD COLUMN youtube_video_id TEXT`)
  }

  const playbackCols = db.prepare(`PRAGMA table_info(playback)`).all() as { name: string }[]
  const hasIdCol = playbackCols.some((c) => c.name === 'id')
  const hasRoomCol = playbackCols.some((c) => c.name === 'room')

  if (hasIdCol && !hasRoomCol) {
    const legacy = db.prepare(`SELECT * FROM playback WHERE id = 1`).get() as PlaybackRow & { id?: number } | undefined
    db.exec(`
      CREATE TABLE playback_new (
        room TEXT PRIMARY KEY,
        spotify_uri TEXT,
        title TEXT,
        artist TEXT,
        album_art TEXT,
        duration_ms INTEGER,
        youtube_video_id TEXT,
        started_at INTEGER,
        paused INTEGER NOT NULL DEFAULT 0
      );
    `)
    if (legacy) {
      db.prepare(
        `INSERT INTO playback_new (room, spotify_uri, title, artist, album_art, duration_ms, youtube_video_id, started_at, paused)
         VALUES ('spotify', @spotify_uri, @title, @artist, @album_art, @duration_ms, @youtube_video_id, @started_at, @paused)`,
      ).run(legacy)
    }
    db.exec(`DROP TABLE playback`)
    db.exec(`ALTER TABLE playback_new RENAME TO playback`)
    db.exec(`INSERT OR IGNORE INTO playback (room, paused) VALUES ('youtube', 0)`)
  }

  const rateCols = db.prepare(`PRAGMA table_info(request_rate)`).all() as { name: string }[]
  if (!rateCols.some((c) => c.name === 'room')) {
    db.exec(`
      CREATE TABLE request_rate_new (
        session_id TEXT NOT NULL,
        room TEXT NOT NULL DEFAULT 'spotify',
        last_request_at INTEGER NOT NULL,
        PRIMARY KEY (session_id, room)
      )
    `)
    db.exec(`
      INSERT INTO request_rate_new (session_id, room, last_request_at)
      SELECT session_id, 'spotify', last_request_at FROM request_rate
    `)
    db.exec(`DROP TABLE request_rate`)
    db.exec(`ALTER TABLE request_rate_new RENAME TO request_rate`)
  }

  const playbackColsAfter = db.prepare(`PRAGMA table_info(playback)`).all() as { name: string }[]
  if (!playbackColsAfter.some((c) => c.name === 'paused_at')) {
    db.exec(`ALTER TABLE playback ADD COLUMN paused_at INTEGER`)
  }
  if (!playbackColsAfter.some((c) => c.name === 'youtube_duration_ms')) {
    db.exec(`ALTER TABLE playback ADD COLUMN youtube_duration_ms INTEGER`)
  }

  const requestColsAfter = db.prepare(`PRAGMA table_info(requests)`).all() as { name: string }[]
  if (!requestColsAfter.some((c) => c.name === 'requester_nickname')) {
    db.exec(`ALTER TABLE requests ADD COLUMN requester_nickname TEXT`)
  }
  if (!requestColsAfter.some((c) => c.name === 'requester_avatar_id')) {
    db.exec(`ALTER TABLE requests ADD COLUMN requester_avatar_id TEXT`)
  }
  if (!requestColsAfter.some((c) => c.name === 'youtube_duration_ms')) {
    db.exec(`ALTER TABLE requests ADD COLUMN youtube_duration_ms INTEGER`)
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS skip_votes (
      room TEXT NOT NULL,
      track_key TEXT NOT NULL,
      session_id TEXT NOT NULL,
      nickname TEXT,
      avatar_id TEXT,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (room, track_key, session_id)
    );

    CREATE TABLE IF NOT EXISTS skip_rate (
      session_id TEXT NOT NULL,
      room TEXT NOT NULL DEFAULT 'spotify',
      last_skip_vote_at INTEGER NOT NULL,
      PRIMARY KEY (session_id, room)
    );

    CREATE TABLE IF NOT EXISTS listener_stats (
      room TEXT NOT NULL,
      session_id TEXT NOT NULL,
      nickname TEXT NOT NULL,
      avatar_id TEXT NOT NULL,
      requests INTEGER NOT NULL DEFAULT 0,
      votes_cast INTEGER NOT NULL DEFAULT 0,
      skip_votes INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (room, session_id)
    );
  `)

  const skipVoteCols = db.prepare(`PRAGMA table_info(skip_votes)`).all() as { name: string }[]
  if (!skipVoteCols.some((c) => c.name === 'nickname')) {
    db.exec(`ALTER TABLE skip_votes ADD COLUMN nickname TEXT`)
  }
  if (!skipVoteCols.some((c) => c.name === 'avatar_id')) {
    db.exec(`ALTER TABLE skip_votes ADD COLUMN avatar_id TEXT`)
  }
}

migrateSchema()

db.exec(`
  INSERT OR IGNORE INTO playback (room, paused) VALUES ('spotify', 0);
  INSERT OR IGNORE INTO playback (room, paused) VALUES ('youtube', 0);
`)

export interface RequestRow {
  id: number
  room: string
  spotify_uri: string
  title: string
  artist: string
  album_art: string | null
  duration_ms: number
  youtube_video_id: string | null
  youtube_duration_ms: number | null
  votes: number
  status: string
  created_at: number
  requester_nickname: string | null
  requester_avatar_id: string | null
}

export interface PlaybackRow {
  room: string
  spotify_uri: string | null
  title: string | null
  artist: string | null
  album_art: string | null
  duration_ms: number | null
  youtube_video_id: string | null
  youtube_duration_ms: number | null
  started_at: number | null
  paused: number
  paused_at: number | null
}

export function getPendingRequests(room: Room): RequestRow[] {
  return db
    .prepare(
      `SELECT * FROM requests WHERE room = ? AND status = 'pending' ORDER BY votes DESC, created_at ASC`,
    )
    .all(room) as RequestRow[]
}

export function insertRequest(
  room: Room,
  row: Omit<RequestRow, 'id' | 'room' | 'status' | 'votes'> & { votes?: number },
) {
  const result = db
    .prepare(
      `INSERT INTO requests (room, spotify_uri, title, artist, album_art, duration_ms, youtube_video_id, youtube_duration_ms, requester_nickname, requester_avatar_id, votes, status, created_at)
       VALUES (@room, @spotify_uri, @title, @artist, @album_art, @duration_ms, @youtube_video_id, @youtube_duration_ms, @requester_nickname, @requester_avatar_id, @votes, 'pending', @created_at)`,
    )
    .run({
      room,
      ...row,
      requester_nickname: row.requester_nickname ?? null,
      requester_avatar_id: row.requester_avatar_id ?? null,
      votes: row.votes ?? 1,
      created_at: row.created_at ?? Date.now(),
    })
  return Number(result.lastInsertRowid)
}

export function incrementVote(requestId: number, sessionId: string, room: Room): boolean {
  const request = db
    .prepare(`SELECT id FROM requests WHERE id = ? AND room = ? AND status = 'pending'`)
    .get(requestId, room)
  if (!request) return false

  const existing = db
    .prepare(`SELECT 1 FROM vote_records WHERE request_id = ? AND session_id = ?`)
    .get(requestId, sessionId)
  if (existing) return false

  db.prepare(`INSERT INTO vote_records (request_id, session_id, created_at) VALUES (?, ?, ?)`).run(
    requestId,
    sessionId,
    Date.now(),
  )
  db.prepare(`UPDATE requests SET votes = votes + 1 WHERE id = ? AND room = ? AND status = 'pending'`).run(
    requestId,
    room,
  )
  return true
}

export function markRequestPlayed(id: number) {
  db.prepare(`UPDATE requests SET status = 'played' WHERE id = ?`).run(id)
}

export function getLastRequestTime(room: Room, sessionId: string): number | null {
  const row = db
    .prepare(`SELECT last_request_at FROM request_rate WHERE session_id = ? AND room = ?`)
    .get(sessionId, room) as { last_request_at: number } | undefined
  return row?.last_request_at ?? null
}

export function setLastRequestTime(room: Room, sessionId: string) {
  db.prepare(
    `INSERT INTO request_rate (session_id, room, last_request_at) VALUES (?, ?, ?)
     ON CONFLICT(session_id, room) DO UPDATE SET last_request_at = excluded.last_request_at`,
  ).run(sessionId, room, Date.now())
}

export function getLastSkipVoteTime(room: Room, sessionId: string): number | null {
  const row = db
    .prepare(`SELECT last_skip_vote_at FROM skip_rate WHERE session_id = ? AND room = ?`)
    .get(sessionId, room) as { last_skip_vote_at: number } | undefined
  return row?.last_skip_vote_at ?? null
}

export function setLastSkipVoteTime(room: Room, sessionId: string) {
  db.prepare(
    `INSERT INTO skip_rate (session_id, room, last_skip_vote_at) VALUES (?, ?, ?)
     ON CONFLICT(session_id, room) DO UPDATE SET last_skip_vote_at = excluded.last_skip_vote_at`,
  ).run(sessionId, room, Date.now())
}

export function savePlayback(room: Room, row: Omit<PlaybackRow, 'room'>) {
  db.prepare(
    `UPDATE playback SET spotify_uri = @spotify_uri, title = @title, artist = @artist,
     album_art = @album_art, duration_ms = @duration_ms, youtube_video_id = @youtube_video_id,
     youtube_duration_ms = @youtube_duration_ms, started_at = @started_at, paused = @paused,
     paused_at = @paused_at WHERE room = @room`,
  ).run({ room, ...row })
}

export function setPausedState(room: Room, paused: boolean, pausedAt: number | null) {
  db.prepare(`UPDATE playback SET paused = ?, paused_at = ? WHERE room = ?`).run(
    paused ? 1 : 0,
    pausedAt,
    room,
  )
}

export function shiftStartedAt(room: Room, startedAt: number) {
  db.prepare(`UPDATE playback SET started_at = ?, paused_at = NULL WHERE room = ?`).run(
    startedAt,
    room,
  )
}

export function getPlayback(room: Room): PlaybackRow {
  return db.prepare(`SELECT * FROM playback WHERE room = ?`).get(room) as PlaybackRow
}

export function setPaused(room: Room, paused: boolean) {
  db.prepare(`UPDATE playback SET paused = ? WHERE room = ?`).run(paused ? 1 : 0, room)
}

export function addSkipVote(
  room: Room,
  trackKey: string,
  sessionId: string,
  nickname: string,
  avatarId: string,
): boolean {
  const existing = db
    .prepare(`SELECT 1 FROM skip_votes WHERE room = ? AND track_key = ? AND session_id = ?`)
    .get(room, trackKey, sessionId)
  if (existing) return false

  db.prepare(
    `INSERT INTO skip_votes (room, track_key, session_id, nickname, avatar_id, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(room, trackKey, sessionId, nickname, avatarId, Date.now())
  return true
}

export function getSkipVoters(
  room: Room,
  trackKey: string,
): Array<{ sessionId: string; nickname: string; avatarId: string }> {
  const rows = db
    .prepare(
      `SELECT session_id, nickname, avatar_id FROM skip_votes WHERE room = ? AND track_key = ? ORDER BY created_at ASC`,
    )
    .all(room, trackKey) as Array<{
    session_id: string
    nickname: string | null
    avatar_id: string | null
  }>

  return rows.map((row) => ({
    sessionId: row.session_id,
    nickname: row.nickname?.trim() || 'Listener',
    avatarId: row.avatar_id || 'avatar-01',
  }))
}

export function getSkipVoteCount(room: Room, trackKey: string): number {
  const row = db
    .prepare(`SELECT COUNT(*) as count FROM skip_votes WHERE room = ? AND track_key = ?`)
    .get(room, trackKey) as { count: number }
  return row.count
}

export function clearSkipVotes(room: Room, trackKey?: string) {
  if (trackKey) {
    db.prepare(`DELETE FROM skip_votes WHERE room = ? AND track_key = ?`).run(room, trackKey)
  } else {
    db.prepare(`DELETE FROM skip_votes WHERE room = ?`).run(room)
  }
}

export function upsertListenerStats(
  room: Room,
  sessionId: string,
  nickname: string,
  avatarId: string,
  field: 'requests' | 'votes_cast' | 'skip_votes',
) {
  db.prepare(
    `INSERT INTO listener_stats (room, session_id, nickname, avatar_id, requests, votes_cast, skip_votes)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(room, session_id) DO UPDATE SET
       nickname = excluded.nickname,
       avatar_id = excluded.avatar_id,
       requests = listener_stats.requests + excluded.requests,
       votes_cast = listener_stats.votes_cast + excluded.votes_cast,
       skip_votes = listener_stats.skip_votes + excluded.skip_votes`,
  ).run(
    room,
    sessionId,
    nickname,
    avatarId,
    field === 'requests' ? 1 : 0,
    field === 'votes_cast' ? 1 : 0,
    field === 'skip_votes' ? 1 : 0,
  )
}

export interface StatsRow {
  session_id: string
  nickname: string
  avatar_id: string
  requests: number
  votes_cast: number
  skip_votes: number
}

export function getLeaderboard(room: Room, limit = 10) {
  const rows = db
    .prepare(
      `SELECT session_id, nickname, avatar_id, requests, votes_cast, skip_votes FROM listener_stats WHERE room = ?`,
    )
    .all(room) as StatsRow[]

  const mapEntries = (field: keyof Pick<StatsRow, 'requests' | 'votes_cast' | 'skip_votes'>) =>
    rows
      .filter((r) => r[field] > 0)
      .sort((a, b) => b[field] - a[field])
      .slice(0, limit)
      .map((r) => ({
        sessionId: r.session_id,
        nickname: r.nickname,
        avatarId: r.avatar_id,
        count: r[field],
      }))

  return {
    requests: mapEntries('requests'),
    votesCast: mapEntries('votes_cast'),
    skipVotes: mapEntries('skip_votes'),
  }
}

export default db
