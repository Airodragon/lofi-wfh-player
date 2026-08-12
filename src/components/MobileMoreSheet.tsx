import { useEffect, useState } from 'react'

/** Bottom sheet host for mobile — collapses secondary panels behind a More menu. */
export function MobileMoreSheet({
  children,
}: {
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <div className="sm:hidden">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="glass rounded-full px-3 py-1.5 text-xs font-medium text-white/80"
      >
        More
      </button>

      {open && (
        <div className="fixed inset-0 z-[90] flex flex-col justify-end bg-black/50 backdrop-blur-sm">
          <button
            type="button"
            aria-label="Close"
            className="flex-1"
            onClick={() => setOpen(false)}
          />
          <div className="glass-strong max-h-[70vh] overflow-y-auto rounded-t-3xl p-4 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-sm font-semibold text-white">Room tools</p>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-full px-3 py-1 text-xs text-white/60"
              >
                Close
              </button>
            </div>
            <div className="flex flex-col gap-2">{children}</div>
          </div>
        </div>
      )}
    </div>
  )
}
