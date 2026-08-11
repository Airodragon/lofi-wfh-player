import { useEffect, useRef } from 'react'
import { getScene } from '../lib/scenes'

interface BackgroundMediaProps {
  sceneId: string
  lowPowerMode: boolean
}

export function BackgroundMedia({ sceneId, lowPowerMode }: BackgroundMediaProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const scene = getScene(sceneId)

  useEffect(() => {
    const video = videoRef.current
    if (!video || lowPowerMode || !scene?.videoUrl) return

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
  }, [sceneId, lowPowerMode, scene?.videoUrl])

  if (!scene) {
    return <div className="absolute inset-0 bg-[#0a0a0a]" />
  }

  const showImage = scene.kind === 'image' || (lowPowerMode && scene.imageUrl)
  const imageSrc = scene.imageUrl

  return (
    <div className="absolute inset-0 overflow-hidden bg-[#0a0a0a]">
      {showImage && imageSrc ? (
        <img
          src={imageSrc}
          alt=""
          className="absolute inset-0 h-full w-full scale-105 object-cover"
          draggable={false}
        />
      ) : scene.videoUrl ? (
        <video
          ref={videoRef}
          key={scene.videoUrl}
          autoPlay
          loop
          muted
          playsInline
          disablePictureInPicture
          preload="auto"
          className="absolute inset-0 h-full w-full scale-105 object-cover"
          src={scene.videoUrl}
        />
      ) : null}

      <div className="absolute inset-0 bg-black/25" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_45%,rgba(0,0,0,0.5)_100%)]" />
      <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-black/20" />
    </div>
  )
}
