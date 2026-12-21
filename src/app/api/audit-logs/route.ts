import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, requireOwner } from '@/lib/route-guard'
import { listAuditLogs } from '@/lib/db'
import { PRIVATE_NO_STORE_HEADERS, safeJsonError } from '@/lib/security'

export async function GET(req: NextRequest) {
  const user = await requireOwner(req)
  if (!user) {
    const auth = await requireAuth(req)
    return NextResponse.json(
      { error: auth ? 'Forbidden: Shop Owner permission required' : 'Unauthorized' },
      { status: auth ? 403 : 401, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  try {
    const sp = new URL(req.url).searchParams
    const rawLimit = Number(sp.get('limit') || 50)
    const rawOffset = Number(sp.get('offset') || 0)
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(1, Math.floor(rawLimit)), 100) : 50
    const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.floor(rawOffset)) : 0
    const logs = await listAuditLogs(limit, offset)
    return NextResponse.json(
      { success: true, logs, limit, offset },
      { headers: PRIVATE_NO_STORE_HEADERS }
    )
  } catch (err) {
    return safeJsonError(err, 'Failed to load audit logs', 500, 'auditLogs.get')
  }
}
