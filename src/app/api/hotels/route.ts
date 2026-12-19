import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, requireOwner } from '@/lib/route-guard'
import { createHotel, getHotelById, listHotels } from '@/lib/db'
import { broadcastPaymentUpdate } from '@/lib/rate-bus'

export async function GET(req: NextRequest) {
  const user = await requireAuth(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    if (user.role === 'hotel') {
      if (!user.hotelId) return NextResponse.json({ success: true, hotels: [] })
      const myHotel = await getHotelById(user.hotelId)
      return NextResponse.json({ success: true, hotels: myHotel ? [myHotel] : [] })
    }

    const search = new URL(req.url).searchParams.get('search') || undefined
    const hotels = await listHotels(search)
    return NextResponse.json({ success: true, hotels })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to load hotels' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const user = await requireOwner(req)
  if (!user) {
    const auth = await requireAuth(req)
    return NextResponse.json(
      { error: auth ? 'Forbidden: Shop Owner permission required' : 'Unauthorized' },
      { status: auth ? 403 : 401 }
    )
  }

  try {
    const body = await req.json()
    const name = String(body.name || '').trim()
    const mobile = String(body.mobile || '').trim()
    const defaultDiscountPerKg = Number(body.defaultDiscountPerKg ?? 0)
    const openingBalance = Number(body.openingBalance ?? 0)

    if (name.length < 2) {
      return NextResponse.json({ error: 'Hotel Name must be at least 2 characters.' }, { status: 400 })
    }
    if (!mobile || mobile.length < 7) {
      return NextResponse.json({ error: 'Please enter a valid mobile number.' }, { status: 400 })
    }
    if (!Number.isFinite(defaultDiscountPerKg) || defaultDiscountPerKg < 0) {
      return NextResponse.json({ error: 'Default Discount per KG cannot be negative.' }, { status: 400 })
    }
    if (!Number.isFinite(openingBalance) || openingBalance < 0) {
      return NextResponse.json({ error: 'Opening Balance cannot be negative.' }, { status: 400 })
    }

    const hotel = await createHotel({
      name,
      ownerName: String(body.ownerName || ''),
      mobile,
      address: String(body.address || ''),
      defaultDiscountPerKg,
      openingBalance,
      portalUsername: body.portalUsername ? String(body.portalUsername) : undefined,
      portalPassword: body.portalPassword ? String(body.portalPassword) : undefined,
      notes: body.notes ? String(body.notes) : undefined,
      updatedById: user.id,
      updatedByName: user.fullName,
    })

    broadcastPaymentUpdate({
      type: 'opening_balance_updated',
      hotelId: hotel.id,
      updatedAt: new Date().toISOString(),
    })

    return NextResponse.json({ success: true, hotel }, { status: 201 })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to create hotel' }, { status: 400 })
  }
}
