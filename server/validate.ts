const BLOCKLIST = ['fuck', 'shit', 'ass', 'bitch', 'damn']

const VALID_AVATAR_IDS = new Set(
  Array.from({ length: 36 }, (_, i) => String(i + 1).padStart(2, '0')),
)

export function validateNickname(nickname: string): { ok: boolean; error?: string } {
  const trimmed = nickname.trim().slice(0, 20)
  if (!trimmed) return { ok: false, error: 'Nickname cannot be empty' }
  if (!/^[\w\s-]+$/u.test(trimmed)) {
    return { ok: false, error: 'Nickname contains invalid characters' }
  }
  const lower = trimmed.toLowerCase()
  if (BLOCKLIST.some((w) => lower.includes(w))) {
    return { ok: false, error: 'Please choose a different nickname' }
  }
  return { ok: true }
}

export function validateAvatarId(avatarId: string): boolean {
  return VALID_AVATAR_IDS.has(avatarId)
}

export function sanitizeNickname(nickname: string): string {
  return nickname.trim().slice(0, 20)
}

export function sanitizeChatText(raw: string, maxLength: number): string | null {
  const text = raw.replace(/\s+/g, ' ').trim().slice(0, maxLength)
  if (!text) return null
  return text
}
