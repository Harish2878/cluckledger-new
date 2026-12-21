import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/route-guard'
import { createOrderRequest, listOrderRequests, recordAuditLog } from '@/lib/db'
import { dispatchOrderSubmittedPushNotifications } from '@/lib/push'
import {
  assertSameOrigin,
  checkRateLimit,
  getClientIp,
  isValidFiniteNumber,
  isValidIsoDate,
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
    const sp = new URL(req.url).searchParams
    const enforcedHotelId =
      user.role === 'hotel' ? user.hotelId || '__none__' : sp.get('hotelId') || undefined
    const orders = await listOrderRequests(enforcedHotelId)
    return NextResponse.json(
      { success: true, orders, serverNow: new Date().toISOString() },
      { headers: PRIVATE_NO_STORE_HEADERS }
    )
  } catch (err) {
    return safeJsonError(err, 'Failed to load order requests', 500, 'orders.get')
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

  const user = await requireAuth(req)
  if (!user) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }
  if (user.role !== 'hotel' || !user.hotelId) {
    return NextResponse.json(
      { error: 'Only hotel staff accounts can submit hotel order requests.' },
      { status: 403, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  const limit = checkRateLimit(`orders:post:${user.id}`, 30, 60 * 1000)
  if (!limit.allowed) return rateLimitResponse(limit.retryAfterSeconds)

  try {
    const body = await req.json()
    const orderDate = body.orderDate ? sanitizeText(body.orderDate, 20) : undefined
    if (orderDate && !isValidIsoDate(orderDate)) {
      return NextResponse.json(
        { error: 'Invalid order date (expected YYYY-MM-DD).' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    const rawItems = Array.isArray(body.items) ? body.items : []
    if (rawItems.length === 0 || rawItems.length > 50) {
      return NextResponse.json(
        { error: 'Order must contain between 1 and 50 items.' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    const items = rawItems.map((it: any, idx: number) => {
      const itemName = sanitizeText(it?.itemName, 120)
      const requestedQuantityKg = Number(it?.requestedQuantityKg)
      if (!itemName) {
        throw new Error(`Item #${idx + 1} name is required.`)
      }
      if (!isValidFiniteNumber(requestedQuantityKg, 0.001, 10000)) {
        throw new Error(`Item #${idx + 1} quantity must be between 0.001 and 10,000 KG.`)
      }
      return { itemName, requestedQuantityKg }
    })

    const notes = sanitizeText(body.notes, 500) || undefined
    const order = await createOrderRequest({
      hotelId: user.hotelId,
      orderDate,
      items,
      notes,
    })

    await recordAuditLog({
      actor: user,
      action: 'order_submitted',
      resourceType: 'order_request',
      resourceId: order.id,
      ipAddress: getClientIp(req),
      metadata: { orderNo: order.orderNo, itemCount: order.items.length },
    })

    // Instantly notify Shop Owner's registered devices
    await dispatchOrderSubmittedPushNotifications({
      hotelName: order.hotelName,
      orderNo: order.orderNo,
      itemCount: order.items.length,
    }).catch(() => {})

    return NextResponse.json(
      { success: true, order },
      { status: 201, headers: PRIVATE_NO_STORE_HEADERS }
    )
  } catch (err) {
    return safeJsonError(err, 'Failed to submit order request', 400, 'orders.post', true)
  }
}
