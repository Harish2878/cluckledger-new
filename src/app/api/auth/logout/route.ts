import { NextRequest, NextResponse } from 'next/server'
import { SESSION_COOKIE_CONFIG } from '@/lib/auth'
import { createSupabaseRouteAuthClient, isSupabaseConfigured } from '@/lib/supabase'

export async function POST(req: NextRequest) {
  let res = NextResponse.json({ success: true })

  if (isSupabaseConfigured()) {
    try {
      const { supabase, applyCookies } = createSupabaseRouteAuthClient(req)
      await supabase.auth.signOut()
      res = applyCookies(res)
    } catch {
      // Clear local session cookie regardless
    }
  }

  res.cookies.set(SESSION_COOKIE_CONFIG.name, '', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  })
  return res
}
