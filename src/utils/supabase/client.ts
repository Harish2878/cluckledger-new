import { createBrowserClient } from '@supabase/ssr'
import type { SupabaseClient } from '@supabase/supabase-js'

function getBrowserConfig() {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim()
  const key = (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
  ).trim()
  return { url, key }
}

export function isSupabaseBrowserConfigured(): boolean {
  const { url, key } = getBrowserConfig()
  return Boolean(
    url &&
      key &&
      url.startsWith('http') &&
      !url.includes('your-project-ref') &&
      !key.includes('your-supabase-')
  )
}

let cachedBrowserClient: SupabaseClient | null = null

export const createClient = () => {
  if (cachedBrowserClient) return cachedBrowserClient
  const { url, key } = getBrowserConfig()
  if (!url || !key) {
    throw new Error('Supabase browser client missing NEXT_PUBLIC_SUPABASE_URL or publishable key.')
  }
  cachedBrowserClient = createBrowserClient(url, key)
  return cachedBrowserClient
}

export function getSafeBrowserClient(): SupabaseClient | null {
  if (typeof window === 'undefined' || !isSupabaseBrowserConfigured()) return null
  return createClient()
}

export function resetBrowserClient(): void {
  cachedBrowserClient = null
}
