'use client'

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'

export type ThemeMode = 'light' | 'dark'

const ACTIVE_THEME_KEY = 'cluckledger:theme:active'
const GUEST_THEME_KEY = 'cluckledger:theme:guest'
const userThemeKey = (userId: string) => `cluckledger:theme:user:${userId}`

interface ThemeContextValue {
  theme: ThemeMode
  setTheme: (next: ThemeMode) => void
  toggleTheme: () => void
  syncUserScope: (userId: string | null) => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

function applyThemeToDom(mode: ThemeMode) {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  const isDark = mode === 'dark'
  root.classList.toggle('dark', isDark)
  root.setAttribute('data-theme', mode)
  root.style.colorScheme = mode
  root.style.backgroundColor = isDark ? '#081220' : '#f4f7fb'

  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) {
    meta.setAttribute('content', isDark ? '#081220' : '#0b192c')
  }
}

function readStoredTheme(key: string): ThemeMode | null {
  try {
    const val = window.localStorage.getItem(key)
    return val === 'dark' || val === 'light' ? val : null
  } catch {
    return null
  }
}

function writeStoredTheme(key: string, mode: ThemeMode) {
  try {
    window.localStorage.setItem(key, mode)
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>('light')
  const [activeUserId, setActiveUserId] = useState<string | null>(null)

  useEffect(() => {
    const initial =
      readStoredTheme(ACTIVE_THEME_KEY) ||
      (document.documentElement.classList.contains('dark') ? 'dark' : 'light')
    setThemeState(initial)
    applyThemeToDom(initial)
  }, [])

  const setTheme = useCallback(
    (next: ThemeMode) => {
      setThemeState(next)
      applyThemeToDom(next)
      writeStoredTheme(ACTIVE_THEME_KEY, next)
      if (activeUserId) {
        writeStoredTheme(userThemeKey(activeUserId), next)
      } else {
        writeStoredTheme(GUEST_THEME_KEY, next)
      }
    },
    [activeUserId]
  )

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'dark' ? 'light' : 'dark')
  }, [theme, setTheme])

  const syncUserScope = useCallback((userId: string | null) => {
    setActiveUserId(userId)
    if (userId) {
      const savedForUser = readStoredTheme(userThemeKey(userId))
      if (savedForUser) {
        setThemeState(savedForUser)
        applyThemeToDom(savedForUser)
        writeStoredTheme(ACTIVE_THEME_KEY, savedForUser)
      } else {
        const current = readStoredTheme(ACTIVE_THEME_KEY) || 'light'
        setThemeState(current)
        applyThemeToDom(current)
        writeStoredTheme(userThemeKey(userId), current)
      }
    } else {
      const guestTheme = readStoredTheme(GUEST_THEME_KEY) || 'light'
      setThemeState(guestTheme)
      applyThemeToDom(guestTheme)
      writeStoredTheme(ACTIVE_THEME_KEY, guestTheme)
    }
  }, [])

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme, syncUserScope }}>
      {children}
    </ThemeContext.Provider>
  )
}

export function useTheme() {
  const ctx = useContext(ThemeContext)
  if (!ctx) {
    throw new Error('useTheme must be used inside ThemeProvider')
  }
  return ctx
}
