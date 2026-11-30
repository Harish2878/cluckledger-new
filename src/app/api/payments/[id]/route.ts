import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, requireOwner } from '@/lib/route-guard'
import { getPaymentById, reviewPayment } from '@/lib/sqlite'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = requireAuth(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params
  const payment = getPaymentById(id)
  if (!payment) return NextResponse.json({ error: 'Payment not found' }, { status: 404 })

  if (user.role === 'hotel' && payment.hotelId !== user.hotelId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  return NextResponse.json({ success: true, payment })
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // Rules 1 & 2: Strictly ONLY the Shop Owner can approve or reject payments
  const user = requireOwner(req)
  if (!user) {
    const auth = requireAuth(req)
    return NextResponse.json(
      { error: auth ? 'Forbidden: Only the Shop Owner can approve or reject hotel payments.' : 'Unauthorized' },
      { status: auth ? 403 : 401 }
    )
  }

  try {
    const { id } = await params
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
        { status: 400 }
      )
    }

    const payment = reviewPayment({
      paymentId: id,
      decision,
      actor: user,
      rejectionReason: body.rejectionReason ? String(body.rejectionReason) : undefined,
    })

    return NextResponse.json({ success: true, payment })
  } catch (err: any) {
    const msg = err.message || 'Failed to review payment'
    const status = msg.includes('already been') ? 409 : msg.includes('not found') ? 404 : 400
    return NextResponse.json({ error: msg }, { status })
  }
}
