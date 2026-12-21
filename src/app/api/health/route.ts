import { NextResponse } from 'next/server'
import { isUsingSupabase } from '@/lib/db'
import { PRIVATE_NO_STORE_HEADERS } from '@/lib/security'

export const dynamic = 'force-dynamic'

export async function GET() {
  return NextResponse.json(
    {
      status: 'ok',
      service: 'cluckledger',
      provider: isUsingSupabase() ? 'supabase' : 'sqlite',
      timestamp: new Date().toISOString(),
    },
    { status: 200, headers: PRIVATE_NO_STORE_HEADERS }
  )
}
