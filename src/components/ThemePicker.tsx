import type { ThemeId } from '../hooks/useTheme'

interface ThemePickerProps {
  theme: ThemeId
  onThemeChange: (id: ThemeId) => void
}

const THEME_META: { id: ThemeId; label: string; swatch: string }[] = [
  { id: 'cozy-study', label: 'Warm grade', swatch: 'linear-gradient(135deg, #d4956a, #8b5a3c)' },
  { id: 'rainy-city', label: 'Cool grade', swatch: 'linear-gradient(135deg, #6b8cce, #2a3a5c)' },
]

export function ThemePicker({ theme, onThemeChange }: ThemePickerProps) {
  return (
    <div className="group flex items-center gap-2">
      <span className="text-xs text-white/40 opacity-0 transition group-hover:opacity-100">Grade</span>
      <div className="flex items-center gap-2">
        {THEME_META.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-label={t.label}
            title={t.label}
            onClick={() => onThemeChange(t.id)}
            className={`h-3 w-3 rounded-full transition-all ${
              theme === t.id
                ? 'scale-125 ring-2 ring-white/50 ring-offset-2 ring-offset-transparent'
                : 'opacity-50 hover:opacity-100'
            }`}
            style={{ background: t.swatch }}
          />
        ))}
      </div>
    </div>
  )
}

/** Soft color grade over scene media — does not replace backgrounds. */
export function ThemeGradeOverlay({ themeId }: { themeId: ThemeId }) {
  const className =
    themeId === 'rainy-city'
      ? 'pointer-events-none absolute inset-0 z-[1] bg-[#1a2840]/25 mix-blend-soft-light'
      : 'pointer-events-none absolute inset-0 z-[1] bg-[#3d2418]/20 mix-blend-soft-light'

  return <div className={className} aria-hidden />
}
