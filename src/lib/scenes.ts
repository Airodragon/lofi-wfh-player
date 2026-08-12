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
  'art-working-from-home': 'Working From Home',
}

/** Still reserved as the default room background — not used as a video low-power pair */
const DEFAULT_SCENE_ID = 'art-working-from-home'
const RESERVED_IMAGE_NAMES = new Set(['working from home'])

// Lazy map: path → () => Promise<string>
// Using eager:false so video files are NOT bundled into the initial JS payload.
// The URL is resolved on demand (scene change / first render of that scene).
const videoModulesLazy = import.meta.glob('../../assets/videos/*.mp4', {
  eager: false,
  query: '?url',
  import: 'default',
}) as Record<string, () => Promise<string>>

// Images remain eager because they are small and needed immediately for
// scene thumbnails and the default WFH still on first paint.
const imageModules = import.meta.glob('../../assets/image/*.{jpg,jpeg,png,webp}', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>

/** Resolve a lazy video URL (returns cached value after first load). */
const resolvedVideoUrls = new Map<string, string>()
export async function resolveVideoUrl(path: string): Promise<string | null> {
  const cached = resolvedVideoUrls.get(path)
  if (cached) return cached
  const loader = videoModulesLazy[path]
  if (!loader) return null
  try {
    const url = await loader()
    resolvedVideoUrls.set(path, url)
    return url
  } catch {
    return null
  }
}

// Build a synchronous path→basename map so we can construct Scene objects
// without eagerly loading the video data.
const videoModules: Record<string, string> = Object.fromEntries(
  Object.keys(videoModulesLazy).map((path) => [path, path]),
)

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
    if (RESERVED_IMAGE_NAMES.has(normalize(name))) continue
    const score = matchScore(videoName, name)
    if (score > bestScore) {
      bestScore = score
      bestUrl = url
    }
  }

  const fallback = imageEntries.find(({ name }) => !RESERVED_IMAGE_NAMES.has(normalize(name)))
  return bestScore >= 15 ? bestUrl : fallback?.url ?? null
}

const videoScenes: Scene[] = Object.entries(videoModules).map(([path]) => {
  const name = basename(path)
  const id = normalize(name).replace(/\s+/g, '-')
  return {
    id,
    label: SCENE_LABELS[id] ?? titleCase(name),
    // videoUrl stores the module path; BackgroundMedia resolves it lazily via resolveVideoUrl()
    videoUrl: path,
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

export const scenes: Scene[] = [...videoScenes, ...imageOnlyScenes].sort((a, b) => {
  if (a.id === DEFAULT_SCENE_ID) return -1
  if (b.id === DEFAULT_SCENE_ID) return 1
  return a.label.localeCompare(b.label)
})

export const defaultSceneId =
  scenes.find((s) => s.id === DEFAULT_SCENE_ID)?.id ?? scenes[0]?.id ?? ''


export function getScene(id: string): Scene | undefined {
  return scenes.find((s) => s.id === id)
}
