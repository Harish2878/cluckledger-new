import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseRouteAuthClient, isSupabaseConfigured } from '@/lib/supabase'
import { PRIVATE_NO_STORE_HEADERS } from '@/lib/security'

export async function GET(req: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { valid: false },
      { status: 200, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  try {
    const { supabase } = createSupabaseRouteAuthClient(req)
    const { data, error } = await supabase.auth.getUser()
    if (error || !data.user) {
      return NextResponse.json(
        { valid: false },
        { status: 200, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    const email = String(data.user.email || '')
    const [local, domain] = email.split('@')
    const maskedEmail = email ? `${local.slice(0, 2)}***@${domain || 'hotel.in'}` : undefined

    return NextResponse.json(
      { valid: true, maskedEmail },
      { status: 200, headers: PRIVATE_NO_STORE_HEADERS }
    )
  } catch {
    return NextResponse.json(
      { valid: false },
      { status: 200, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }
}
