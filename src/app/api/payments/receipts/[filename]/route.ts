import fs from 'node:fs'
import path from 'node:path'
import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/route-guard'
import { getPaymentByReceiptUrl } from '@/lib/sqlite'

const RECEIPTS_DIR = path.join(process.cwd(), 'data', 'receipts')
const CONTENT_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ filename: string }> }
) {
  const user = requireAuth(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { filename } = await params
  const safeName = path.basename(filename)
  if (!safeName || !/^[a-zA-Z0-9._-]+$/.test(safeName)) {
    return NextResponse.json({ error: 'Invalid filename' }, { status: 400 })
  }

  const payment = getPaymentByReceiptUrl(`/api/payments/receipts/${safeName}`)
  if (!payment) {
    return NextResponse.json({ error: 'Receipt record not found' }, { status: 404 })
  }

  // Strictly isolate receipts so hotels cannot access another hotel's uploaded receipts
  if (user.role === 'hotel' && payment.hotelId !== user.hotelId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const filePath = path.join(RECEIPTS_DIR, safeName)
  if (!fs.existsSync(filePath)) {
    return NextResponse.json({ error: 'Receipt file missing on disk' }, { status: 404 })
  }

  const ext = path.extname(safeName).toLowerCase()
  const contentType = CONTENT_TYPES[ext] || 'application/octet-stream'
  const buffer = fs.readFileSync(filePath)

  return new NextResponse(buffer, {
    headers: {
      'Content-Type': contentType,
      'Content-Disposition': `inline; filename="${safeName}"`,
      'Cache-Control': 'private, max-age=3600',
    },
  })
}
