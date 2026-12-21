import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/route-guard'
import { PRIVATE_NO_STORE_HEADERS } from '@/lib/security'

export async function GET(req: NextRequest) {
  const user = await requireAuth(req)
  if (!user) {
    return NextResponse.json(
      { authenticated: false, user: null },
      { status: 200, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }
  return NextResponse.json(
    { authenticated: true, user },
    { status: 200, headers: PRIVATE_NO_STORE_HEADERS }
  )
}
