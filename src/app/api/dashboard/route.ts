import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/route-guard'
import { getDashboardSummary, getHotelPortalSummary, getItemNameSuggestions } from '@/lib/db'

export async function GET(req: NextRequest) {
  const user = await requireAuth(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    if (user.role === 'hotel') {
      if (!user.hotelId) {
        return NextResponse.json({ error: 'Hotel assignment missing for this account' }, { status: 403 })
      }
      const hotelSummary = await getHotelPortalSummary(user.hotelId)
      if (!hotelSummary) {
        return NextResponse.json({ error: 'Assigned hotel not found' }, { status: 404 })
      }
      return NextResponse.json({ success: true, role: 'hotel', hotelSummary })
    }

    const [summary, itemSuggestions] = await Promise.all([
      getDashboardSummary(),
      getItemNameSuggestions(),
    ])
    return NextResponse.json({ success: true, role: 'owner', summary, itemSuggestions })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to load dashboard' }, { status: 500 })
  }
}
