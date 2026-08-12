import {
  CHAT_HISTORY_LIMIT,
  CHAT_MAX_LENGTH,
  type ChatMessage,
  type Room,
} from '../shared/radio.js'
import {
  insertChatMessage,
  listChatMessages,
  pruneChatMessages,
  type ChatMessageRow,
} from './db.js'
import { sanitizeChatText as sanitizeText, sanitizeNickname } from './validate.js'

function rowToMessage(row: ChatMessageRow): ChatMessage {
  return {
    id: row.id,
    room: row.room as Room,
    sessionId: row.session_id,
    nickname: row.nickname,
    avatarId: row.avatar_id,
    text: row.text,
    createdAt: row.created_at,
    trackTitle: row.track_title,
    trackArtist: row.track_artist,
  }
}

export function sanitizeChatText(raw: string): string | null {
  return sanitizeText(raw, CHAT_MAX_LENGTH)
}

export function appendChatMessage(
  room: Room,
  sessionId: string,
  nickname: string,
  avatarId: string,
  text: string,
  trackTitle: string | null = null,
  trackArtist: string | null = null,
): ChatMessage {
  const row = insertChatMessage(
    room,
    sessionId,
    sanitizeNickname(nickname),
    avatarId,
    text,
    Date.now(),
    trackTitle,
    trackArtist,
  )
  pruneChatMessages(room, CHAT_HISTORY_LIMIT)
  return rowToMessage(row)
}

export function listRecentChat(room: Room, limit = CHAT_HISTORY_LIMIT): ChatMessage[] {
  return listChatMessages(room, limit).map(rowToMessage)
}
