import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/route-guard'
import { getDashboardSummary, getHotelPortalSummary, getItemNameSuggestions } from '@/lib/sqlite'

export async function GET(req: NextRequest) {
  const user = requireAuth(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    if (user.role === 'hotel') {
      if (!user.hotelId) {
        return NextResponse.json({ error: 'Hotel assignment missing for this account' }, { status: 403 })
      }
      const hotelSummary = getHotelPortalSummary(user.hotelId)
      if (!hotelSummary) {
        return NextResponse.json({ error: 'Assigned hotel not found' }, { status: 404 })
      }
      return NextResponse.json({ success: true, role: 'hotel', hotelSummary })
    }

    const summary = getDashboardSummary()
    const itemSuggestions = getItemNameSuggestions()
    return NextResponse.json({ success: true, role: 'owner', summary, itemSuggestions })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to load dashboard' }, { status: 500 })
  }
}
