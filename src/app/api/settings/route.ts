import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, requireOwner } from '@/lib/route-guard'
import { getShopProfile, isUsingSupabase, updateShopSettings } from '@/lib/db'

export async function GET(req: NextRequest) {
  const user = await requireAuth(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const shop = await getShopProfile()
  return NextResponse.json({
    success: true,
    shop,
    database: {
      provider: isUsingSupabase() ? 'Supabase PostgreSQL' : 'Local SQLite',
      isSupabase: isUsingSupabase(),
    },
  })
}

export async function PUT(req: NextRequest) {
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
    if (!body.shopName || !body.shopContact || !body.shopAddress) {
      return NextResponse.json(
        { error: 'Business Name, Shop Address, and Contact Number are required.' },
        { status: 400 }
      )
    }
    const updated = await updateShopSettings(user.id, {
      shopName: String(body.shopName),
      shopContact: String(body.shopContact),
      shopAddress: String(body.shopAddress),
    })
    return NextResponse.json({ success: true, user: updated })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Update failed' }, { status: 500 })
  }
}
