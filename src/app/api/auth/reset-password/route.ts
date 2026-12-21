import { NextRequest, NextResponse } from 'next/server'
import { completePasswordReset, recordAuditLog } from '@/lib/db'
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
  const limit = checkRateLimit(`reset:${ip}`, 10, 15 * 60 * 1000)
  if (!limit.allowed) {
    return rateLimitResponse(
      limit.retryAfterSeconds,
      'Too many password reset attempts. Please try again later.'
    )
  }

  try {
    const body = await req.json()
    const usernameOrEmail = sanitizeText(body.usernameOrEmail || '', 120)
    const code = sanitizeText(body.code || '', 32)
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : ''

    if (!usernameOrEmail || !code || !newPassword) {
      return NextResponse.json(
        { error: 'All fields are required.' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      return NextResponse.json(
        { error: 'New password must be between 8 and 128 characters.' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    const res = await completePasswordReset(usernameOrEmail, code, newPassword, req)
    await recordAuditLog({
      actorRole: 'anonymous',
      actorName: usernameOrEmail,
      action: res.success ? 'password_reset_completed' : 'password_reset_failed',
      resourceType: 'auth',
      ipAddress: ip,
      metadata: { identifier: usernameOrEmail.toLowerCase() },
    })

    if (!res.success) {
      return NextResponse.json(
        { error: res.error || 'Invalid or expired verification code.' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    return NextResponse.json(
      { success: true, message: 'Password updated successfully. You can now sign in.' },
      { headers: PRIVATE_NO_STORE_HEADERS }
    )
  } catch (err) {
    return safeJsonError(err, 'Password reset failed. Please try again.', 500, 'auth.reset')
  }
}
