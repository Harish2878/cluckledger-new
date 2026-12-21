import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, requireOwner } from '@/lib/route-guard'
import { createHotel, getHotelById, listHotels, recordAuditLog } from '@/lib/db'
import { broadcastPaymentUpdate } from '@/lib/rate-bus'
import {
  assertSameOrigin,
  checkRateLimit,
  getClientIp,
  isValidFiniteNumber,
  isValidPhone,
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
    if (user.role === 'hotel') {
      if (!user.hotelId) {
        return NextResponse.json(
          { success: true, hotels: [] },
          { headers: PRIVATE_NO_STORE_HEADERS }
        )
      }
      const myHotel = await getHotelById(user.hotelId)
      return NextResponse.json(
        { success: true, hotels: myHotel ? [myHotel] : [] },
        { headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    const search = sanitizeText(new URL(req.url).searchParams.get('search') || '', 120) || undefined
    const hotels = await listHotels(search)
    return NextResponse.json({ success: true, hotels }, { headers: PRIVATE_NO_STORE_HEADERS })
  } catch (err) {
    return safeJsonError(err, 'Failed to load hotels', 500, 'hotels.get')
  }
}

export async function POST(req: NextRequest) {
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
  const limit = checkRateLimit(`hotels:post:${user.id}`, 60, 60 * 1000)
  if (!limit.allowed) return rateLimitResponse(limit.retryAfterSeconds)

  try {
    const body = await req.json()
    const name = sanitizeText(body.name, 120)
    const ownerName = sanitizeText(body.ownerName, 120)
    const mobile = sanitizeText(body.mobile, 20)
    const address = sanitizeText(body.address, 400)
    const notes = sanitizeText(body.notes, 500)
    const portalUsername = body.portalUsername ? sanitizeText(body.portalUsername, 40) : undefined
    const portalPassword =
      typeof body.portalPassword === 'string' && body.portalPassword.length > 0
        ? body.portalPassword
        : undefined
    const defaultDiscountPerKg = Number(body.defaultDiscountPerKg ?? 0)
    const openingBalance = Number(body.openingBalance ?? 0)

    if (name.length < 2) {
      return NextResponse.json(
        { error: 'Hotel Name must be at least 2 characters.' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }
    if (!isValidPhone(mobile)) {
      return NextResponse.json(
        { error: 'Please enter a valid mobile number.' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }
    if (!isValidFiniteNumber(defaultDiscountPerKg, 0, 100000)) {
      return NextResponse.json(
        { error: 'Default Discount per KG must be between ₹0 and ₹1,00,000.' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }
    if (!isValidFiniteNumber(openingBalance, 0, 100_000_000)) {
      return NextResponse.json(
        { error: 'Opening Balance must be a valid non-negative amount.' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }
    if (portalPassword !== undefined && (portalPassword.length < 6 || portalPassword.length > 128)) {
      return NextResponse.json(
        { error: 'Portal password must be between 6 and 128 characters.' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    const hotel = await createHotel({
      name,
      ownerName,
      mobile,
      address,
      defaultDiscountPerKg,
      openingBalance,
      portalUsername,
      portalPassword,
      notes: notes || undefined,
      updatedById: user.id,
      updatedByName: user.fullName,
    })

    await recordAuditLog({
      actor: user,
      action: 'hotel_created',
      resourceType: 'hotel',
      resourceId: hotel.id,
      ipAddress: ip,
      metadata: { name: hotel.name, openingBalance: hotel.openingBalance },
    })

    broadcastPaymentUpdate({
      type: 'opening_balance_updated',
      hotelId: hotel.id,
      updatedAt: new Date().toISOString(),
    })

    return NextResponse.json(
      { success: true, hotel },
      { status: 201, headers: PRIVATE_NO_STORE_HEADERS }
    )
  } catch (err) {
    return safeJsonError(err, 'Failed to create hotel', 400, 'hotels.post', true)
  }
}
