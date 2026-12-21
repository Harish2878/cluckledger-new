import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/route-guard'
import { recordAuditLog, removePushSubscription, upsertPushSubscription } from '@/lib/db'
import {
  assertSameOrigin,
  checkRateLimit,
  getClientIp,
  PRIVATE_NO_STORE_HEADERS,
  rateLimitResponse,
  safeJsonError,
  sanitizeText,
} from '@/lib/security'

function isValidPushEndpoint(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  if (trimmed.length < 16 || trimmed.length > 1024) return false
  try {
    const u = new URL(trimmed)
    return u.protocol === 'https:'
  } catch {
    return false
  }
}

function isValidBase64UrlKey(value: unknown, minLen = 16, maxLen = 256): value is string {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  if (trimmed.length < minLen || trimmed.length > maxLen) return false
  return /^[A-Za-z0-9_-]+=*$/.test(trimmed)
}

export async function POST(req: NextRequest) {
  const originCheck = assertSameOrigin(req)
  if (!originCheck.ok) {
    return NextResponse.json(
      { error: 'Forbidden request origin.' },
      { status: 403, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  const user = await requireAuth(req)
  if (!user) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }
  if (user.role === 'hotel' && !user.hotelId) {
    return NextResponse.json(
      { error: 'Hotel account is not linked to a hotel record.' },
      { status: 403, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  const limit = checkRateLimit(`push:sub:${user.id}`, 30, 60 * 1000)
  if (!limit.allowed) return rateLimitResponse(limit.retryAfterSeconds)

  try {
    const body = await req.json()
    const sub = body.subscription || body
    const endpoint = sub?.endpoint
    const p256dh = sub?.keys?.p256dh
    const auth = sub?.keys?.auth

    if (!isValidPushEndpoint(endpoint)) {
      return NextResponse.json(
        { error: 'Invalid push subscription endpoint (HTTPS required).' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }
    if (!isValidBase64UrlKey(p256dh, 20, 256) || !isValidBase64UrlKey(auth, 12, 128)) {
      return NextResponse.json(
        { error: 'Invalid push encryption keys.' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    const ua = sanitizeText(req.headers.get('user-agent') || '', 240)
    const isAndroid = /android/i.test(ua)
    const deviceLabel =
      sanitizeText(body.deviceLabel, 80) ||
      (isAndroid ? 'Android Chrome / PWA' : 'Web Browser')

    const record = await upsertPushSubscription({
      hotelId: user.role === 'owner' ? null : user.hotelId || null,
      userId: user.id,
      targetRole: user.role,
      endpoint: endpoint.trim(),
      p256dh: p256dh.trim(),
      auth: auth.trim(),
      deviceLabel,
      userAgent: ua,
    })

    await recordAuditLog({
      actor: user,
      action: 'push_device_registered',
      resourceType: 'push_subscription',
      resourceId: record.id,
      ipAddress: getClientIp(req),
      metadata: { targetRole: user.role, hotelId: user.hotelId || null, deviceLabel },
    })

    return NextResponse.json(
      { success: true, subscriptionId: record.id, deviceLabel: record.deviceLabel },
      { status: 201, headers: PRIVATE_NO_STORE_HEADERS }
    )
  } catch (err) {
    return safeJsonError(err, 'Failed to register device for push notifications', 400, 'push.subscribe')
  }
}

export async function DELETE(req: NextRequest) {
  const originCheck = assertSameOrigin(req)
  if (!originCheck.ok) {
    return NextResponse.json(
      { error: 'Forbidden request origin.' },
      { status: 403, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  const user = await requireAuth(req)
  if (!user) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  try {
    const body = await req.json()
    const endpoint = body?.endpoint
    if (!isValidPushEndpoint(endpoint)) {
      return NextResponse.json(
        { error: 'Invalid push subscription endpoint.' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    const removed = await removePushSubscription(user, endpoint.trim())
    return NextResponse.json(
      { success: true, removed },
      { headers: PRIVATE_NO_STORE_HEADERS }
    )
  } catch (err) {
    return safeJsonError(err, 'Failed to unregister device', 400, 'push.unsubscribe')
  }
}
