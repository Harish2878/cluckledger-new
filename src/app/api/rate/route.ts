import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, requireOwner } from '@/lib/route-guard'
import { getDailyRate, getDailyRateHistory, recordAuditLog, updateDailyRate } from '@/lib/db'
import { dispatchPaperRatePushNotifications } from '@/lib/push'
import {
  assertSameOrigin,
  checkRateLimit,
  getClientIp,
  isValidFiniteNumber,
  PRIVATE_NO_STORE_HEADERS,
  rateLimitResponse,
  safeJsonError,
} from '@/lib/security'

export async function GET(req: NextRequest) {
  const user = await requireAuth(req)
  if (!user) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  try {
    const [rate, history] = await Promise.all([
      getDailyRate(),
      user.role === 'owner' ? getDailyRateHistory(15) : Promise.resolve([]),
    ])
    return NextResponse.json(
      { success: true, rate, history },
      { headers: PRIVATE_NO_STORE_HEADERS }
    )
  } catch (err) {
    return safeJsonError(err, 'Failed to fetch daily rate', 500, 'rate.get')
  }
}

async function handleRateMutation(req: NextRequest) {
  const originCheck = assertSameOrigin(req)
  if (!originCheck.ok) {
    return NextResponse.json(
      { error: 'Forbidden request origin.' },
      { status: 403, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  const user = await requireOwner(req)
  if (!user) {
    const auth = await requireAuth(req)
    return NextResponse.json(
      {
        error: auth
          ? 'Forbidden: Only Shop Owner can update daily chicken rate.'
          : 'Unauthorized',
      },
      { status: auth ? 403 : 401, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  const limit = checkRateLimit(`rate:put:${user.id}`, 60, 60 * 1000)
  if (!limit.allowed) return rateLimitResponse(limit.retryAfterSeconds)

  try {
    const body = await req.json()
    const ratePerKg = Number(body.ratePerKg)
    if (!isValidFiniteNumber(ratePerKg, 0.01, 100000)) {
      return NextResponse.json(
        { error: 'Please enter a valid positive chicken rate per KG (up to ₹1,00,000).' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    const rate = await updateDailyRate(ratePerKg, user)
    await recordAuditLog({
      actor: user,
      action: 'rate_updated',
      resourceType: 'daily_rate',
      resourceId: '1',
      ipAddress: getClientIp(req),
      metadata: { ratePerKg: rate.ratePerKg },
    })
    const history = await getDailyRateHistory(15)
    const latestHist = history[0]
    const rateChanged = latestHist
      ? latestHist.previousRatePerKg === null ||
        latestHist.ratePerKg !== latestHist.previousRatePerKg
      : true

    let pushDelivery = null
    if (latestHist) {
      pushDelivery = await dispatchPaperRatePushNotifications({
        ratePerKg: rate.ratePerKg,
        rateHistoryId: latestHist.id,
        rateChanged,
      })
    }

    return NextResponse.json(
      { success: true, rate, history, pushDelivery },
      { headers: PRIVATE_NO_STORE_HEADERS }
    )
  } catch (err) {
    return safeJsonError(err, 'Failed to update daily rate', 400, 'rate.put', true)
  }
}

export async function POST(req: NextRequest) {
  return handleRateMutation(req)
}

export async function PUT(req: NextRequest) {
  return handleRateMutation(req)
}
