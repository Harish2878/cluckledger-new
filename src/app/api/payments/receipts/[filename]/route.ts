import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/route-guard'
import { getPaymentByReceiptUrl } from '@/lib/db'

function getReceiptsDir(): string {
  const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME)
  const dir = isServerless
    ? path.join(os.tmpdir(), 'chicken-shop-receipts')
    : path.join(process.cwd(), 'data', 'receipts')
  if (!fs.existsSync(dir)) {
    try {
      fs.mkdirSync(dir, { recursive: true })
    } catch {}
  }
  return dir
}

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

  const targetDir = getReceiptsDir()
  const filePath = path.join(targetDir, safeName)
  if (!fs.existsSync(filePath)) {
    return NextResponse.json({ error: 'Receipt file missing on disk' }, { status: 404 })
  }

  const ext = path.extname(safeName).toLowerCase()
  const contentType = CONTENT_TYPES[ext] || 'application/octet-stream'
  const buffer = fs.readFileSync(filePath)

  return new NextResponse(buffer, {
    headers: {
      'Content-Type': contentType,
      'Content-Disposition': `inline; filename="${payment.receiptName || safeName}"`,
      'Cache-Control': 'private, max-age=86400',
    },
  })
}
