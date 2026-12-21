import { NextRequest, NextResponse } from 'next/server'
import {
  extractRawSessionToken,
  revokeSessionToken,
  SESSION_COOKIE_CONFIG,
} from '@/lib/auth'
import { createSupabaseRouteAuthClient, isSupabaseConfigured } from '@/lib/supabase'
import {
  assertSameOrigin,
  PRIVATE_NO_STORE_HEADERS,
  shouldUseSecureCookie,
} from '@/lib/security'

export async function POST(req: NextRequest) {
  const originCheck = assertSameOrigin(req)
  if (!originCheck.ok) {
    return NextResponse.json(
      { error: 'Forbidden request origin.' },
      { status: 403, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  let res = NextResponse.json({ success: true }, { headers: PRIVATE_NO_STORE_HEADERS })

  if (isSupabaseConfigured()) {
    try {
      const { supabase, applyCookies } = createSupabaseRouteAuthClient(req)
      await supabase.auth.signOut({ scope: 'global' })
      res = applyCookies(res)
    } catch {
      // Clear cookies regardless of remote sign-out error
    }
  } else {
    revokeSessionToken(extractRawSessionToken(req))
  }

  res.cookies.set(SESSION_COOKIE_CONFIG.name, '', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: shouldUseSecureCookie(req),
    maxAge: 0,
  })
  return res
}
