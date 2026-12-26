'use client'

import React from 'react'
import { Moon, Sun } from 'lucide-react'
import { useTheme } from '@/components/theme/ThemeProvider'

interface ThemeToggleProps {
  className?: string
  showLabelsOnMobile?: boolean
}

/**
 * Two-option Light Mode / Dark Mode segmented toggle.
 * Switches instantly without page reload and persists per-user.
 */
export default function ThemeToggle({
  className = '',
  showLabelsOnMobile = false,
}: ThemeToggleProps) {
  const { theme, setTheme } = useTheme()

  return (
    <div
      role="group"
      aria-label="Theme Mode"
      className={`inline-flex items-center p-0.5 rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-[#0f1f36] shrink-0 ${className}`}
    >
      <button
        type="button"
        onClick={() => setTheme('light')}
        aria-pressed={theme === 'light'}
        aria-label="Light Mode"
        title="Light Mode"
        className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-[10px] text-[11px] font-bold transition ${
          theme === 'light'
            ? 'bg-white text-[#0b192c] shadow-xs'
            : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
        }`}
      >
        <Sun className="w-3.5 h-3.5 text-amber-500 shrink-0" />
        <span className={showLabelsOnMobile ? 'inline' : 'hidden sm:inline'}>Light</span>
      </button>
      <button
        type="button"
        onClick={() => setTheme('dark')}
        aria-pressed={theme === 'dark'}
        aria-label="Dark Mode"
        title="Dark Mode"
        className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-[10px] text-[11px] font-bold transition ${
          theme === 'dark'
            ? 'bg-[#162b4d] text-white shadow-xs ring-1 ring-blue-400/30'
            : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
        }`}
      >
        <Moon className="w-3.5 h-3.5 text-blue-500 dark:text-blue-400 shrink-0" />
        <span className={showLabelsOnMobile ? 'inline' : 'hidden sm:inline'}>Dark</span>
      </button>
    </div>
  )
}
