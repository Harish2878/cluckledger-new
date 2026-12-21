import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, requireOwner } from '@/lib/route-guard'
import { deleteHotel, getHotelById, recordAuditLog, updateHotel } from '@/lib/db'
import { broadcastPaymentUpdate } from '@/lib/rate-bus'
import {
  assertSameOrigin,
  checkRateLimit,
  getClientIp,
  isValidFiniteNumber,
  isValidId,
  isValidPhone,
  PRIVATE_NO_STORE_HEADERS,
  rateLimitResponse,
  safeJsonError,
  sanitizeText,
} from '@/lib/security'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(req)
  if (!user) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  const { id } = await params
  if (!isValidId(id)) {
    return NextResponse.json(
      { error: 'Invalid hotel identifier' },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }
  if (user.role === 'hotel' && user.hotelId !== id) {
    return NextResponse.json(
      { error: 'Forbidden: You can only access your own hotel.' },
      { status: 403, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  try {
    const hotel = await getHotelById(id)
    if (!hotel) {
      return NextResponse.json(
        { error: 'Hotel not found' },
        { status: 404, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }
    return NextResponse.json({ success: true, hotel }, { headers: PRIVATE_NO_STORE_HEADERS })
  } catch (err) {
    return safeJsonError(err, 'Failed to load hotel', 500, 'hotels.getById')
  }
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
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

  const ip = getClientIp(req)
  const limit = checkRateLimit(`hotels:put:${user.id}`, 60, 60 * 1000)
  if (!limit.allowed) return rateLimitResponse(limit.retryAfterSeconds)

  try {
    const { id } = await params
    if (!isValidId(id)) {
      return NextResponse.json(
        { error: 'Invalid hotel identifier' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    const body = await req.json()
    // Explicit allowlist to prevent mass assignment attacks
    const updates: Parameters<typeof updateHotel>[1] = {
      updatedById: user.id,
      updatedByName: user.fullName,
    }

    if (body.name !== undefined) {
      const name = sanitizeText(body.name, 120)
      if (name.length < 2) {
        return NextResponse.json(
          { error: 'Hotel Name must be at least 2 characters.' },
          { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
        )
      }
      updates.name = name
    }
    if (body.ownerName !== undefined) updates.ownerName = sanitizeText(body.ownerName, 120)
    if (body.mobile !== undefined) {
      const mobile = sanitizeText(body.mobile, 20)
      if (!isValidPhone(mobile)) {
        return NextResponse.json(
          { error: 'Please enter a valid mobile number.' },
          { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
        )
      }
      updates.mobile = mobile
    }
    if (body.address !== undefined) updates.address = sanitizeText(body.address, 400)
    if (body.notes !== undefined) updates.notes = sanitizeText(body.notes, 500)
    if (body.defaultDiscountPerKg !== undefined) {
      if (!isValidFiniteNumber(body.defaultDiscountPerKg, 0, 100000)) {
        return NextResponse.json(
          { error: 'Default Discount per KG must be between ₹0 and ₹1,00,000.' },
          { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
        )
      }
      updates.defaultDiscountPerKg = Number(body.defaultDiscountPerKg)
    }
    if (body.openingBalance !== undefined) {
      if (!isValidFiniteNumber(body.openingBalance, 0, 100_000_000)) {
        return NextResponse.json(
          { error: 'Opening Balance must be a valid non-negative amount.' },
          { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
        )
      }
      updates.openingBalance = Number(body.openingBalance)
    }
    if (body.openingBalanceNote !== undefined) {
      updates.openingBalanceNote = sanitizeText(body.openingBalanceNote, 300)
    }
    if (body.portalUsername !== undefined && String(body.portalUsername).trim()) {
      updates.portalUsername = sanitizeText(body.portalUsername, 40)
    }
    if (typeof body.portalPassword === 'string' && body.portalPassword.trim().length > 0) {
      if (body.portalPassword.length < 6 || body.portalPassword.length > 128) {
        return NextResponse.json(
          { error: 'Portal password must be between 6 and 128 characters.' },
          { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
        )
      }
      updates.portalPassword = body.portalPassword
    }

    const hotel = await updateHotel(id, updates)
    if (!hotel) {
      return NextResponse.json(
        { error: 'Hotel not found' },
        { status: 404, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    await recordAuditLog({
      actor: user,
      action: 'hotel_updated',
      resourceType: 'hotel',
      resourceId: hotel.id,
      ipAddress: ip,
      metadata: {
        name: hotel.name,
        fields: Object.keys(updates).filter((k) => !k.includes('Password') && !k.includes('updatedBy')),
      },
    })

    broadcastPaymentUpdate({
      type: 'opening_balance_updated',
      hotelId: hotel.id,
      updatedAt: new Date().toISOString(),
    })
    return NextResponse.json({ success: true, hotel }, { headers: PRIVATE_NO_STORE_HEADERS })
  } catch (err) {
    return safeJsonError(err, 'Failed to update hotel', 400, 'hotels.put', true)
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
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

  const { id } = await params
  if (!isValidId(id)) {
    return NextResponse.json(
      { error: 'Invalid hotel identifier' },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  try {
    const res = await deleteHotel(id)
    if (!res.deleted) {
      return NextResponse.json(
        { error: res.error || 'Hotel not found' },
        { status: 404, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    await recordAuditLog({
      actor: user,
      action: 'hotel_deleted',
      resourceType: 'hotel',
      resourceId: id,
      ipAddress: getClientIp(req),
    })

    return NextResponse.json({ success: true }, { headers: PRIVATE_NO_STORE_HEADERS })
  } catch (err) {
    return safeJsonError(err, 'Failed to delete hotel', 500, 'hotels.delete')
  }
}
