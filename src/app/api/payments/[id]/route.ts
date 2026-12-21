import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, requireOwner } from '@/lib/route-guard'
import { getPaymentById, recordAuditLog, reviewPayment } from '@/lib/db'
import {
  assertSameOrigin,
  checkRateLimit,
  getClientIp,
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
      { error: 'Invalid payment identifier' },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  try {
    const payment = await getPaymentById(id)
    if (!payment) {
      return NextResponse.json(
        { error: 'Payment not found' },
        { status: 404, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    if (user.role === 'hotel' && payment.hotelId !== user.hotelId) {
      return NextResponse.json(
        { error: 'Forbidden' },
        { status: 403, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    return NextResponse.json({ success: true, payment }, { headers: PRIVATE_NO_STORE_HEADERS })
  } catch (err) {
    return safeJsonError(err, 'Failed to load payment', 500, 'payments.getById')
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
      {
        error: auth
          ? 'Forbidden: Only the Shop Owner can approve or reject hotel payments.'
          : 'Unauthorized',
      },
      { status: auth ? 403 : 401, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  const limit = checkRateLimit(`payments:patch:${user.id}`, 60, 60 * 1000)
  if (!limit.allowed) return rateLimitResponse(limit.retryAfterSeconds)

  try {
    const { id } = await params
    if (!isValidId(id)) {
      return NextResponse.json(
        { error: 'Invalid payment identifier' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    const body = await req.json()
    const rawDecision = String(body.decision || body.action || '').toLowerCase()

    let decision: 'Approved' | 'Rejected'
    if (rawDecision === 'approved' || rawDecision === 'approve' || rawDecision === 'accept') {
      decision = 'Approved'
    } else if (rawDecision === 'rejected' || rawDecision === 'reject') {
      decision = 'Rejected'
    } else {
      return NextResponse.json(
        { error: 'Invalid review decision. Expected Approved or Rejected.' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    const rejectionReason = body.rejectionReason
      ? sanitizeText(body.rejectionReason, 300)
      : undefined

    const payment = await reviewPayment({
      paymentId: id,
      decision,
      actor: user,
      rejectionReason,
    })

    await recordAuditLog({
      actor: user,
      action: decision === 'Approved' ? 'payment_approved' : 'payment_rejected',
      resourceType: 'payment',
      resourceId: payment.id,
      ipAddress: getClientIp(req),
      metadata: { hotelId: payment.hotelId, amount: payment.amount, decision },
    })

    return NextResponse.json({ success: true, payment }, { headers: PRIVATE_NO_STORE_HEADERS })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to review payment'
    const status = msg.includes('already been') ? 409 : msg.includes('not found') ? 404 : 400
    return safeJsonError(err, 'Failed to review payment', status, 'payments.patch', true)
  }
}
