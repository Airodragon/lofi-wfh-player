export function CozyStudy() {
  return (
    <div className="absolute inset-0 overflow-hidden">
      {/* Sky gradient through window */}
      <div className="absolute inset-0 bg-gradient-to-b from-[#1a1520] via-[#2a1f28] to-[#1a1218]" />

      {/* Warm wall */}
      <div className="absolute inset-0 bg-gradient-to-br from-[#3d2a22]/80 via-[#2a1e18]/60 to-[#1a1210]/90" />

      {/* Window frame */}
      <div className="absolute right-[8%] top-[12%] h-[55%] w-[38%] rounded-sm border-[6px] border-[#2a2018] bg-[#0f1525] shadow-2xl">
        <div className="absolute inset-2 overflow-hidden rounded-sm bg-gradient-to-b from-[#1a2540] via-[#253560] to-[#1a2035]">
          {/* City bokeh lights */}
          {Array.from({ length: 24 }).map((_, i) => (
            <div
              key={i}
              className="absolute rounded-full bg-amber-200/40 blur-sm animate-pulse"
              style={{
                width: `${4 + (i % 5) * 3}px`,
                height: `${4 + (i % 5) * 3}px`,
                left: `${(i * 17) % 90}%`,
                top: `${55 + (i * 7) % 35}%`,
                animationDelay: `${i * 0.3}s`,
                animationDuration: `${2 + (i % 4)}s`,
              }}
            />
          ))}
          {/* Moon */}
          <div className="absolute right-[15%] top-[12%] h-10 w-10 rounded-full bg-amber-100/20 blur-md" />
          <div className="absolute right-[16%] top-[14%] h-6 w-6 rounded-full bg-amber-50/70" />
        </div>
        {/* Window cross bars */}
        <div className="absolute left-1/2 top-0 h-full w-1 -translate-x-1/2 bg-[#2a2018]" />
        <div className="absolute left-0 top-1/2 h-1 w-full -translate-y-1/2 bg-[#2a2018]" />
      </div>

      {/* Desk silhouette */}
      <div className="absolute bottom-0 left-0 right-0 h-[28%] bg-gradient-to-t from-[#1a1008] via-[#251810]/90 to-transparent" />
      <div className="absolute bottom-[22%] left-[10%] h-3 w-[45%] rounded-sm bg-[#2a1a10]/80 shadow-lg" />

      {/* Lamp */}
      <div className="absolute bottom-[24%] left-[8%]">
        <div className="h-28 w-1 bg-[#3d2a18]" />
        <div className="absolute -top-2 left-1/2 h-8 w-14 -translate-x-1/2 rounded-t-full bg-[#4a3520] shadow-lg" />
        <div
          className="absolute -top-6 left-1/2 h-32 w-32 -translate-x-1/2 rounded-full bg-amber-400/15 blur-2xl animate-pulse"
          style={{ animationDuration: '4s' }}
        />
        <div
          className="absolute -top-4 left-1/2 h-20 w-20 -translate-x-1/2 rounded-full bg-orange-300/10 blur-xl"
          style={{ animationDuration: '3s' }}
        />
      </div>

      {/* Plant silhouette */}
      <div className="absolute bottom-[22%] right-[12%]">
        <div className="h-16 w-12 rounded-t-full bg-[#1a3020]/60" />
        <div className="mx-auto h-8 w-10 rounded-b-lg bg-[#2a1810]/80" />
      </div>

      {/* Floating particles (dust in lamplight) */}
      {Array.from({ length: 12 }).map((_, i) => (
        <div
          key={`dust-${i}`}
          className="absolute rounded-full bg-amber-200/20 animate-pulse"
          style={{
            width: '2px',
            height: '2px',
            left: `${15 + (i * 5) % 30}%`,
            bottom: `${25 + (i * 3) % 15}%`,
            animationDelay: `${i * 0.5}s`,
            animationDuration: `${3 + (i % 3)}s`,
          }}
        />
      ))}

      {/* Vignette */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_40%,rgba(0,0,0,0.55)_100%)]" />
    </div>
  )
}
