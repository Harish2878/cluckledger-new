import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/route-guard'
import { getPaymentByReceiptUrl, isUsingSupabase } from '@/lib/db'
import { downloadReceiptFromStorage } from '@/lib/supabase'
import { PRIVATE_NO_STORE_HEADERS } from '@/lib/security'

const CONTENT_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
}

function getCandidateDirs(): string[] {
  const dirs: string[] = []
  if (process.env.DATA_DIR) {
    dirs.push(path.join(process.env.DATA_DIR, 'receipts'))
  }
  dirs.push(
    path.join(os.tmpdir(), 'chicken-shop-receipts'),
    path.join(process.cwd(), 'data', 'receipts')
  )
  return dirs
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ filename: string }> }
) {
  const user = await requireAuth(req)
  if (!user) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  const { filename } = await params
  const safeName = path.basename(filename)
  if (
    !safeName ||
    safeName !== filename ||
    safeName.includes('..') ||
    !/^[a-zA-Z0-9._-]+\.(png|jpg|jpeg|webp|pdf)$/i.test(safeName)
  ) {
    return NextResponse.json(
      { error: 'Invalid filename' },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  const payment = await getPaymentByReceiptUrl(`/api/payments/receipts/${safeName}`)
  if (!payment) {
    return NextResponse.json(
      { error: 'Receipt record not found' },
      { status: 404, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  // Strictly isolate receipts so hotels cannot access another hotel's uploaded receipts
  if (user.role === 'hotel' && payment.hotelId !== user.hotelId) {
    return NextResponse.json(
      { error: 'Forbidden' },
      { status: 403, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  let buffer: Buffer | null = null
  if (isUsingSupabase()) {
    buffer = await downloadReceiptFromStorage(safeName)
  }

  if (!buffer) {
    for (const dir of getCandidateDirs()) {
      const resolvedDir = path.resolve(dir)
      const resolvedFile = path.resolve(dir, safeName)
      if (!resolvedFile.startsWith(resolvedDir + path.sep)) continue
      if (fs.existsSync(resolvedFile)) {
        buffer = fs.readFileSync(resolvedFile)
        break
      }
    }
  }

  if (!buffer) {
    return NextResponse.json(
      { error: 'Receipt file missing' },
      { status: 404, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  const ext = path.extname(safeName).toLowerCase()
  const contentType = CONTENT_TYPES[ext] || 'application/octet-stream'
  const forceDownload = new URL(req.url).searchParams.get('download') === '1'

  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      'Content-Type': contentType,
      'Content-Disposition': `${forceDownload ? 'attachment' : 'inline'}; filename="${safeName}"`,
      'Content-Security-Policy': "frame-ancestors 'self'",
      'Referrer-Policy': 'no-referrer',
      ...PRIVATE_NO_STORE_HEADERS,
    },
  })
}
