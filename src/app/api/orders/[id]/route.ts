import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, requireOwner } from '@/lib/route-guard'
import {
  cancelOrderRequestByHotel,
  getOrderRequestById,
  recordAuditLog,
  reviewOrderRequestByOwner,
  updateOrderRequestByHotel,
} from '@/lib/db'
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
import { OrderRequestStatus } from '@/types'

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
      { error: 'Invalid order identifier' },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  try {
    const order = await getOrderRequestById(id)
    if (!order) {
      return NextResponse.json(
        { error: 'Order request not found' },
        { status: 404, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }
    if (user.role === 'hotel' && order.hotelId !== user.hotelId) {
      return NextResponse.json(
        { error: 'Forbidden' },
        { status: 403, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }
    return NextResponse.json({ success: true, order }, { headers: PRIVATE_NO_STORE_HEADERS })
  } catch (err) {
    return safeJsonError(err, 'Failed to load order request', 500, 'orders.getById')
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

  const user = await requireAuth(req)
  if (!user) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }
  if (user.role !== 'hotel' || !user.hotelId) {
    return NextResponse.json(
      { error: 'Forbidden: Only hotel staff can edit their order within 30 minutes.' },
      { status: 403, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  const limit = checkRateLimit(`orders:put:${user.id}`, 60, 60 * 1000)
  if (!limit.allowed) return rateLimitResponse(limit.retryAfterSeconds)

  try {
    const { id } = await params
    if (!isValidId(id)) {
      return NextResponse.json(
        { error: 'Invalid order identifier' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    const body = await req.json()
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
      if (!itemName) throw new Error(`Item #${idx + 1} name is required.`)
      if (!isValidFiniteNumber(requestedQuantityKg, 0.001, 10000)) {
        throw new Error(`Item #${idx + 1} quantity must be between 0.001 and 10,000 KG.`)
      }
      return { itemName, requestedQuantityKg }
    })

    const notes = body.notes !== undefined ? sanitizeText(body.notes, 500) : undefined
    const order = await updateOrderRequestByHotel({
      orderId: id,
      hotelId: user.hotelId,
      items,
      notes,
    })

    await recordAuditLog({
      actor: user,
      action: 'order_edited_by_hotel',
      resourceType: 'order_request',
      resourceId: order.id,
      ipAddress: getClientIp(req),
      metadata: { orderNo: order.orderNo, itemCount: order.items.length },
    })

    return NextResponse.json({ success: true, order }, { headers: PRIVATE_NO_STORE_HEADERS })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to update order'
    const status = msg.includes('locked') ? 403 : msg.includes('Forbidden') ? 403 : msg.includes('not found') ? 404 : 400
    return safeJsonError(err, 'Failed to update order request', status, 'orders.put', true)
  }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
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
      { error: auth ? 'Forbidden: Only Shop Owner can adjust final quantities.' : 'Unauthorized' },
      { status: auth ? 403 : 401, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  const limit = checkRateLimit(`orders:patch:${user.id}`, 60, 60 * 1000)
  if (!limit.allowed) return rateLimitResponse(limit.retryAfterSeconds)

  try {
    const { id } = await params
    if (!isValidId(id)) {
      return NextResponse.json(
        { error: 'Invalid order identifier' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    const body = await req.json()
    const rawItems = Array.isArray(body.items) ? body.items : []
    const items = rawItems.map((it: any) => {
      const itemId = sanitizeText(it?.id, 100)
      const finalQuantityKg = Number(it?.finalQuantityKg)
      if (!itemId) throw new Error('Item ID is required.')
      if (!isValidFiniteNumber(finalQuantityKg, 0.001, 10000)) {
        throw new Error('Final quantity must be between 0.001 and 10,000 KG.')
      }
      return { id: itemId, finalQuantityKg }
    })

    const nextStatus: OrderRequestStatus =
      body.status === 'Completed' ? 'Completed' : 'Locked'
    const notes = body.notes !== undefined ? sanitizeText(body.notes, 500) : undefined

    const order = await reviewOrderRequestByOwner({
      orderId: id,
      actor: user,
      items,
      status: nextStatus,
      notes,
    })

    await recordAuditLog({
      actor: user,
      action: 'order_reviewed_by_owner',
      resourceType: 'order_request',
      resourceId: order.id,
      ipAddress: getClientIp(req),
      metadata: { orderNo: order.orderNo, status: order.status },
    })

    return NextResponse.json({ success: true, order }, { headers: PRIVATE_NO_STORE_HEADERS })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to review order'
    const status = msg.includes('not found') ? 404 : 400
    return safeJsonError(err, 'Failed to review order request', status, 'orders.patch', true)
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

  const user = await requireAuth(req)
  if (!user) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }
  if (user.role !== 'hotel' || !user.hotelId) {
    return NextResponse.json(
      { error: 'Forbidden: Only hotel staff can cancel an open order within 30 minutes.' },
      { status: 403, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  try {
    const { id } = await params
    if (!isValidId(id)) {
      return NextResponse.json(
        { error: 'Invalid order identifier' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    const order = await cancelOrderRequestByHotel({
      orderId: id,
      hotelId: user.hotelId,
    })

    await recordAuditLog({
      actor: user,
      action: 'order_cancelled_by_hotel',
      resourceType: 'order_request',
      resourceId: order.id,
      ipAddress: getClientIp(req),
      metadata: { orderNo: order.orderNo },
    })

    return NextResponse.json({ success: true, order }, { headers: PRIVATE_NO_STORE_HEADERS })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to cancel order'
    const status =
      msg.includes('expired') || msg.includes('locked') || msg.includes('Forbidden')
        ? 403
        : msg.includes('not found')
        ? 404
        : 400
    return safeJsonError(err, 'Failed to cancel order request', status, 'orders.delete', true)
  }
}
