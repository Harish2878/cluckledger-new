import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, requireOwner } from '@/lib/route-guard'
import { createBill, getItemNameSuggestions, listBills } from '@/lib/db'

export async function GET(req: NextRequest) {
  const user = await requireAuth(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    const sp = new URL(req.url).searchParams
    // Strictly enforce hotel isolation on server for hotel role
    const enforcedHotelId =
      user.role === 'hotel' ? user.hotelId || '__none__' : sp.get('hotelId') || undefined

    const bills = await listBills({
      hotelId: enforcedHotelId,
      date: sp.get('date') || undefined,
      fromDate: sp.get('fromDate') || undefined,
      toDate: sp.get('toDate') || undefined,
      paymentStatus: sp.get('paymentStatus') || undefined,
      search: sp.get('search') || undefined,
    })

    const itemSuggestions = user.role === 'owner' ? await getItemNameSuggestions() : []
    return NextResponse.json({ success: true, bills, itemSuggestions })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to fetch bills' }, { status: 500 })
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
    const bill = await createBill({
      date: String(body.date || ''),
      hotelId: String(body.hotelId || ''),
      billDiscountOverridePerKg:
        body.billDiscountOverridePerKg !== null &&
        body.billDiscountOverridePerKg !== undefined &&
        body.billDiscountOverridePerKg !== ''
          ? Number(body.billDiscountOverridePerKg)
          : null,
      items: Array.isArray(body.items) ? body.items : [],
      advancePaid: Number(body.advancePaid || 0),
      paymentMode: body.paymentMode || 'Cash',
      notes: body.notes ? String(body.notes) : undefined,
    })
    return NextResponse.json({ success: true, bill }, { status: 201 })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to create bill' }, { status: 400 })
  }
}
