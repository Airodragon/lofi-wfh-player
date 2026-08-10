import { useEffect, useRef } from 'react'

interface RainDrop {
  x: number
  y: number
  length: number
  speed: number
  opacity: number
}

export function RainyCity() {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let animationId: number
    const drops: RainDrop[] = []

    const resize = () => {
      canvas.width = window.innerWidth
      canvas.height = window.innerHeight
    }

    const initDrops = () => {
      drops.length = 0
      const count = Math.floor((canvas.width * canvas.height) / 8000)
      for (let i = 0; i < count; i++) {
        drops.push(createDrop(true))
      }
    }

    const createDrop = (randomY = false): RainDrop => ({
      x: Math.random() * canvas.width,
      y: randomY ? Math.random() * canvas.height : -20,
      length: 12 + Math.random() * 18,
      speed: 8 + Math.random() * 12,
      opacity: 0.15 + Math.random() * 0.35,
    })

    const draw = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height)

      for (const drop of drops) {
        ctx.beginPath()
        ctx.strokeStyle = `rgba(180, 200, 255, ${drop.opacity})`
        ctx.lineWidth = 1
        ctx.moveTo(drop.x, drop.y)
        ctx.lineTo(drop.x - 1, drop.y + drop.length)
        ctx.stroke()

        drop.y += drop.speed
        drop.x -= drop.speed * 0.05

        if (drop.y > canvas.height) {
          Object.assign(drop, createDrop())
        }
      }

      animationId = requestAnimationFrame(draw)
    }

    resize()
    initDrops()
    draw()

    window.addEventListener('resize', () => {
      resize()
      initDrops()
    })

    return () => {
      cancelAnimationFrame(animationId)
      window.removeEventListener('resize', resize)
    }
  }, [])

  return (
    <div className="absolute inset-0 overflow-hidden">
      {/* Night sky */}
      <div className="absolute inset-0 bg-gradient-to-b from-[#0a0e1a] via-[#121828] to-[#0a0c14]" />

      {/* Distant city silhouette */}
      <svg
        className="absolute bottom-[18%] left-0 w-full opacity-70"
        viewBox="0 0 1200 200"
        preserveAspectRatio="none"
        aria-hidden
      >
        <path
          d="M0,200 L0,140 L40,140 L40,100 L80,100 L80,130 L120,130 L120,80 L160,80 L160,120 L200,120 L200,60 L250,60 L250,110 L300,110 L300,90 L340,90 L340,50 L380,50 L380,100 L420,100 L420,70 L460,70 L460,130 L500,130 L500,85 L540,85 L540,55 L580,55 L580,115 L620,115 L620,75 L660,75 L660,125 L700,125 L700,95 L740,95 L740,45 L780,45 L780,105 L820,105 L820,65 L860,65 L860,135 L900,135 L900,80 L940,80 L940,110 L980,110 L980,70 L1020,70 L1020,120 L1060,120 L1060,90 L1100,90 L1100,140 L1140,140 L1140,100 L1200,100 L1200,200 Z"
          fill="#0d1525"
        />
      </svg>

      {/* City lights */}
      {Array.from({ length: 30 }).map((_, i) => (
        <div
          key={i}
          className="absolute rounded-sm bg-cyan-300/30 blur-[1px]"
          style={{
            width: `${3 + (i % 3)}px`,
            height: `${4 + (i % 4)}px`,
            left: `${5 + (i * 3.2) % 90}%`,
            bottom: `${22 + (i * 1.7) % 12}%`,
            opacity: 0.4 + (i % 5) * 0.1,
          }}
        />
      ))}

      {/* Window frame overlay */}
      <div className="absolute inset-[6%] rounded-lg border border-white/5 shadow-[inset_0_0_80px_rgba(0,0,0,0.5)]" />

      {/* Rain canvas */}
      <canvas ref={canvasRef} className="absolute inset-0 pointer-events-none" aria-hidden />

      {/* Window condensation / glass effect */}
      <div className="absolute inset-0 bg-gradient-to-br from-white/[0.02] via-transparent to-blue-900/10" />

      {/* Wet reflection at bottom */}
      <div className="absolute bottom-0 left-0 right-0 h-[20%] bg-gradient-to-t from-[#0a1018]/80 to-transparent" />

      {/* Vignette */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_30%,rgba(0,0,0,0.6)_100%)]" />
    </div>
  )
}
