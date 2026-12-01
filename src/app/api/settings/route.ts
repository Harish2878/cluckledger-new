import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, requireOwner } from '@/lib/route-guard'
import { getShopProfile, updateShopSettings } from '@/lib/sqlite'

export async function GET(req: NextRequest) {
  const user = requireAuth(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return NextResponse.json({ success: true, shop: getShopProfile() })
}

export async function PUT(req: NextRequest) {
  const user = requireOwner(req)
  if (!user) {
    const auth = requireAuth(req)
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
    const updated = updateShopSettings(user.id, {
      shopName: String(body.shopName),
      shopContact: String(body.shopContact),
      shopAddress: String(body.shopAddress),
    })
    return NextResponse.json({ success: true, user: updated })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Update failed' }, { status: 500 })
  }
}
