import { useEffect, useRef, useState } from 'react'
import { getScene, resolveVideoUrl } from '../lib/scenes'

interface BackgroundMediaProps {
  sceneId: string
  lowPowerMode: boolean
}

export function BackgroundMedia({ sceneId, lowPowerMode }: BackgroundMediaProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const scene = getScene(sceneId)
  // Resolved video URL (loaded lazily when the scene is a video and not in low-power mode)
  const [resolvedVideoUrl, setResolvedVideoUrl] = useState<string | null>(null)

  // Resolve the video URL lazily when needed
  useEffect(() => {
    if (lowPowerMode || scene?.kind !== 'video' || !scene.videoUrl) {
      setResolvedVideoUrl(null)
      return
    }
    let cancelled = false
    void resolveVideoUrl(scene.videoUrl).then((url) => {
      if (!cancelled) setResolvedVideoUrl(url)
    })
    return () => {
      cancelled = true
    }
  }, [sceneId, lowPowerMode, scene?.kind, scene?.videoUrl])

  useEffect(() => {
    const video = videoRef.current
    if (!video || lowPowerMode || !resolvedVideoUrl) return

    video.muted = true
    video.defaultMuted = true
    video.volume = 0

    const play = async () => {
      try {
        await video.play()
      } catch {
        // Autoplay may require user interaction in some browsers
      }
    }

    play()
  }, [sceneId, lowPowerMode, resolvedVideoUrl])

  if (!scene) {
    return <div className="absolute inset-0 bg-[#0a0a0a]" />
  }

  const showImage = scene.kind === 'image' || (lowPowerMode && scene.imageUrl) || !resolvedVideoUrl
  const imageSrc = scene.imageUrl
  const isStill = scene.kind === 'image' || !resolvedVideoUrl

  return (
    <div className="absolute inset-0 overflow-hidden bg-[#1a1210]">
      {showImage && imageSrc ? (
        isStill ? (
          <>
            {/* Edge-to-edge fill — blurred cover removes letterbox bars */}
            <img
              src={imageSrc}
              alt=""
              aria-hidden
              className="absolute inset-0 h-full w-full scale-110 object-cover object-center blur-2xl brightness-90"
              draggable={false}
            />
            {/* Full composition, uncropped */}
            <img
              src={imageSrc}
              alt=""
              className="absolute inset-0 h-full w-full object-contain object-cover"
              draggable={false}
            />
          </>
        ) : (
          <img
            src={imageSrc}
            alt=""
            className="absolute inset-0 h-full w-full object-cover object-cover"
            draggable={false}
          />
        )
      ) : resolvedVideoUrl ? (
        <video
          ref={videoRef}
          key={resolvedVideoUrl}
          autoPlay
          loop
          muted
          playsInline
          disablePictureInPicture
          preload="auto"
          className="absolute inset-0 h-full w-full object-cover object-center"
          src={resolvedVideoUrl}
        />
      ) : null}

      {isStill ? (
        <>
          <div className="absolute inset-0 bg-black/5" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/15 via-transparent to-transparent" />
        </>
      ) : (
        <>
          <div className="absolute inset-0 bg-black/20" />
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_50%,rgba(0,0,0,0.35)_100%)]" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/30 via-transparent to-black/15" />
        </>
      )}
    </div>
  )
}
