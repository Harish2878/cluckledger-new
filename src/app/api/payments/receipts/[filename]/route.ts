import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/route-guard'
import { getPaymentByReceiptUrl, isUsingSupabase } from '@/lib/db'
import { downloadReceiptFromStorage } from '@/lib/supabase'

const CONTENT_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
}

function getCandidateDirs(): string[] {
  return [
    path.join(os.tmpdir(), 'chicken-shop-receipts'),
    path.join(process.cwd(), 'data', 'receipts'),
  ]
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ filename: string }> }
) {
  const user = await requireAuth(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { filename } = await params
  const safeName = path.basename(filename)
  if (!safeName || !/^[a-zA-Z0-9._-]+$/.test(safeName)) {
    return NextResponse.json({ error: 'Invalid filename' }, { status: 400 })
  }

  const payment = await getPaymentByReceiptUrl(`/api/payments/receipts/${safeName}`)
  if (!payment) {
    return NextResponse.json({ error: 'Receipt record not found' }, { status: 404 })
  }

  // Strictly isolate receipts so hotels cannot access another hotel's uploaded receipts
  if (user.role === 'hotel' && payment.hotelId !== user.hotelId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  let buffer: Buffer | null = null
  if (isUsingSupabase()) {
    buffer = await downloadReceiptFromStorage(safeName)
  }

  if (!buffer) {
    for (const dir of getCandidateDirs()) {
      const filePath = path.join(dir, safeName)
      if (fs.existsSync(filePath)) {
        buffer = fs.readFileSync(filePath)
        break
      }
    }
  }

  if (!buffer) {
    return NextResponse.json({ error: 'Receipt file missing' }, { status: 404 })
  }

  const ext = path.extname(safeName).toLowerCase()
  const contentType = CONTENT_TYPES[ext] || 'application/octet-stream'

  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      'Content-Type': contentType,
      'Content-Disposition': `inline; filename="${safeName}"`,
      'Cache-Control': 'private, max-age=3600',
    },
  })
}
