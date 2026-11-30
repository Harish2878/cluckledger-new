import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, requireOwner } from '@/lib/route-guard'
import { getPaymentById, reviewPayment } from '@/lib/db'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params
  const payment = await getPaymentById(id)
  if (!payment) return NextResponse.json({ error: 'Payment not found' }, { status: 404 })

  if (user.role === 'hotel' && payment.hotelId !== user.hotelId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  return NextResponse.json({ success: true, payment })
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // Strictly ONLY the Shop Owner can approve or reject payments
  const user = await requireOwner(req)
  if (!user) {
    const auth = await requireAuth(req)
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

    const payment = await reviewPayment({
      paymentId: id,
      decision,
      rejectionReason: body.rejectionReason ? String(body.rejectionReason) : undefined,
      actor: user,
    })

    return NextResponse.json({ success: true, payment })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Payment review failed' }, { status: 400 })
  }
}
