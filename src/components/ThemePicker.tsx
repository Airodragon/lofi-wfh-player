import type { ThemeId } from '../hooks/useTheme'
import { themes } from '../themes'

interface ThemePickerProps {
  theme: ThemeId
  onThemeChange: (id: ThemeId) => void
}

export function ThemePicker({ theme, onThemeChange }: ThemePickerProps) {
  return (
    <div className="group flex items-center gap-2">
      <span className="text-xs text-white/40 opacity-0 transition group-hover:opacity-100">Theme</span>
      <div className="flex items-center gap-2">
        {themes.map((t) => (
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
            style={{
              background:
                t.id === 'cozy-study'
                  ? 'linear-gradient(135deg, #d4956a, #8b5a3c)'
                  : 'linear-gradient(135deg, #6b8cce, #2a3a5c)',
            }}
          />
        ))}
      </div>
    </div>
  )
}
