import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, requireOwner } from '@/lib/route-guard'
import { getDailyRate, getDailyRateHistory, updateDailyRate } from '@/lib/db'

export async function GET(req: NextRequest) {
  const user = await requireAuth(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    const [rate, history] = await Promise.all([
      getDailyRate(),
      user.role === 'owner' ? getDailyRateHistory(15) : Promise.resolve([]),
    ])
    return NextResponse.json({ success: true, rate, history })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to fetch daily rate' }, { status: 500 })
  }
}

async function handleRateMutation(req: NextRequest) {
  const user = await requireOwner(req)
  if (!user) {
    const auth = await requireAuth(req)
    return NextResponse.json(
      { error: auth ? 'Forbidden: Only Shop Owner can update daily chicken rate.' : 'Unauthorized' },
      { status: auth ? 403 : 401 }
    )
  }

  try {
    const body = await req.json()
    const ratePerKg = Number(body.ratePerKg)
    if (!Number.isFinite(ratePerKg) || ratePerKg <= 0) {
      return NextResponse.json({ error: 'Please enter a valid positive chicken rate per KG.' }, { status: 400 })
    }

    const rate = await updateDailyRate(ratePerKg, user)
    const history = await getDailyRateHistory(15)
    return NextResponse.json({ success: true, rate, history })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to update daily rate' }, { status: 400 })
  }
}

export async function POST(req: NextRequest) {
  return handleRateMutation(req)
}

export async function PUT(req: NextRequest) {
  return handleRateMutation(req)
}
