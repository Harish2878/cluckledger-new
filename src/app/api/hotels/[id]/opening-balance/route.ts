import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, requireOwner } from '@/lib/route-guard'
import {
  getHotelById,
  getHotelOpeningBalanceHistory,
  recordAuditLog,
  updateHotelOpeningBalance,
} from '@/lib/db'
import { broadcastPaymentUpdate } from '@/lib/rate-bus'
import {
  assertSameOrigin,
  checkRateLimit,
  getClientIp,
  isValidFiniteNumber,
  isValidId,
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
      { error: 'Forbidden: You can only view your own opening balance history.' },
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

    const history = await getHotelOpeningBalanceHistory(id)
    return NextResponse.json(
      {
        success: true,
        hotelId: id,
        openingBalance: hotel.openingBalance,
        history,
      },
      { headers: PRIVATE_NO_STORE_HEADERS }
    )
  } catch (err) {
    return safeJsonError(
      err,
      'Failed to load opening balance history',
      500,
      'hotels.openingBalance.get'
    )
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

  const limit = checkRateLimit(`opening-balance:${user.id}`, 60, 60 * 1000)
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
    const openingBalance = Number(body.openingBalance)
    const note = sanitizeText(body.note, 300)

    if (!isValidFiniteNumber(openingBalance, 0, 100_000_000)) {
      return NextResponse.json(
        { error: 'Opening Balance must be a valid non-negative amount.' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    const prevHotel = await getHotelById(id)
    if (!prevHotel) {
      return NextResponse.json(
        { error: 'Hotel not found' },
        { status: 404, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    const hotel = await updateHotelOpeningBalance(
      id,
      openingBalance,
      note || 'Opening balance updated by Shop Owner',
      user.id,
      user.fullName
    )
    if (!hotel) {
      return NextResponse.json(
        { error: 'Hotel not found' },
        { status: 404, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    await recordAuditLog({
      actor: user,
      action: 'opening_balance_updated',
      resourceType: 'hotel',
      resourceId: hotel.id,
      ipAddress: getClientIp(req),
      metadata: {
        previousBalance: prevHotel.openingBalance,
        newBalance: hotel.openingBalance,
        note: note || 'Opening balance updated by Shop Owner',
      },
    })

    const history = await getHotelOpeningBalanceHistory(id)
    broadcastPaymentUpdate({
      type: 'opening_balance_updated',
      hotelId: hotel.id,
      updatedAt: new Date().toISOString(),
    })

    return NextResponse.json(
      { success: true, hotel, history },
      { headers: PRIVATE_NO_STORE_HEADERS }
    )
  } catch (err) {
    return safeJsonError(
      err,
      'Failed to update opening balance',
      400,
      'hotels.openingBalance.put',
      true
    )
  }
}
