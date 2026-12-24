import { NextRequest, NextResponse } from 'next/server'
import { initiatePasswordReset, isUsingSupabase, recordAuditLog } from '@/lib/db'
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
  const limit = checkRateLimit(`forgot:${ip}`, 5, 15 * 60 * 1000)
  if (!limit.allowed) {
    return rateLimitResponse(
      limit.retryAfterSeconds,
      'Too many password reset requests. Please try again later.'
    )
  }

  try {
    const body = await req.json()
    const usernameOrEmail = sanitizeText(body.usernameOrEmail || '', 120)
    if (!usernameOrEmail) {
      return NextResponse.json(
        { error: 'Please enter your username or email address.' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    const result = await initiatePasswordReset(usernameOrEmail, req)

    await recordAuditLog({
      actorRole: 'anonymous',
      actorName: usernameOrEmail,
      action: 'password_reset_requested',
      resourceType: 'auth',
      ipAddress: ip,
      metadata: {
        identifier: usernameOrEmail.toLowerCase(),
        found: result.found,
        errorStatus: result.errorStatus || null,
      },
    })

    if (result.errorStatus && result.errorMessage) {
      return NextResponse.json(
        { error: result.errorMessage },
        { status: result.errorStatus, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    // Always return a generic 200 response to prevent account enumeration
    const genericMsg =
      'If an account matches that username or email, a password recovery code has been sent.'

    if (!result.found) {
      return NextResponse.json(
        { success: true, message: genericMsg },
        { status: 200, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    if (isUsingSupabase()) {
      return NextResponse.json(
        {
          success: true,
          maskedEmail: result.maskedEmail,
          message: genericMsg,
        },
        { status: 200, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    // Never leak reset codes in HTTP responses in production
    const allowDevCode =
      process.env.NODE_ENV !== 'production' && process.env.ALLOW_DEV_RESET_CODE === 'true'

    return NextResponse.json(
      {
        success: true,
        maskedEmail: result.maskedEmail,
        ...(allowDevCode && result.code ? { resetCode: result.code } : {}),
        message: genericMsg,
      },
      { status: 200, headers: PRIVATE_NO_STORE_HEADERS }
    )
  } catch (err) {
    return safeJsonError(err, 'Could not process password reset request.', 500, 'auth.forgot')
  }
}
