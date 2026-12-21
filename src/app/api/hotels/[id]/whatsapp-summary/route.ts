import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, requireOwner } from '@/lib/route-guard'
import { getHotelWhatsappSummary } from '@/lib/db'
import {
  isValidId,
  isValidIsoDate,
  PRIVATE_NO_STORE_HEADERS,
  safeJsonError,
} from '@/lib/security'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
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
      { error: 'Invalid hotel identifier' },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  const dateParam = new URL(req.url).searchParams.get('date') || undefined
  if (dateParam && !isValidIsoDate(dateParam)) {
    return NextResponse.json(
      { error: 'Invalid date format (expected YYYY-MM-DD).' },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  try {
    const summary = await getHotelWhatsappSummary(id, dateParam)
    if (!summary) {
      return NextResponse.json(
        { error: 'Hotel not found' },
        { status: 404, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }
    return NextResponse.json(
      { success: true, summary },
      { headers: PRIVATE_NO_STORE_HEADERS }
    )
  } catch (err) {
    return safeJsonError(
      err,
      'Failed to load hotel WhatsApp summary',
      500,
      'hotels.whatsappSummary.get'
    )
  }
}
