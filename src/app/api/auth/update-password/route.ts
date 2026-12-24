import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseRouteAuthClient, getSupabaseAdmin, isSupabaseConfigured } from '@/lib/supabase'
import { getUserByAuthUid, recordAuditLog } from '@/lib/db'
import {
  assertSameOrigin,
  checkRateLimit,
  getClientIp,
  PRIVATE_NO_STORE_HEADERS,
  rateLimitResponse,
  safeJsonError,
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
  const limit = checkRateLimit(`update-pw:${ip}`, 10, 15 * 60 * 1000)
  if (!limit.allowed) return rateLimitResponse(limit.retryAfterSeconds)

  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: 'Supabase Auth is not configured on this environment.' },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  try {
    const body = await req.json()
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : ''
    const confirmPassword =
      typeof body.confirmPassword === 'string' ? body.confirmPassword : newPassword

    if (newPassword.length < 8 || newPassword.length > 128) {
      return NextResponse.json(
        { error: 'New password must be between 8 and 128 characters.' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }
    if (newPassword !== confirmPassword) {
      return NextResponse.json(
        { error: 'New password and confirm password do not match.' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    const { supabase, applyCookies } = createSupabaseRouteAuthClient(req)
    const { data, error } = await supabase.auth.getUser()
    if (error || !data.user) {
      return NextResponse.json(
        {
          error:
            'Your password reset session has expired or was already used. Please request a new reset email.',
        },
        { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    const admin = getSupabaseAdmin()
    const { error: updErr } = await admin.auth.admin.updateUserById(data.user.id, {
      password: newPassword,
    })
    if (updErr) {
      return safeJsonError(
        updErr,
        'Could not update password. Please request a new reset email.',
        400,
        'auth.updatePassword',
        true
      )
    }

    const appUser = await getUserByAuthUid(data.user.id, data.user.email).catch(() => null)
    await recordAuditLog({
      actor: appUser,
      actorRole: appUser?.role || 'recovery',
      actorName: appUser?.fullName || data.user.email || 'User',
      action: 'password_reset_completed',
      resourceType: 'auth',
      resourceId: data.user.id,
      ipAddress: ip,
      metadata: { method: 'recovery_link' },
    })

    // Revoke recovery session globally so the reset link/session cannot be reused
    await supabase.auth.signOut({ scope: 'global' }).catch(() => {})

    const res = NextResponse.json(
      { success: true, message: 'Password updated successfully! You can now sign in.' },
      { status: 200, headers: PRIVATE_NO_STORE_HEADERS }
    )
    return applyCookies(res)
  } catch (err) {
    return safeJsonError(err, 'Failed to update password.', 500, 'auth.updatePassword')
  }
}
