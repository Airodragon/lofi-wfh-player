import 'dotenv/config'
import { createClient, type Client, type InArgs, type ResultSet } from '@libsql/client'
import path from 'path'
import fs from 'fs'
import { fileURLToPath } from 'url'
import type { Room } from '../shared/radio.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const dataDir = process.env.RADIO_DATA_DIR ?? path.join(__dirname, '..', 'data')

function resolveDatabaseUrl(): string {
  if (process.env.TURSO_DATABASE_URL?.trim()) {
    return process.env.TURSO_DATABASE_URL.trim()
  }
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true })
  const dbPath = path.join(dataDir, 'radio.db')
  // libSQL file URLs need an absolute path
  return `file:${dbPath}`
}

const databaseUrl = resolveDatabaseUrl()
console.log(`Radio DB: ${databaseUrl.startsWith('file:') ? databaseUrl.slice(5) : databaseUrl}`)

export const client: Client = createClient({
  url: databaseUrl,
  authToken: process.env.TURSO_AUTH_TOKEN || undefined,
})

let initPromise: Promise<void> | null = null

async function exec(sql: string, args: InArgs = []) {
  return client.execute({ sql, args })
}

async function execBatch(statements: string[]) {
  for (const sql of statements) {
    await client.execute(sql)
  }
}

function firstRow<T>(result: ResultSet): T | undefined {
  const row = result.rows[0]
  return row as T | undefined
}

function allRows<T>(result: ResultSet): T[] {
  return result.rows as unknown as T[]
}

async function tableColumns(table: string): Promise<Set<string>> {
  const result = await exec(`PRAGMA table_info(${table})`)
  const names = new Set<string>()
  for (const row of result.rows) {
    const name = row.name ?? row[1]
    if (typeof name === 'string') names.add(name)
  }
  return names
}

async function addColumnIfMissing(table: string, column: string, ddl: string) {
  const cols = await tableColumns(table)
  if (!cols.has(column)) {
    await exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`)
  }
}

async function migrateSchema() {
  await execBatch([
    `CREATE TABLE IF NOT EXISTS requests (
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
    )`,
    `CREATE TABLE IF NOT EXISTS vote_records (
      request_id INTEGER NOT NULL,
      session_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (request_id, session_id),
      FOREIGN KEY (request_id) REFERENCES requests(id)
    )`,
    `CREATE TABLE IF NOT EXISTS request_rate (
      session_id TEXT NOT NULL,
      room TEXT NOT NULL DEFAULT 'spotify',
      last_request_at INTEGER NOT NULL,
      PRIMARY KEY (session_id, room)
    )`,
    `CREATE TABLE IF NOT EXISTS skip_rate (
      session_id TEXT NOT NULL,
      room TEXT NOT NULL DEFAULT 'spotify',
      last_skip_vote_at INTEGER NOT NULL,
      PRIMARY KEY (session_id, room)
    )`,
    `CREATE TABLE IF NOT EXISTS playback (
      room TEXT PRIMARY KEY,
      spotify_uri TEXT,
      title TEXT,
      artist TEXT,
      album_art TEXT,
      duration_ms INTEGER,
      youtube_video_id TEXT,
      started_at INTEGER,
      paused INTEGER NOT NULL DEFAULT 0
    )`,
  ])

  const requestCols = await tableColumns('requests')
  if (!requestCols.has('room')) {
    await exec(`ALTER TABLE requests ADD COLUMN room TEXT NOT NULL DEFAULT 'spotify'`)
  }
  if (!requestCols.has('youtube_video_id')) {
    await exec(`ALTER TABLE requests ADD COLUMN youtube_video_id TEXT`)
  }

  const playbackCols = await tableColumns('playback')
  const hasIdCol = playbackCols.has('id')
  const hasRoomCol = playbackCols.has('room')

  if (hasIdCol && !hasRoomCol) {
    const legacyResult = await exec(`SELECT * FROM playback WHERE id = 1`)
    const legacy = firstRow<PlaybackRow & { id?: number }>(legacyResult)
    await exec(`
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
      )
    `)
    if (legacy) {
      await exec(
        `INSERT INTO playback_new (room, spotify_uri, title, artist, album_art, duration_ms, youtube_video_id, started_at, paused)
         VALUES ('spotify', ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          legacy.spotify_uri,
          legacy.title,
          legacy.artist,
          legacy.album_art,
          legacy.duration_ms,
          legacy.youtube_video_id,
          legacy.started_at,
          legacy.paused,
        ],
      )
    }
    await exec(`DROP TABLE playback`)
    await exec(`ALTER TABLE playback_new RENAME TO playback`)
    await exec(`INSERT OR IGNORE INTO playback (room, paused) VALUES ('youtube', 0)`)
  }

  const rateCols = await tableColumns('request_rate')
  if (!rateCols.has('room')) {
    await execBatch([
      `CREATE TABLE request_rate_new (
        session_id TEXT NOT NULL,
        room TEXT NOT NULL DEFAULT 'spotify',
        last_request_at INTEGER NOT NULL,
        PRIMARY KEY (session_id, room)
      )`,
      `INSERT INTO request_rate_new (session_id, room, last_request_at)
       SELECT session_id, 'spotify', last_request_at FROM request_rate`,
      `DROP TABLE request_rate`,
      `ALTER TABLE request_rate_new RENAME TO request_rate`,
    ])
  }

  await addColumnIfMissing('playback', 'paused_at', 'paused_at INTEGER')
  await addColumnIfMissing('playback', 'youtube_duration_ms', 'youtube_duration_ms INTEGER')
  await addColumnIfMissing('requests', 'requester_nickname', 'requester_nickname TEXT')
  await addColumnIfMissing('requests', 'requester_avatar_id', 'requester_avatar_id TEXT')
  await addColumnIfMissing('requests', 'youtube_duration_ms', 'youtube_duration_ms INTEGER')
  await addColumnIfMissing('requests', 'requester_session_id', 'requester_session_id TEXT')
  await addColumnIfMissing('playback', 'request_id', 'request_id INTEGER')
  await addColumnIfMissing('playback', 'requester_session_id', 'requester_session_id TEXT')
  await addColumnIfMissing('playback', 'requester_nickname', 'requester_nickname TEXT')
  await addColumnIfMissing('playback', 'requester_avatar_id', 'requester_avatar_id TEXT')

  await execBatch([
    `CREATE TABLE IF NOT EXISTS skip_votes (
      room TEXT NOT NULL,
      track_key TEXT NOT NULL,
      session_id TEXT NOT NULL,
      nickname TEXT,
      avatar_id TEXT,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (room, track_key, session_id)
    )`,
    `CREATE TABLE IF NOT EXISTS skip_rate (
      session_id TEXT NOT NULL,
      room TEXT NOT NULL DEFAULT 'spotify',
      last_skip_vote_at INTEGER NOT NULL,
      PRIMARY KEY (session_id, room)
    )`,
    `CREATE TABLE IF NOT EXISTS listener_stats (
      room TEXT NOT NULL,
      session_id TEXT NOT NULL,
      nickname TEXT NOT NULL,
      avatar_id TEXT NOT NULL,
      requests INTEGER NOT NULL DEFAULT 0,
      votes_cast INTEGER NOT NULL DEFAULT 0,
      skip_votes INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (room, session_id)
    )`,
    `CREATE TABLE IF NOT EXISTS track_likes (
      room TEXT NOT NULL,
      track_key TEXT NOT NULL,
      session_id TEXT NOT NULL,
      spotify_uri TEXT NOT NULL,
      requester_session_id TEXT,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (room, track_key, session_id)
    )`,
    `CREATE TABLE IF NOT EXISTS track_stats (
      room TEXT NOT NULL,
      spotify_uri TEXT NOT NULL,
      title TEXT NOT NULL,
      artist TEXT NOT NULL,
      album_art TEXT,
      likes INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (room, spotify_uri)
    )`,
    `CREATE TABLE IF NOT EXISTS liked_rotation (
      room TEXT PRIMARY KEY,
      cursor_index INTEGER NOT NULL DEFAULT 0
    )`,
    `CREATE TABLE IF NOT EXISTS recently_played (
      room TEXT NOT NULL,
      spotify_uri TEXT NOT NULL,
      played_at INTEGER NOT NULL,
      PRIMARY KEY (room, spotify_uri)
    )`,
    `CREATE TABLE IF NOT EXISTS chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room TEXT NOT NULL,
      session_id TEXT NOT NULL,
      nickname TEXT NOT NULL,
      avatar_id TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_chat_messages_room_id
      ON chat_messages (room, id DESC)`,
  ])

  await addColumnIfMissing('skip_votes', 'nickname', 'nickname TEXT')
  await addColumnIfMissing('skip_votes', 'avatar_id', 'avatar_id TEXT')
  await addColumnIfMissing('listener_stats', 'likes_received', 'likes_received INTEGER NOT NULL DEFAULT 0')
  await addColumnIfMissing('track_stats', 'duration_ms', 'duration_ms INTEGER')
  await addColumnIfMissing('track_stats', 'youtube_video_id', 'youtube_video_id TEXT')
  await addColumnIfMissing('track_stats', 'youtube_duration_ms', 'youtube_duration_ms INTEGER')
  await addColumnIfMissing('chat_messages', 'track_title', 'track_title TEXT')
  await addColumnIfMissing('chat_messages', 'track_artist', 'track_artist TEXT')
  await addColumnIfMissing('playback', 'station_source', 'station_source TEXT')

  await exec(`
    CREATE TABLE IF NOT EXISTS youtube_match_cache (
      cache_key TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      artist TEXT NOT NULL,
      video_id TEXT NOT NULL,
      duration_ms INTEGER NOT NULL,
      cached_at INTEGER NOT NULL
    )
  `)
}

/** Must be awaited before serving traffic. Safe to call multiple times. */
export function initDb(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      await migrateSchema()
      await exec(`INSERT OR IGNORE INTO playback (room, paused) VALUES ('spotify', 0)`)
      await exec(`INSERT OR IGNORE INTO playback (room, paused) VALUES ('youtube', 0)`)
    })()
  }
  return initPromise
}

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
  requester_session_id: string | null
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
  request_id: number | null
  requester_session_id: string | null
  requester_nickname: string | null
  requester_avatar_id: string | null
  station_source: string | null
}

export interface TrackStatsRow {
  room: string
  spotify_uri: string
  title: string
  artist: string
  album_art: string | null
  likes: number
  duration_ms: number | null
  youtube_video_id: string | null
  youtube_duration_ms: number | null
}

export async function getPendingRequests(room: Room): Promise<RequestRow[]> {
  const result = await exec(
    `SELECT * FROM requests WHERE room = ? AND status = 'pending' ORDER BY votes DESC, created_at ASC`,
    [room],
  )
  return allRows<RequestRow>(result)
}

export async function insertRequest(
  room: Room,
  row: Omit<RequestRow, 'id' | 'room' | 'status' | 'votes'> & { votes?: number },
): Promise<number> {
  const result = await exec(
    `INSERT INTO requests (room, spotify_uri, title, artist, album_art, duration_ms, youtube_video_id, youtube_duration_ms, requester_nickname, requester_avatar_id, requester_session_id, votes, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
    [
      room,
      row.spotify_uri,
      row.title,
      row.artist,
      row.album_art,
      row.duration_ms,
      row.youtube_video_id,
      row.youtube_duration_ms,
      row.requester_nickname ?? null,
      row.requester_avatar_id ?? null,
      row.requester_session_id ?? null,
      row.votes ?? 1,
      row.created_at ?? Date.now(),
    ],
  )
  return Number(result.lastInsertRowid)
}

export async function incrementVote(requestId: number, sessionId: string, room: Room): Promise<boolean> {
  const request = firstRow(
    await exec(`SELECT id FROM requests WHERE id = ? AND room = ? AND status = 'pending'`, [
      requestId,
      room,
    ]),
  )
  if (!request) return false

  const existing = firstRow(
    await exec(`SELECT 1 AS ok FROM vote_records WHERE request_id = ? AND session_id = ?`, [
      requestId,
      sessionId,
    ]),
  )
  if (existing) return false

  await exec(`INSERT INTO vote_records (request_id, session_id, created_at) VALUES (?, ?, ?)`, [
    requestId,
    sessionId,
    Date.now(),
  ])
  await exec(
    `UPDATE requests SET votes = votes + 1 WHERE id = ? AND room = ? AND status = 'pending'`,
    [requestId, room],
  )
  return true
}

export async function markRequestPlayed(id: number) {
  await exec(`UPDATE requests SET status = 'played' WHERE id = ?`, [id])
}

export async function getLastRequestTime(room: Room, sessionId: string): Promise<number | null> {
  const row = firstRow<{ last_request_at: number }>(
    await exec(`SELECT last_request_at FROM request_rate WHERE session_id = ? AND room = ?`, [
      sessionId,
      room,
    ]),
  )
  return row?.last_request_at ?? null
}

export async function setLastRequestTime(room: Room, sessionId: string) {
  await exec(
    `INSERT INTO request_rate (session_id, room, last_request_at) VALUES (?, ?, ?)
     ON CONFLICT(session_id, room) DO UPDATE SET last_request_at = excluded.last_request_at`,
    [sessionId, room, Date.now()],
  )
}

export async function getLastSkipVoteTime(room: Room, sessionId: string): Promise<number | null> {
  const row = firstRow<{ last_skip_vote_at: number }>(
    await exec(`SELECT last_skip_vote_at FROM skip_rate WHERE session_id = ? AND room = ?`, [
      sessionId,
      room,
    ]),
  )
  return row?.last_skip_vote_at ?? null
}

export async function setLastSkipVoteTime(room: Room, sessionId: string) {
  await exec(
    `INSERT INTO skip_rate (session_id, room, last_skip_vote_at) VALUES (?, ?, ?)
     ON CONFLICT(session_id, room) DO UPDATE SET last_skip_vote_at = excluded.last_skip_vote_at`,
    [sessionId, room, Date.now()],
  )
}

export async function savePlayback(room: Room, row: Omit<PlaybackRow, 'room'>) {
  await exec(
    `UPDATE playback SET spotify_uri = ?, title = ?, artist = ?,
     album_art = ?, duration_ms = ?, youtube_video_id = ?,
     youtube_duration_ms = ?, started_at = ?, paused = ?,
     paused_at = ?, request_id = ?,
     requester_session_id = ?, requester_nickname = ?,
     requester_avatar_id = ?, station_source = ? WHERE room = ?`,
    [
      row.spotify_uri,
      row.title,
      row.artist,
      row.album_art,
      row.duration_ms,
      row.youtube_video_id,
      row.youtube_duration_ms,
      row.started_at,
      row.paused,
      row.paused_at,
      row.request_id ?? null,
      row.requester_session_id ?? null,
      row.requester_nickname ?? null,
      row.requester_avatar_id ?? null,
      row.station_source ?? null,
      room,
    ],
  )
}

export async function setPausedState(room: Room, paused: boolean, pausedAt: number | null) {
  await exec(`UPDATE playback SET paused = ?, paused_at = ? WHERE room = ?`, [
    paused ? 1 : 0,
    pausedAt,
    room,
  ])
}

export async function shiftStartedAt(room: Room, startedAt: number) {
  await exec(`UPDATE playback SET started_at = ?, paused_at = NULL WHERE room = ?`, [
    startedAt,
    room,
  ])
}

export async function getPlayback(room: Room): Promise<PlaybackRow> {
  const row = firstRow<PlaybackRow>(await exec(`SELECT * FROM playback WHERE room = ?`, [room]))
  if (!row) {
    throw new Error(`Playback row missing for room ${room}`)
  }
  return row
}

export async function setPaused(room: Room, paused: boolean) {
  await exec(`UPDATE playback SET paused = ? WHERE room = ?`, [paused ? 1 : 0, room])
}

export async function addSkipVote(
  room: Room,
  trackKey: string,
  sessionId: string,
  nickname: string,
  avatarId: string,
): Promise<boolean> {
  const existing = firstRow(
    await exec(`SELECT 1 AS ok FROM skip_votes WHERE room = ? AND track_key = ? AND session_id = ?`, [
      room,
      trackKey,
      sessionId,
    ]),
  )
  if (existing) return false

  await exec(
    `INSERT INTO skip_votes (room, track_key, session_id, nickname, avatar_id, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
    [room, trackKey, sessionId, nickname, avatarId, Date.now()],
  )
  return true
}

export async function getSkipVoters(
  room: Room,
  trackKey: string,
): Promise<Array<{ sessionId: string; nickname: string; avatarId: string }>> {
  const rows = allRows<{
    session_id: string
    nickname: string | null
    avatar_id: string | null
  }>(
    await exec(
      `SELECT session_id, nickname, avatar_id FROM skip_votes WHERE room = ? AND track_key = ? ORDER BY created_at ASC`,
      [room, trackKey],
    ),
  )

  return rows.map((row) => ({
    sessionId: row.session_id,
    nickname: row.nickname?.trim() || 'Listener',
    avatarId: row.avatar_id || 'avatar-01',
  }))
}

export async function getSkipVoteCount(room: Room, trackKey: string): Promise<number> {
  const row = firstRow<{ count: number }>(
    await exec(`SELECT COUNT(*) as count FROM skip_votes WHERE room = ? AND track_key = ?`, [
      room,
      trackKey,
    ]),
  )
  return Number(row?.count ?? 0)
}

export async function clearSkipVotes(room: Room, trackKey?: string) {
  if (trackKey) {
    await exec(`DELETE FROM skip_votes WHERE room = ? AND track_key = ?`, [room, trackKey])
  } else {
    await exec(`DELETE FROM skip_votes WHERE room = ?`, [room])
  }
}

export async function upsertListenerStats(
  room: Room,
  sessionId: string,
  nickname: string,
  avatarId: string,
  field: 'requests' | 'votes_cast' | 'skip_votes' | 'likes_received',
  delta = 1,
) {
  await exec(
    `INSERT INTO listener_stats (room, session_id, nickname, avatar_id, requests, votes_cast, skip_votes, likes_received)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(room, session_id) DO UPDATE SET
       nickname = excluded.nickname,
       avatar_id = excluded.avatar_id,
       requests = listener_stats.requests + excluded.requests,
       votes_cast = listener_stats.votes_cast + excluded.votes_cast,
       skip_votes = listener_stats.skip_votes + excluded.skip_votes,
       likes_received = MAX(0, listener_stats.likes_received + excluded.likes_received)`,
    [
      room,
      sessionId,
      nickname,
      avatarId,
      field === 'requests' ? delta : 0,
      field === 'votes_cast' ? delta : 0,
      field === 'skip_votes' ? delta : 0,
      field === 'likes_received' ? delta : 0,
    ],
  )
}

export async function getTrackLikeCount(room: Room, trackKey: string): Promise<number> {
  const row = firstRow<{ count: number }>(
    await exec(`SELECT COUNT(*) as count FROM track_likes WHERE room = ? AND track_key = ?`, [
      room,
      trackKey,
    ]),
  )
  return Number(row?.count ?? 0)
}

export async function hasTrackLike(
  room: Room,
  trackKey: string,
  sessionId: string,
): Promise<boolean> {
  const row = firstRow(
    await exec(`SELECT 1 AS ok FROM track_likes WHERE room = ? AND track_key = ? AND session_id = ?`, [
      room,
      trackKey,
      sessionId,
    ]),
  )
  return Boolean(row)
}

export async function addTrackLike(
  room: Room,
  trackKey: string,
  sessionId: string,
  spotifyUri: string,
  requesterSessionId: string | null,
): Promise<boolean> {
  const existing = firstRow(
    await exec(`SELECT 1 AS ok FROM track_likes WHERE room = ? AND track_key = ? AND session_id = ?`, [
      room,
      trackKey,
      sessionId,
    ]),
  )
  if (existing) return false

  await exec(
    `INSERT INTO track_likes (room, track_key, session_id, spotify_uri, requester_session_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [room, trackKey, sessionId, spotifyUri, requesterSessionId, Date.now()],
  )
  return true
}

export async function removeTrackLike(
  room: Room,
  trackKey: string,
  sessionId: string,
): Promise<{
  removed: boolean
  spotifyUri: string | null
  requesterSessionId: string | null
}> {
  const row = firstRow<{ spotify_uri: string; requester_session_id: string | null }>(
    await exec(
      `SELECT spotify_uri, requester_session_id FROM track_likes WHERE room = ? AND track_key = ? AND session_id = ?`,
      [room, trackKey, sessionId],
    ),
  )

  if (!row) return { removed: false, spotifyUri: null, requesterSessionId: null }

  await exec(`DELETE FROM track_likes WHERE room = ? AND track_key = ? AND session_id = ?`, [
    room,
    trackKey,
    sessionId,
  ])
  return {
    removed: true,
    spotifyUri: row.spotify_uri,
    requesterSessionId: row.requester_session_id,
  }
}

export async function incrementTrackStats(
  room: Room,
  spotifyUri: string,
  title: string,
  artist: string,
  albumArt: string | null,
  delta: number,
  meta?: {
    durationMs?: number | null
    youtubeVideoId?: string | null
    youtubeDurationMs?: number | null
  },
) {
  if (delta === 0) return

  await exec(
    `INSERT INTO track_stats (room, spotify_uri, title, artist, album_art, likes, duration_ms, youtube_video_id, youtube_duration_ms)
     VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)
     ON CONFLICT(room, spotify_uri) DO UPDATE SET
       title = excluded.title,
       artist = excluded.artist,
       album_art = COALESCE(excluded.album_art, track_stats.album_art),
       duration_ms = COALESCE(excluded.duration_ms, track_stats.duration_ms),
       youtube_video_id = COALESCE(excluded.youtube_video_id, track_stats.youtube_video_id),
       youtube_duration_ms = COALESCE(excluded.youtube_duration_ms, track_stats.youtube_duration_ms)`,
    [
      room,
      spotifyUri,
      title,
      artist,
      albumArt,
      meta?.durationMs ?? null,
      meta?.youtubeVideoId ?? null,
      meta?.youtubeDurationMs ?? null,
    ],
  )

  await exec(`UPDATE track_stats SET likes = MAX(0, likes + ?) WHERE room = ? AND spotify_uri = ?`, [
    delta,
    room,
    spotifyUri,
  ])
}

export async function getTopLikedTracks(room: Room, limit = 10): Promise<TrackStatsRow[]> {
  return allRows<TrackStatsRow>(
    await exec(
      `SELECT room, spotify_uri, title, artist, album_art, likes, duration_ms, youtube_video_id, youtube_duration_ms
       FROM track_stats
       WHERE room = ? AND likes > 0
       ORDER BY likes DESC, title ASC
       LIMIT ?`,
      [room, limit],
    ),
  )
}

export async function getAllLikedTracks(room: Room): Promise<TrackStatsRow[]> {
  return allRows<TrackStatsRow>(
    await exec(
      `SELECT room, spotify_uri, title, artist, album_art, likes, duration_ms, youtube_video_id, youtube_duration_ms
       FROM track_stats
       WHERE room = ? AND likes > 0
       ORDER BY likes DESC, title ASC`,
      [room],
    ),
  )
}

export async function getLikedRotationCursor(room: Room): Promise<number> {
  const row = firstRow<{ cursor_index: number }>(
    await exec(`SELECT cursor_index FROM liked_rotation WHERE room = ?`, [room]),
  )
  return row?.cursor_index ?? 0
}

export async function setLikedRotationCursor(room: Room, cursorIndex: number) {
  await exec(
    `INSERT INTO liked_rotation (room, cursor_index) VALUES (?, ?)
     ON CONFLICT(room) DO UPDATE SET cursor_index = excluded.cursor_index`,
    [room, cursorIndex],
  )
}

export async function hasPendingRequestUri(room: Room, spotifyUri: string): Promise<boolean> {
  const row = firstRow(
    await exec(
      `SELECT 1 AS ok FROM requests WHERE room = ? AND spotify_uri = ? AND status = 'pending' LIMIT 1`,
      [room, spotifyUri],
    ),
  )
  return Boolean(row)
}

export const RECENTLY_PLAYED_MS = 45 * 60 * 1000

export async function markRecentlyPlayed(room: Room, spotifyUri: string) {
  await exec(
    `INSERT INTO recently_played (room, spotify_uri, played_at) VALUES (?, ?, ?)
     ON CONFLICT(room, spotify_uri) DO UPDATE SET played_at = excluded.played_at`,
    [room, spotifyUri, Date.now()],
  )
}

export async function wasRecentlyPlayed(
  room: Room,
  spotifyUri: string,
  withinMs = RECENTLY_PLAYED_MS,
): Promise<boolean> {
  return (await getRecentlyPlayedRemainingMs(room, spotifyUri, withinMs)) > 0
}

export async function getRecentlyPlayedRemainingMs(
  room: Room,
  spotifyUri: string,
  withinMs = RECENTLY_PLAYED_MS,
): Promise<number> {
  const row = firstRow<{ played_at: number }>(
    await exec(`SELECT played_at FROM recently_played WHERE room = ? AND spotify_uri = ?`, [
      room,
      spotifyUri,
    ]),
  )
  if (!row) return 0
  const remaining = withinMs - (Date.now() - row.played_at)
  return remaining > 0 ? remaining : 0
}

export async function pruneRecentlyPlayed(room: Room, olderThanMs = RECENTLY_PLAYED_MS * 2) {
  await exec(`DELETE FROM recently_played WHERE room = ? AND played_at < ?`, [
    room,
    Date.now() - olderThanMs,
  ])
}

function youtubeMatchCacheKey(title: string, artist: string): string {
  return `${title.trim().toLowerCase()}::${artist.trim().toLowerCase()}`
}

export async function getCachedYoutubeMatch(
  title: string,
  artist: string,
): Promise<{ videoId: string; durationMs: number } | null> {
  const row = firstRow<{ video_id: string; duration_ms: number }>(
    await exec(`SELECT video_id, duration_ms FROM youtube_match_cache WHERE cache_key = ?`, [
      youtubeMatchCacheKey(title, artist),
    ]),
  )
  if (!row) return null
  return { videoId: row.video_id, durationMs: row.duration_ms }
}

export async function setCachedYoutubeMatch(
  title: string,
  artist: string,
  videoId: string,
  durationMs: number,
) {
  await exec(
    `INSERT INTO youtube_match_cache (cache_key, title, artist, video_id, duration_ms, cached_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(cache_key) DO UPDATE SET
       video_id = excluded.video_id,
       duration_ms = excluded.duration_ms,
       cached_at = excluded.cached_at`,
    [youtubeMatchCacheKey(title, artist), title, artist, videoId, durationMs, Date.now()],
  )
}

export interface StatsRow {
  session_id: string
  nickname: string
  avatar_id: string
  requests: number
  votes_cast: number
  skip_votes: number
  likes_received: number
}

export interface ChatMessageRow {
  id: number
  room: string
  session_id: string
  nickname: string
  avatar_id: string
  text: string
  created_at: number
  track_title: string | null
  track_artist: string | null
}

export async function insertChatMessage(
  room: Room,
  sessionId: string,
  nickname: string,
  avatarId: string,
  text: string,
  createdAt = Date.now(),
  trackTitle: string | null = null,
  trackArtist: string | null = null,
): Promise<ChatMessageRow> {
  const result = await exec(
    `INSERT INTO chat_messages (room, session_id, nickname, avatar_id, text, created_at, track_title, track_artist)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [room, sessionId, nickname, avatarId, text, createdAt, trackTitle, trackArtist],
  )

  return {
    id: Number(result.lastInsertRowid),
    room,
    session_id: sessionId,
    nickname,
    avatar_id: avatarId,
    text,
    created_at: createdAt,
    track_title: trackTitle,
    track_artist: trackArtist,
  }
}

export async function pruneChatMessages(room: Room, keep = 1000) {
  await exec(
    `DELETE FROM chat_messages
     WHERE room = ?
       AND id NOT IN (
         SELECT id FROM (
           SELECT id FROM chat_messages WHERE room = ? ORDER BY id DESC LIMIT ?
         )
       )`,
    [room, room, keep],
  )
}

export async function listChatMessages(room: Room, limit = 1000): Promise<ChatMessageRow[]> {
  const rows = allRows<ChatMessageRow>(
    await exec(
      `SELECT id, room, session_id, nickname, avatar_id, text, created_at, track_title, track_artist
       FROM chat_messages
       WHERE room = ?
       ORDER BY id DESC
       LIMIT ?`,
      [room, limit],
    ),
  )
  return rows.reverse()
}

export async function getLeaderboard(room: Room, limit = 10) {
  const rows = allRows<StatsRow>(
    await exec(
      `SELECT session_id, nickname, avatar_id, requests, votes_cast, skip_votes, likes_received FROM listener_stats WHERE room = ?`,
      [room],
    ),
  )

  const mapEntries = (
    field: keyof Pick<StatsRow, 'requests' | 'votes_cast' | 'skip_votes' | 'likes_received'>,
  ) =>
    rows
      .filter((r) => Number(r[field]) > 0)
      .sort((a, b) => Number(b[field]) - Number(a[field]))
      .slice(0, limit)
      .map((r) => ({
        sessionId: r.session_id,
        nickname: r.nickname,
        avatarId: r.avatar_id,
        count: Number(r[field]),
      }))

  return {
    likesReceived: mapEntries('likes_received'),
    requests: mapEntries('requests'),
    votesCast: mapEntries('votes_cast'),
    skipVotes: mapEntries('skip_votes'),
  }
}
