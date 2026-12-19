import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, requireOwner } from '@/lib/route-guard'
import { deleteHotel, getHotelById, updateHotel } from '@/lib/db'
import { broadcastPaymentUpdate } from '@/lib/rate-bus'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params
  if (user.role === 'hotel' && user.hotelId !== id) {
    return NextResponse.json({ error: 'Forbidden: You can only access your own hotel.' }, { status: 403 })
  }

  const hotel = await getHotelById(id)
  if (!hotel) return NextResponse.json({ error: 'Hotel not found' }, { status: 404 })
  return NextResponse.json({ success: true, hotel })
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireOwner(req)
  if (!user) {
    const auth = await requireAuth(req)
    return NextResponse.json(
      { error: auth ? 'Forbidden: Shop Owner permission required' : 'Unauthorized' },
      { status: auth ? 403 : 401 }
    )
  }

  try {
    const { id } = await params
    const body = await req.json()
    if (body.defaultDiscountPerKg !== undefined && Number(body.defaultDiscountPerKg) < 0) {
      return NextResponse.json({ error: 'Default Discount per KG cannot be negative.' }, { status: 400 })
    }
    if (
      body.openingBalance !== undefined &&
      (!Number.isFinite(Number(body.openingBalance)) || Number(body.openingBalance) < 0)
    ) {
      return NextResponse.json({ error: 'Opening Balance cannot be negative.' }, { status: 400 })
    }
    const hotel = await updateHotel(id, {
      ...body,
      updatedById: user.id,
      updatedByName: user.fullName,
    })
    if (!hotel) return NextResponse.json({ error: 'Hotel not found' }, { status: 404 })
    broadcastPaymentUpdate({
      type: 'opening_balance_updated',
      hotelId: hotel.id,
      updatedAt: new Date().toISOString(),
    })
    return NextResponse.json({ success: true, hotel })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to update hotel' }, { status: 400 })
  }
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
  const res = await deleteHotel(id)
  if (!res.deleted) return NextResponse.json({ error: res.error || 'Hotel not found' }, { status: 404 })
  return NextResponse.json({ success: true })
}
