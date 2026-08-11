export interface AvatarDef {
  id: string
  label: string
  url: string
}

const AVATAR_IDS = Array.from({ length: 36 }, (_, i) => String(i + 1).padStart(2, '0'))

export const avatars: AvatarDef[] = AVATAR_IDS.map((id) => ({
  id,
  label: `avatar-${id}`,
  url: `/avatars/avatar-${id}.svg`,
}))

export function getAvatarUrl(avatarId: string): string | null {
  return avatars.find((a) => a.id === avatarId)?.url ?? avatars[0]?.url ?? null
}

export function pickRandomAvatarId(): string {
  const list = avatars
  if (list.length === 0) return '01'
  return list[Math.floor(Math.random() * list.length)]!.id
}
