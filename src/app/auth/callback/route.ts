import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseRouteAuthClient, isSupabaseConfigured } from '@/lib/supabase'
import { getAppBaseUrl } from '@/lib/security'

function getSafeNextPath(rawNext: string | null): string {
  if (!rawNext || !rawNext.startsWith('/') || rawNext.startsWith('//')) {
    return '/reset-password'
  }
  return rawNext
}

export async function GET(req: NextRequest) {
  const sp = new URL(req.url).searchParams
  const baseUrl = getAppBaseUrl(req)
  const nextPath = getSafeNextPath(sp.get('next'))

  const errorCode = sp.get('error_code') || sp.get('error')
  if (errorCode) {
    const errParam = errorCode.includes('expired') ? 'otp_expired' : 'invalid_link'
    return NextResponse.redirect(`${baseUrl}/reset-password?error=${errParam}`)
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.redirect(`${baseUrl}/reset-password?error=invalid_link`)
  }

  const code = sp.get('code')
  const tokenHash = sp.get('token_hash')
  const type = sp.get('type')

  const { supabase, applyCookies } = createSupabaseRouteAuthClient(req)

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (error) {
      const codeStr = String((error as any).code || error.message || '').toLowerCase()
      const errParam = codeStr.includes('expired') ? 'otp_expired' : 'invalid_link'
      return NextResponse.redirect(`${baseUrl}/reset-password?error=${errParam}`)
    }
    const res = NextResponse.redirect(`${baseUrl}${nextPath}`)
    return applyCookies(res)
  }

  if (tokenHash && type === 'recovery') {
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: 'recovery',
    })
    if (error) {
      const codeStr = String((error as any).code || error.message || '').toLowerCase()
      const errParam = codeStr.includes('expired') ? 'otp_expired' : 'invalid_link'
      return NextResponse.redirect(`${baseUrl}/reset-password?error=${errParam}`)
    }
    const res = NextResponse.redirect(`${baseUrl}${nextPath}`)
    return applyCookies(res)
  }

  // Fallback: if Supabase redirected without ?code (e.g. hash fragment handled on client),
  // forward cleanly to /reset-password without dropping hash in browser navigation.
  return NextResponse.redirect(`${baseUrl}${nextPath}`)
}
