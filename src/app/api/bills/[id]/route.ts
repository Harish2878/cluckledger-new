import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, requireOwner } from '@/lib/route-guard'
import { deleteBill, getBillById } from '@/lib/db'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params
  const bill = await getBillById(id)
  if (!bill) return NextResponse.json({ error: 'Bill not found' }, { status: 404 })

  if (user.role === 'hotel' && bill.hotelId !== user.hotelId) {
    return NextResponse.json({ error: 'Forbidden: Access denied to another hotel bill.' }, { status: 403 })
  }

  return NextResponse.json({ success: true, bill })
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireOwner(req)
  if (!user) {
    const auth = await requireAuth(req)
    return NextResponse.json(
      { error: auth ? 'Forbidden: Shop Owner permission required' : 'Unauthorized' },
      { status: auth ? 403 : 401 }
    )
  }

  const { id } = await params
  const deleted = await deleteBill(id)
  if (!deleted) return NextResponse.json({ error: 'Bill not found' }, { status: 404 })
  return NextResponse.json({ success: true })
}
