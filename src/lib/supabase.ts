import { createClient, SupabaseClient } from '@supabase/supabase-js'
import { createServerClient, type CookieOptions } from '@supabase/ssr'
import { NextRequest, NextResponse } from 'next/server'

export const RECEIPTS_BUCKET = 'payment-receipts'

function getEnvUrl(): string {
  return (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '').trim()
}

function getEnvPublishableKey(): string {
  return (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    ''
  ).trim()
}

function getEnvServiceRoleKey(): string {
  // Strictly server-side: never read secret keys in client/browser context
  if (typeof window !== 'undefined') return ''
  return (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '').trim()
}

function isRealValue(val: string): boolean {
  return Boolean(
    val &&
      !val.includes('your-project-ref') &&
      !val.includes('your-supabase-') &&
      !val.includes('placeholder')
  )
}

export function isSupabaseConfigured(): boolean {
  const url = getEnvUrl()
  const pubKey = getEnvPublishableKey()
  const serviceKey = getEnvServiceRoleKey()
  return Boolean(
    url.startsWith('http') &&
      isRealValue(url) &&
      isRealValue(pubKey) &&
      isRealValue(serviceKey)
  )
}

let cachedAdminClient: SupabaseClient | null = null

/**
 * Strictly server-side Supabase Admin client (Service Role / Secret key).
 * Bypasses RLS inside authenticated Next.js API routes and manages Supabase Auth users.
 */
export function getSupabaseAdmin(): SupabaseClient {
  if (typeof window !== 'undefined') {
    throw new Error('Security violation: getSupabaseAdmin must only be called on the server.')
  }
  const url = getEnvUrl()
  const serviceKey = getEnvServiceRoleKey()
  if (!url || !serviceKey || !isRealValue(url) || !isRealValue(serviceKey)) {
    throw new Error(
      'Supabase server credentials missing. Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.'
    )
  }
  if (!cachedAdminClient) {
    cachedAdminClient = createClient(url, serviceKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    })
  }
  return cachedAdminClient
}

export interface PendingCookie {
  name: string
  value: string
  options: CookieOptions
}

/**
 * Creates a Supabase SSR Auth client bound to the incoming NextRequest's cookies
 * and records any auth session cookie mutations so API handlers can attach them to NextResponse.
 */
export function createSupabaseRouteAuthClient(req: NextRequest): {
  supabase: ReturnType<typeof createServerClient>
  applyCookies: <T extends NextResponse>(res: T) => T
} {
  const url = getEnvUrl()
  const pubKey = getEnvPublishableKey()
  const pendingCookies: PendingCookie[] = []

  const supabase = createServerClient(url, pubKey, {
    cookies: {
      getAll() {
        return req.cookies.getAll()
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => {
          pendingCookies.push({ name, value, options })
        })
      },
    },
  })

  return {
    supabase,
    applyCookies<T extends NextResponse>(res: T): T {
      pendingCookies.forEach(({ name, value, options }) => {
        res.cookies.set(name, value, options)
      })
      return res
    },
  }
}

export async function uploadReceiptToStorage(
  filename: string,
  buffer: Buffer,
  contentType: string
): Promise<void> {
  const sb = getSupabaseAdmin()
  const { error } = await sb.storage
    .from(RECEIPTS_BUCKET)
    .upload(filename, buffer, { contentType, upsert: false })

  if (error) {
    throw new Error(`Receipt upload failed: ${error.message}`)
  }
}

export async function deleteReceiptFromStorage(filename: string): Promise<void> {
  try {
    const sb = getSupabaseAdmin()
    await sb.storage.from(RECEIPTS_BUCKET).remove([filename])
  } catch {
    // Best-effort cleanup to prevent orphaned files after failed DB writes
  }
}

export async function downloadReceiptFromStorage(filename: string): Promise<Buffer | null> {
  const sb = getSupabaseAdmin()
  const { data, error } = await sb.storage.from(RECEIPTS_BUCKET).download(filename)
  if (error || !data) return null
  const arr = await data.arrayBuffer()
  return Buffer.from(arr)
}
