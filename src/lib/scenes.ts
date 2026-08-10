function basename(path: string): string {
  return path.split('/').pop()?.replace(/\.[^.]+$/, '') ?? path
}

function normalize(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function tokenize(name: string): Set<string> {
  const stop = new Set(['a', 'an', 'the', 'to', 'in', 'on', 'with', 'and', 'of', 'outside', 'inside'])
  return new Set(
    normalize(name)
      .split(' ')
      .filter((w) => w.length > 2 && !stop.has(w)),
  )
}

function matchScore(a: string, b: string): number {
  const aNorm = normalize(a)
  const bNorm = normalize(b)
  if (aNorm === bNorm) return 100
  if (aNorm.includes(bNorm) || bNorm.includes(aNorm)) return 80

  const aTokens = tokenize(a)
  const bTokens = tokenize(b)
  let overlap = 0
  for (const t of aTokens) {
    if (bTokens.has(t)) overlap++
  }
  return overlap * 15
}

function titleCase(name: string): string {
  return name
    .split(/[\s_-]+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
}

const videoModules = import.meta.glob('../../assets/videos/*.mp4', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>

const imageModules = import.meta.glob('../../assets/image/*.{jpg,jpeg,png,webp}', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>

const imageEntries = Object.entries(imageModules).map(([path, url]) => ({
  name: basename(path),
  url,
}))

export interface Scene {
  id: string
  label: string
  videoUrl: string
  imageUrl: string | null
}

function findBestImage(videoName: string): string | null {
  let bestUrl: string | null = null
  let bestScore = 0

  for (const { name, url } of imageEntries) {
    const score = matchScore(videoName, name)
    if (score > bestScore) {
      bestScore = score
      bestUrl = url
    }
  }

  return bestScore >= 15 ? bestUrl : imageEntries[0]?.url ?? null
}

export const scenes: Scene[] = Object.entries(videoModules)
  .map(([path, videoUrl]) => {
    const name = basename(path)
    const id = normalize(name).replace(/\s+/g, '-')
    return {
      id,
      label: titleCase(name),
      videoUrl,
      imageUrl: findBestImage(name),
    }
  })
  .sort((a, b) => a.label.localeCompare(b.label))

export const defaultSceneId = scenes[0]?.id ?? ''

export function getScene(id: string): Scene | undefined {
  return scenes.find((s) => s.id === id)
}
