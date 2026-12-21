import { NextRequest, NextResponse } from 'next/server'
import { authenticateUser, isUsingSupabase, recordAuditLog } from '@/lib/db'
import {
  buildSessionCookieOptions,
  SESSION_COOKIE_CONFIG,
  signSessionToken,
} from '@/lib/auth'
import {
  assertSameOrigin,
  checkRateLimit,
  getClientIp,
  PRIVATE_NO_STORE_HEADERS,
  rateLimitResponse,
  safeJsonError,
  sanitizeText,
} from '@/lib/security'

export async function POST(req: NextRequest) {
  const originCheck = assertSameOrigin(req)
  if (!originCheck.ok) {
    return NextResponse.json(
      { error: 'Forbidden request origin.' },
      { status: 403, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  const ip = getClientIp(req)
  const ipLimit = checkRateLimit(`login:ip:${ip}`, 20, 15 * 60 * 1000)
  if (!ipLimit.allowed) {
    return rateLimitResponse(
      ipLimit.retryAfterSeconds,
      'Too many login attempts. Please wait before trying again.'
    )
  }

  try {
    const body = await req.json()
    const username = sanitizeText(body.username || body.email || '', 120)
    const password = typeof body.password === 'string' ? body.password.slice(0, 200) : ''
    const rememberMe = Boolean(body.rememberMe)

    if (!username || !password) {
      return NextResponse.json(
        { error: 'Username and password are required.' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    const userLimit = checkRateLimit(
      `login:user:${ip}:${username.toLowerCase()}`,
      10,
      15 * 60 * 1000
    )
    if (!userLimit.allowed) {
      return rateLimitResponse(
        userLimit.retryAfterSeconds,
        'Too many failed login attempts for this account. Please try again later.'
      )
    }

    const { user, applyCookies } = await authenticateUser(username, password, req)
    if (!user) {
      await recordAuditLog({
        actorRole: 'anonymous',
        actorName: username,
        action: 'login_failed',
        resourceType: 'auth',
        ipAddress: ip,
        metadata: { identifier: username.toLowerCase() },
      })
      return NextResponse.json(
        { error: 'Invalid username or password.' },
        { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    await recordAuditLog({
      actor: user,
      action: 'login_success',
      resourceType: 'auth',
      resourceId: user.id,
      ipAddress: ip,
      metadata: { provider: isUsingSupabase() ? 'supabase_auth' : 'local_sqlite' },
    })

    const res = NextResponse.json({ success: true, user }, { headers: PRIVATE_NO_STORE_HEADERS })

    if (isUsingSupabase()) {
      // Strictly issue genuine Supabase Auth SSR cookies (no legacy cs_session token)
      return applyCookies ? applyCookies(res) : res
    }

    // Isolated local SQLite fallback session cookie with revocation ID + secure flag on HTTPS
    const token = signSessionToken(user.id, user.username, user.role, user.hotelId || null, rememberMe)
    res.cookies.set(SESSION_COOKIE_CONFIG.name, token, buildSessionCookieOptions(req, rememberMe))
    return res
  } catch (err) {
    return safeJsonError(err, 'Authentication failed. Please try again.', 500, 'auth.login')
  }
}
