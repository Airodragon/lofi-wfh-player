type FeedbackVariant = 'success' | 'info' | 'error'

const styles: Record<
  FeedbackVariant,
  { wrap: string; icon: string; title: string; detail: string }
> = {
  success: {
    wrap: 'border-emerald-400/20 bg-emerald-500/10',
    icon: 'text-emerald-300',
    title: 'text-emerald-100',
    detail: 'text-emerald-200/70',
  },
  info: {
    wrap: 'border-white/10 bg-white/5',
    icon: 'text-white/50',
    title: 'text-white/90',
    detail: 'text-white/50',
  },
  error: {
    wrap: 'border-red-400/20 bg-red-500/10',
    icon: 'text-red-300',
    title: 'text-red-100',
    detail: 'text-red-200/70',
  },
}

export function InlineFeedback({
  variant,
  title,
  detail,
}: {
  variant: FeedbackVariant
  title: string
  detail?: string
}) {
  const s = styles[variant]

  return (
    <div
      className={`mt-3 flex gap-2.5 rounded-xl border px-3 py-2.5 ${s.wrap}`}
      role="status"
      aria-live="polite"
    >
      <FeedbackIcon variant={variant} className={`mt-0.5 h-4 w-4 shrink-0 ${s.icon}`} />
      <div className="min-w-0">
        <p className={`text-xs font-medium leading-snug ${s.title}`}>{title}</p>
        {detail && <p className={`mt-0.5 text-[11px] leading-snug ${s.detail}`}>{detail}</p>}
      </div>
    </div>
  )
}

function FeedbackIcon({ variant, className }: { variant: FeedbackVariant; className: string }) {
  if (variant === 'success') {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
        <path d="M20 6L9 17l-5-5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    )
  }

  if (variant === 'info') {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
        <path d="M12 16v-4M12 8h.01" strokeLinecap="round" />
        <circle cx="12" cy="12" r="9" />
      </svg>
    )
  }

  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v4M12 16h.01" strokeLinecap="round" />
    </svg>
  )
}
