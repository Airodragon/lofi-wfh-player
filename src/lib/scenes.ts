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

/** Friendlier labels for auto-detected asset filenames */
const SCENE_LABELS: Record<string, string> = {
  'rain-on-window': 'Rain on Window',
  treehouse: 'Forest Treehouse',
  'animestyle-cozy-home-with-rain-outside': 'Anime Cozy Rain',
  'girl-on-mountain-drinking-coffee-looking-to-city-in-sunset': 'Mountain Sunset',
  'mornign-vibes-in-cozy-old-home': 'Morning Cozy Home',
  'rain-outside-cozy-home': 'Rainy Cozy Home',
  'snow-outside-warm-inside-home': 'Snowy Warm Home',
  'art-lofi-anime-bedroom-sunset': 'Bedroom Sunset',
  'art-lofi-anime-city-night': 'City Night',
  'art-lofi-anime-study-rain': 'Study Session Rain',
  'art-lofi-anime-train-night': 'Midnight Train',
  'art-lofi-anime-rooftop-dawn': 'Rooftop Dawn',
  'art-boy-looking-out-to-city': 'City Window View',
  'art-smoking-and-thinking': 'Late Night Thoughts',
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
  path,
}))

export interface Scene {
  id: string
  label: string
  videoUrl: string | null
  imageUrl: string | null
  kind: 'video' | 'image'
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

const videoScenes: Scene[] = Object.entries(videoModules).map(([path, videoUrl]) => {
  const name = basename(path)
  const id = normalize(name).replace(/\s+/g, '-')
  return {
    id,
    label: SCENE_LABELS[id] ?? titleCase(name),
    videoUrl,
    imageUrl: findBestImage(name),
    kind: 'video' as const,
  }
})

// Standalone artistic stills (no matching video) — anime / lo-fi wallpapers
const usedImageUrls = new Set(videoScenes.map((s) => s.imageUrl).filter(Boolean))

const imageOnlyScenes: Scene[] = imageEntries
  .filter(({ url }) => !usedImageUrls.has(url))
  .map(({ name, url }) => {
    const id = `art-${normalize(name).replace(/\s+/g, '-')}`
    return {
      id,
      label: SCENE_LABELS[id] ?? titleCase(name),
      videoUrl: null,
      imageUrl: url,
      kind: 'image' as const,
    }
  })

export const scenes: Scene[] = [...videoScenes, ...imageOnlyScenes].sort((a, b) =>
  a.label.localeCompare(b.label),
)

export const defaultSceneId = scenes[0]?.id ?? ''

export function getScene(id: string): Scene | undefined {
  return scenes.find((s) => s.id === id)
}
