import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/route-guard'
import { isUsingSupabase, listPayments, recordPayment, submitHotelPayment } from '@/lib/db'
import { uploadReceiptToStorage } from '@/lib/supabase'
import { PaymentApprovalStatus, PaymentMode } from '@/types'

const MAX_RECEIPT_BYTES = 5 * 1024 * 1024 // 5 MB
const ALLOWED_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.pdf'])
const MIME_TO_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
}
const EXT_TO_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
}

function resolveLocalReceiptsDir(): string {
  const isServerless = Boolean(
    process.env.VERCEL ||
      process.env.AWS_LAMBDA_FUNCTION_NAME ||
      process.env.NETLIFY ||
      process.env.NOW_REGION
  )
  if (isServerless) {
    return path.join(os.tmpdir(), 'chicken-shop-receipts')
  }
  return path.join(process.cwd(), 'data', 'receipts')
}

async function saveUploadedReceipt(file: File): Promise<{ receiptUrl: string; receiptName: string }> {
  if (file.size <= 0) {
    throw new Error('Uploaded receipt file is empty.')
  }
  if (file.size > MAX_RECEIPT_BYTES) {
    throw new Error('Receipt file exceeds the 5 MB limit.')
  }

  const origName = path.basename(file.name || 'receipt')
  const rawExt = path.extname(origName).toLowerCase()
  const mimeExt = MIME_TO_EXT[String(file.type || '').toLowerCase()] || ''
  const ext = ALLOWED_EXTS.has(rawExt) ? rawExt : mimeExt
  if (!ext || !ALLOWED_EXTS.has(ext)) {
    throw new Error('Receipt must be a PNG, JPG, WEBP image, or PDF document.')
  }

  const safeFilename = `rcpt_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${ext}`
  const buf = Buffer.from(await file.arrayBuffer())
  const contentType = EXT_TO_MIME[ext] || file.type || 'application/octet-stream'

  if (isUsingSupabase()) {
    await uploadReceiptToStorage(safeFilename, buf, contentType)
  } else {
    const dir = resolveLocalReceiptsDir()
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true })
    }
    fs.writeFileSync(path.join(dir, safeFilename), buf)
  }

  return {
    receiptUrl: `/api/payments/receipts/${safeFilename}`,
    receiptName: origName,
  }
}

export async function GET(req: NextRequest) {
  const user = await requireAuth(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    const sp = new URL(req.url).searchParams
    const enforcedHotelId =
      user.role === 'hotel' ? user.hotelId || '__none__' : sp.get('hotelId') || undefined
    const statusParam = sp.get('approvalStatus')
    const approvalStatus =
      statusParam === 'Pending' || statusParam === 'Approved' || statusParam === 'Rejected'
        ? (statusParam as PaymentApprovalStatus)
        : undefined

    const payments = await listPayments({
      hotelId: enforcedHotelId,
      billId: sp.get('billId') || undefined,
      approvalStatus,
    })
    return NextResponse.json({ success: true, payments })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to load payments' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const user = await requireAuth(req)
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const ct = (req.headers.get('content-type') || '').toLowerCase()
    let hotelId = ''
    let billId: string | null = null
    let amount = 0
    let paymentDate = ''
    let paymentMode: PaymentMode = 'Cash'
    let transactionRef: string | undefined
    let notes: string | undefined
    let receiptUrl: string | null = null
    let receiptName: string | null = null

    if (ct.includes('multipart/form-data')) {
      const form = await req.formData()
      hotelId = String(form.get('hotelId') || '')
      billId = form.get('billId') ? String(form.get('billId')) : null
      amount = Number(form.get('amount') || 0)
      paymentDate = String(form.get('paymentDate') || '')
      paymentMode = (String(form.get('paymentMode') || 'UPI') as PaymentMode) || 'UPI'
      const refVal = form.get('transactionRef')
      transactionRef = refVal ? String(refVal) : undefined
      const notesVal = form.get('notes')
      notes = notesVal ? String(notesVal) : undefined

      const receiptFile = form.get('receipt')
      if (receiptFile instanceof File && receiptFile.size > 0) {
        const saved = await saveUploadedReceipt(receiptFile)
        receiptUrl = saved.receiptUrl
        receiptName = saved.receiptName
      }
    } else {
      const body = await req.json()
      hotelId = String(body.hotelId || '')
      billId = body.billId ? String(body.billId) : null
      amount = Number(body.amount || 0)
      paymentDate = String(body.paymentDate || '')
      paymentMode = (body.paymentMode || 'Cash') as PaymentMode
      transactionRef = body.transactionRef ? String(body.transactionRef) : undefined
      notes = body.notes ? String(body.notes) : undefined
    }

    if (user.role === 'hotel') {
      if (!user.hotelId) {
        return NextResponse.json({ error: 'Hotel account is not linked to a hotel record.' }, { status: 403 })
      }
      const payment = await submitHotelPayment({
        hotelId: user.hotelId,
        amount,
        paymentDate,
        paymentMode,
        transactionRef,
        receiptUrl,
        receiptName,
        notes,
        actor: user,
      })
      return NextResponse.json({ success: true, payment, payments: [payment] }, { status: 201 })
    }

    const payments = await recordPayment({
      hotelId,
      billId,
      amount,
      paymentDate,
      paymentMode,
      transactionRef,
      notes,
      actor: user,
    })
    return NextResponse.json({ success: true, payments, payment: payments[0] }, { status: 201 })
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to submit payment' }, { status: 400 })
  }
}
