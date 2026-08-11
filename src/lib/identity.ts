import { pickRandomAvatarId } from './avatars'
import { clearAuthToken, setAuthToken } from './api'

const SESSION_KEY = 'lofi_wfh_session'
const TOKEN_EXP_KEY = 'lofi_wfh_token_exp'
const NICKNAME_KEY = 'lofi_wfh_nickname'
const AVATAR_KEY = 'lofi_wfh_avatar'
const CUSTOM_NICK_KEY = 'lofi_wfh_custom_nick'

const ADJECTIVES = [
  'Midnight',
  'Cosmic',
  'Velvet',
  'Silent',
  'Golden',
  'Neon',
  'Lazy',
  'Dreamy',
  'Misty',
  'Cozy',
  'Stellar',
  'Hazy',
  'Soft',
  'Warm',
  'Chill',
  'Lunar',
  'Amber',
  'Dusky',
  'Quiet',
  'Sunny',
]

const CREATURES = [
  'Fox',
  'Owl',
  'Moth',
  'Cat',
  'Bear',
  'Wolf',
  'Deer',
  'Crow',
  'Hare',
  'Lynx',
  'Otter',
  'Koala',
  'Dragon',
  'Phoenix',
  'Kitsune',
  'Sprite',
  'Golem',
  'Kraken',
  'Dryad',
  'Raven',
]

const BLOCKLIST = ['fuck', 'shit', 'ass', 'bitch', 'damn']

export function getSessionId(): string {
  const id = localStorage.getItem(SESSION_KEY)
  if (!id) throw new Error('Session not initialized')
  return id
}

export function hasStoredSession(): boolean {
  const id = localStorage.getItem(SESSION_KEY)
  const token = localStorage.getItem('lofi_wfh_token')
  const exp = Number(localStorage.getItem(TOKEN_EXP_KEY) ?? 0)
  return Boolean(id && token && exp > Date.now())
}

export function saveSession(sessionId: string, token: string, expiresAt: number): void {
  localStorage.setItem(SESSION_KEY, sessionId)
  setAuthToken(token)
  localStorage.setItem(TOKEN_EXP_KEY, String(expiresAt))
}

export function clearSession(): void {
  localStorage.removeItem(SESSION_KEY)
  localStorage.removeItem(TOKEN_EXP_KEY)
  clearAuthToken()
}

function generateUsername(): string {
  const adj = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)]!
  const creature = CREATURES[Math.floor(Math.random() * CREATURES.length)]!
  return `${adj}${creature}`
}

export function getAvatarId(): string {
  let id = localStorage.getItem(AVATAR_KEY)
  if (!id) {
    id = pickRandomAvatarId()
    localStorage.setItem(AVATAR_KEY, id)
  }
  return id
}

export function getGeneratedNickname(): string {
  let nick = localStorage.getItem(NICKNAME_KEY)
  if (!nick) {
    nick = generateUsername()
    localStorage.setItem(NICKNAME_KEY, nick)
  }
  return nick
}

export function getCustomNickname(): string | null {
  return localStorage.getItem(CUSTOM_NICK_KEY)
}

export function getDisplayNickname(): string {
  return getCustomNickname() ?? getGeneratedNickname()
}

export function setCustomNickname(raw: string): { ok: boolean; error?: string } {
  const trimmed = raw.trim().slice(0, 20)
  if (!trimmed) return { ok: false, error: 'Nickname cannot be empty' }
  const lower = trimmed.toLowerCase()
  if (BLOCKLIST.some((w) => lower.includes(w))) {
    return { ok: false, error: 'Please choose a different nickname' }
  }
  localStorage.setItem(CUSTOM_NICK_KEY, trimmed)
  return { ok: true }
}

export function getIdentity() {
  return {
    sessionId: getSessionId(),
    nickname: getDisplayNickname(),
    avatarId: getAvatarId(),
  }
}
