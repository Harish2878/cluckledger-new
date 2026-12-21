import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/route-guard'
import { getPushStatusForUser } from '@/lib/db'
import { isWebPushConfigured } from '@/lib/push'
import { PRIVATE_NO_STORE_HEADERS, safeJsonError } from '@/lib/security'

export async function GET(req: NextRequest) {
  const user = await requireAuth(req)
  if (!user) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  if (user.role === 'hotel' && !user.hotelId) {
    return NextResponse.json(
      {
        success: true,
        supported: isWebPushConfigured(),
        subscribedThisDevice: false,
        activeDeviceCount: 0,
      },
      { headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  try {
    const endpoint = new URL(req.url).searchParams.get('endpoint') || undefined
    const status = await getPushStatusForUser(user, endpoint)
    return NextResponse.json(
      {
        success: true,
        supported: isWebPushConfigured(),
        vapidPublicKey: (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || '').trim() || null,
        ...status,
      },
      { headers: PRIVATE_NO_STORE_HEADERS }
    )
  } catch (err) {
    return safeJsonError(err, 'Failed to check push notification status', 500, 'push.status')
  }
}
