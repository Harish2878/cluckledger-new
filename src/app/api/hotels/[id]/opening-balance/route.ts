import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, requireOwner } from '@/lib/route-guard'
import {
  getHotelById,
  getHotelOpeningBalanceHistory,
  updateHotelOpeningBalance,
} from '@/lib/db'
import { broadcastPaymentUpdate } from '@/lib/rate-bus'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params
  if (user.role === 'hotel' && user.hotelId !== id) {
    return NextResponse.json(
      { error: 'Forbidden: You can only view your own opening balance history.' },
      { status: 403 }
    )
  }

  try {
    const hotel = await getHotelById(id)
    if (!hotel) return NextResponse.json({ error: 'Hotel not found' }, { status: 404 })

    const history = await getHotelOpeningBalanceHistory(id)
    return NextResponse.json({
      success: true,
      hotelId: id,
      openingBalance: hotel.openingBalance,
      history,
    })
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || 'Failed to load opening balance history' },
      { status: 500 }
    )
  }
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
    const openingBalance = Number(body.openingBalance)
    const note = String(body.note || '').trim()

    if (!Number.isFinite(openingBalance) || openingBalance < 0) {
      return NextResponse.json(
        { error: 'Opening Balance must be a valid non-negative amount.' },
        { status: 400 }
      )
    }

    const hotel = await updateHotelOpeningBalance(
      id,
      openingBalance,
      note || 'Opening balance updated by Shop Owner',
      user.id,
      user.fullName
    )
    if (!hotel) return NextResponse.json({ error: 'Hotel not found' }, { status: 404 })

    const history = await getHotelOpeningBalanceHistory(id)
    broadcastPaymentUpdate({
      type: 'opening_balance_updated',
      hotelId: hotel.id,
      updatedAt: new Date().toISOString(),
    })

    return NextResponse.json({
      success: true,
      hotel,
      history,
    })
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || 'Failed to update opening balance' },
      { status: 400 }
    )
  }
}
