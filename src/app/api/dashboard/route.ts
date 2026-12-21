import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/route-guard'
import { getDashboardSummary, getHotelPortalSummary, getItemNameSuggestions } from '@/lib/db'
import { PRIVATE_NO_STORE_HEADERS, safeJsonError } from '@/lib/security'

export async function GET(req: NextRequest) {
  const user = await requireAuth(req)
  if (!user) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  try {
    if (user.role === 'hotel') {
      if (!user.hotelId) {
        return NextResponse.json(
          { error: 'Hotel assignment missing for this account' },
          { status: 403, headers: PRIVATE_NO_STORE_HEADERS }
        )
      }
      const hotelSummary = await getHotelPortalSummary(user.hotelId)
      if (!hotelSummary) {
        return NextResponse.json(
          { error: 'Assigned hotel not found' },
          { status: 404, headers: PRIVATE_NO_STORE_HEADERS }
        )
      }
      return NextResponse.json(
        { success: true, role: 'hotel', hotelSummary },
        { headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    const [summary, itemSuggestions] = await Promise.all([
      getDashboardSummary(),
      getItemNameSuggestions(),
    ])
    return NextResponse.json(
      { success: true, role: 'owner', summary, itemSuggestions },
      { headers: PRIVATE_NO_STORE_HEADERS }
    )
  } catch (err) {
    return safeJsonError(err, 'Failed to load dashboard', 500, 'dashboard.get')
  }
}
