import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, requireOwner } from '@/lib/route-guard'
import { getShopProfile, isUsingSupabase, recordAuditLog, updateShopSettings } from '@/lib/db'
import {
  assertSameOrigin,
  checkRateLimit,
  getClientIp,
  PRIVATE_NO_STORE_HEADERS,
  rateLimitResponse,
  safeJsonError,
  sanitizeText,
} from '@/lib/security'

export async function GET(req: NextRequest) {
  const user = await requireAuth(req)
  if (!user) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }
  try {
    const shop = await getShopProfile()
    return NextResponse.json(
      {
        success: true,
        shop,
        database: {
          provider: isUsingSupabase() ? 'Supabase PostgreSQL' : 'Local SQLite',
          isSupabase: isUsingSupabase(),
        },
      },
      { headers: PRIVATE_NO_STORE_HEADERS }
    )
  } catch (err) {
    return safeJsonError(err, 'Failed to load settings', 500, 'settings.get')
  }
}

export async function PUT(req: NextRequest) {
  const originCheck = assertSameOrigin(req)
  if (!originCheck.ok) {
    return NextResponse.json(
      { error: 'Forbidden request origin.' },
      { status: 403, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  const user = await requireOwner(req)
  if (!user) {
    const auth = await requireAuth(req)
    return NextResponse.json(
      { error: auth ? 'Forbidden: Shop Owner permission required' : 'Unauthorized' },
      { status: auth ? 403 : 401, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  const limit = checkRateLimit(`settings:put:${user.id}`, 30, 60 * 1000)
  if (!limit.allowed) return rateLimitResponse(limit.retryAfterSeconds)

  try {
    const body = await req.json()
    const shopName = sanitizeText(body.shopName, 160)
    const shopContact = sanitizeText(body.shopContact, 40)
    const shopAddress = sanitizeText(body.shopAddress, 400)

    if (!shopName || !shopContact || !shopAddress) {
      return NextResponse.json(
        { error: 'Business Name, Shop Address, and Contact Number are required.' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    const updated = await updateShopSettings(user.id, {
      shopName,
      shopContact,
      shopAddress,
    })

    await recordAuditLog({
      actor: user,
      action: 'settings_updated',
      resourceType: 'settings',
      resourceId: user.id,
      ipAddress: getClientIp(req),
      metadata: { shopName },
    })

    return NextResponse.json(
      { success: true, user: updated },
      { headers: PRIVATE_NO_STORE_HEADERS }
    )
  } catch (err) {
    return safeJsonError(err, 'Failed to update settings', 500, 'settings.put')
  }
}
