import { NextRequest, NextResponse } from 'next/server'
import { authenticateUser, isUsingSupabase } from '@/lib/db'
import { signSessionToken, SESSION_COOKIE_CONFIG } from '@/lib/auth'

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const username = String(body.username || body.email || '').trim()
    const password = String(body.password || '')
    const rememberMe = Boolean(body.rememberMe)

    if (!username || !password) {
      return NextResponse.json({ error: 'Username and password are required.' }, { status: 400 })
    }

    const { user, applyCookies } = await authenticateUser(username, password, req)
    if (!user) {
      return NextResponse.json({ error: 'Invalid username or password.' }, { status: 401 })
    }

    const res = NextResponse.json({ success: true, user })

    if (isUsingSupabase()) {
      // Strictly issue genuine Supabase Auth SSR cookies (no legacy cs_session token)
      return applyCookies ? applyCookies(res) : res
    }

    // Local SQLite fallback session cookie
    const token = signSessionToken(user.id, user.username, user.role, user.hotelId || null, rememberMe)
    const cookieOpts: any = {
      httpOnly: SESSION_COOKIE_CONFIG.httpOnly,
      sameSite: SESSION_COOKIE_CONFIG.sameSite,
      path: SESSION_COOKIE_CONFIG.path,
    }
    if (rememberMe) {
      cookieOpts.maxAge = SESSION_COOKIE_CONFIG.rememberMaxAge
    }

    res.cookies.set(SESSION_COOKIE_CONFIG.name, token, cookieOpts)
    return res
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Authentication failed' }, { status: 500 })
  }
}
