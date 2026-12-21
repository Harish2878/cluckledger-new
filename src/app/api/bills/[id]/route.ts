import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, requireOwner } from '@/lib/route-guard'
import { deleteBill, getBillById, recordAuditLog } from '@/lib/db'
import {
  assertSameOrigin,
  getClientIp,
  isValidId,
  PRIVATE_NO_STORE_HEADERS,
  safeJsonError,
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
      { error: 'Invalid bill identifier' },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  try {
    const bill = await getBillById(id)
    if (!bill) {
      return NextResponse.json(
        { error: 'Bill not found' },
        { status: 404, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    if (user.role === 'hotel' && bill.hotelId !== user.hotelId) {
      return NextResponse.json(
        { error: 'Forbidden: Access denied to another hotel bill.' },
        { status: 403, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    return NextResponse.json({ success: true, bill }, { headers: PRIVATE_NO_STORE_HEADERS })
  } catch (err) {
    return safeJsonError(err, 'Failed to load bill', 500, 'bills.getById')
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
      { error: 'Invalid bill identifier' },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  try {
    const deleted = await deleteBill(id)
    if (!deleted) {
      return NextResponse.json(
        { error: 'Bill not found' },
        { status: 404, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    await recordAuditLog({
      actor: user,
      action: 'bill_deleted',
      resourceType: 'bill',
      resourceId: id,
      ipAddress: getClientIp(req),
    })

    return NextResponse.json({ success: true }, { headers: PRIVATE_NO_STORE_HEADERS })
  } catch (err) {
    return safeJsonError(err, 'Failed to delete bill', 500, 'bills.delete')
  }
}
