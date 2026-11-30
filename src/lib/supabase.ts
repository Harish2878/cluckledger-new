import { createClient, SupabaseClient } from '@supabase/supabase-js'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || ''
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || ''
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || ''

export function isSupabaseConfigured(): boolean {
  const url = supabaseUrl.trim()
  const key = (supabaseServiceRoleKey || supabaseAnonKey).trim()
  return Boolean(
    url &&
    key &&
    url.startsWith('http') &&
    !url.includes('your-project-ref') &&
    !url.includes('placeholder')
  )
}

let cachedAdminClient: SupabaseClient | null = null
let cachedBrowserClient: SupabaseClient | null = null

/**
 * Returns the Supabase server client (using Service Role Key for administrative operations,
 * or anon key if service role is omitted).
 */
export function getSupabaseAdmin(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null
  if (cachedAdminClient) return cachedAdminClient

  const key = supabaseServiceRoleKey.trim() || supabaseAnonKey.trim()
  cachedAdminClient = createClient(supabaseUrl.trim(), key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  })

  return cachedAdminClient
}

/**
 * Returns the Supabase client for browser/client-side subscriptions (Realtime).
 */
export function getSupabaseBrowserClient(): SupabaseClient | null {
  if (typeof window === 'undefined') {
    return getSupabaseAdmin()
  }
  if (!isSupabaseConfigured()) return null
  if (cachedBrowserClient) return cachedBrowserClient

  const key = supabaseAnonKey.trim() || supabaseServiceRoleKey.trim()
  cachedBrowserClient = createClient(supabaseUrl.trim(), key, {
    realtime: {
      params: {
        eventsPerSecond: 10,
      },
    },
  })

  return cachedBrowserClient
}
