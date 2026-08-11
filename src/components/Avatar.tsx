import { getAvatarUrl } from '../lib/avatars'

export function AvatarImage({
  avatarId,
  className = 'h-8 w-8 rounded-full object-cover ring-1 ring-white/20',
  alt = '',
}: {
  avatarId: string
  className?: string
  alt?: string
}) {
  const url = getAvatarUrl(avatarId)
  if (!url) {
    return (
      <span
        className={`inline-flex items-center justify-center bg-white/10 text-xs text-white/60 ${className}`}
      >
        ?
      </span>
    )
  }
  return <img src={url} alt={alt} className={className} draggable={false} />
}
