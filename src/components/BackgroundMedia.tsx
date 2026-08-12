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
  const isStill = scene.kind === 'image'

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
          className="absolute inset-0 h-full w-full object-cover object-center"
          src={scene.videoUrl}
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
