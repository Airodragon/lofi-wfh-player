import { useEffect, useRef, useState } from 'react'
import type { WorkStatus } from '../../shared/radio'
import { WORK_STATUSES } from '../../shared/radio'
import { useRadio } from '../context/RadioProvider'

const LABELS: Record<WorkStatus, string> = {
  focusing: 'Focusing',
  break: 'On break',
  afk: 'AFK',
}

export function WorkStatusControl({ alwaysShow }: { alwaysShow?: boolean }) {
  const { workStatus, setWorkStatus } = useRadio()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [open])

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`glass items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-medium text-white/80 transition hover:bg-white/10 ${
          alwaysShow ? 'flex w-full justify-start' : 'hidden sm:flex'
        }`}
        title="Set working status"
      >
        {workStatus ? LABELS[workStatus] : 'Status'}
      </button>

      {open && (
        <div className="glass-strong absolute right-0 top-full z-50 mt-2 w-40 rounded-2xl p-2 shadow-2xl">
          {WORK_STATUSES.map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => {
                setWorkStatus(status)
                setOpen(false)
              }}
              className={`flex w-full rounded-xl px-3 py-2 text-left text-xs transition hover:bg-white/10 ${
                workStatus === status ? 'text-white' : 'text-white/70'
              }`}
            >
              {LABELS[status]}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setWorkStatus(null)
              setOpen(false)
            }}
            className="mt-1 flex w-full rounded-xl px-3 py-2 text-left text-xs text-white/45 hover:bg-white/10"
          >
            Clear
          </button>
        </div>
      )}
    </div>
  )
}
