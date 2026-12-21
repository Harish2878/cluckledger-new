import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/route-guard'
import {
  isUsingSupabase,
  listPayments,
  recordAuditLog,
  recordPayment,
  submitHotelPayment,
} from '@/lib/db'
import { deleteReceiptFromStorage, uploadReceiptToStorage } from '@/lib/supabase'
import { PaymentApprovalStatus, PaymentMode } from '@/types'
import {
  assertSameOrigin,
  checkRateLimit,
  getClientIp,
  isValidFiniteNumber,
  isValidId,
  isValidIsoDate,
  isValidPaymentMode,
  PRIVATE_NO_STORE_HEADERS,
  rateLimitResponse,
  safeJsonError,
  sanitizeText,
  validateReceiptSignature,
} from '@/lib/security'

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
  if (process.env.DATA_DIR) {
    return path.join(process.env.DATA_DIR, 'receipts')
  }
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

async function cleanupUploadedReceipt(safeFilename: string | null): Promise<void> {
  if (!safeFilename) return
  if (isUsingSupabase()) {
    await deleteReceiptFromStorage(safeFilename)
  } else {
    try {
      const target = path.join(resolveLocalReceiptsDir(), safeFilename)
      if (fs.existsSync(target)) {
        fs.unlinkSync(target)
      }
    } catch {
      // Best-effort cleanup
    }
  }
}

async function saveUploadedReceipt(file: File): Promise<{
  receiptUrl: string
  receiptName: string
  safeFilename: string
}> {
  if (file.size <= 0) {
    throw new Error('Uploaded receipt file is empty.')
  }
  if (file.size > MAX_RECEIPT_BYTES) {
    throw new Error('Receipt file exceeds the 5 MB limit.')
  }

  const origName = sanitizeText(path.basename(file.name || 'receipt'), 120) || 'receipt'
  const rawExt = path.extname(origName).toLowerCase()
  const mimeExt = MIME_TO_EXT[String(file.type || '').toLowerCase()] || ''
  const ext = ALLOWED_EXTS.has(rawExt) ? rawExt : mimeExt
  if (!ext || !ALLOWED_EXTS.has(ext)) {
    throw new Error('Receipt must be a PNG, JPG, WEBP image, or PDF document.')
  }

  const buf = Buffer.from(await file.arrayBuffer())
  // Verify actual file magic bytes (do not rely solely on extension or client MIME type)
  const sigCheck = validateReceiptSignature(buf, ext)
  if (!sigCheck.valid) {
    throw new Error(sigCheck.reason || 'Receipt file content does not match its declared type.')
  }

  const safeFilename = `rcpt_${Date.now()}_${crypto.randomBytes(6).toString('hex')}${ext}`
  const contentType = sigCheck.detectedMime || EXT_TO_MIME[ext] || 'application/octet-stream'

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
    safeFilename,
  }
}

export async function GET(req: NextRequest) {
  const user = await requireAuth(req)
  if (!user) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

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
    return NextResponse.json({ success: true, payments }, { headers: PRIVATE_NO_STORE_HEADERS })
  } catch (err) {
    return safeJsonError(err, 'Failed to load payments', 500, 'payments.get')
  }
}

export async function POST(req: NextRequest) {
  const originCheck = assertSameOrigin(req)
  if (!originCheck.ok) {
    return NextResponse.json(
      { error: 'Forbidden request origin.' },
      { status: 403, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  const user = await requireAuth(req)
  if (!user) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  const ip = getClientIp(req)
  const limit = checkRateLimit(`payments:post:${user.id}`, 30, 60 * 1000)
  if (!limit.allowed) return rateLimitResponse(limit.retryAfterSeconds)

  let uploadedFilename: string | null = null
  try {
    const ct = (req.headers.get('content-type') || '').toLowerCase()
    let hotelId = ''
    let billId: string | null = null
    let amount = 0
    let paymentDate = ''
    let paymentMode: PaymentMode = 'Cash'
    let transactionRef: string | undefined
    let notes: string | undefined
    let pendingReceiptFile: File | null = null

    if (ct.includes('multipart/form-data')) {
      const form = await req.formData()
      hotelId = sanitizeText(form.get('hotelId'), 80)
      billId = form.get('billId') ? sanitizeText(form.get('billId'), 80) : null
      amount = Number(form.get('amount') || 0)
      paymentDate = sanitizeText(form.get('paymentDate'), 20)
      paymentMode = (sanitizeText(form.get('paymentMode') || 'UPI', 20) as PaymentMode) || 'UPI'
      const refVal = form.get('transactionRef')
      transactionRef = refVal ? sanitizeText(refVal, 120) : undefined
      const notesVal = form.get('notes')
      notes = notesVal ? sanitizeText(notesVal, 500) : undefined

      const receiptFile = form.get('receipt')
      if (receiptFile instanceof File && receiptFile.size > 0) {
        pendingReceiptFile = receiptFile
      }
    } else {
      const body = await req.json()
      hotelId = sanitizeText(body.hotelId, 80)
      billId = body.billId ? sanitizeText(body.billId, 80) : null
      amount = Number(body.amount || 0)
      paymentDate = sanitizeText(body.paymentDate, 20)
      paymentMode = (body.paymentMode || 'Cash') as PaymentMode
      transactionRef = body.transactionRef ? sanitizeText(body.transactionRef, 120) : undefined
      notes = body.notes ? sanitizeText(body.notes, 500) : undefined
    }

    // Validate ALL fields BEFORE uploading any receipt file to prevent orphaned storage objects
    if (!isValidFiniteNumber(amount, 0.01, 100_000_000)) {
      return NextResponse.json(
        { error: 'Payment amount must be greater than zero.' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }
    if (paymentDate && !isValidIsoDate(paymentDate)) {
      return NextResponse.json(
        { error: 'Invalid payment date (expected YYYY-MM-DD).' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    if (user.role === 'hotel') {
      if (!user.hotelId) {
        return NextResponse.json(
          { error: 'Hotel account is not linked to a hotel record.' },
          { status: 403, headers: PRIVATE_NO_STORE_HEADERS }
        )
      }
      if (!isValidPaymentMode(paymentMode, false)) {
        return NextResponse.json(
          { error: 'Payment method must be Cash, UPI, or Bank Transfer.' },
          { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
        )
      }

      let receiptUrl: string | null = null
      let receiptName: string | null = null
      if (pendingReceiptFile) {
        const saved = await saveUploadedReceipt(pendingReceiptFile)
        receiptUrl = saved.receiptUrl
        receiptName = saved.receiptName
        uploadedFilename = saved.safeFilename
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

      await recordAuditLog({
        actor: user,
        action: 'payment_submitted',
        resourceType: 'payment',
        resourceId: payment.id,
        ipAddress: ip,
        metadata: { hotelId: user.hotelId, amount, paymentMode, hasReceipt: Boolean(receiptUrl) },
      })

      return NextResponse.json(
        { success: true, payment, payments: [payment] },
        { status: 201, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    if (!isValidId(hotelId)) {
      return NextResponse.json(
        { error: 'Please select a valid hotel.' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }
    if (billId && !isValidId(billId)) {
      return NextResponse.json(
        { error: 'Invalid bill identifier.' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }
    if (!isValidPaymentMode(paymentMode, true)) {
      return NextResponse.json(
        { error: 'Invalid payment mode.' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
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

    await recordAuditLog({
      actor: user,
      action: 'payment_recorded',
      resourceType: 'payment',
      resourceId: payments[0]?.id || null,
      ipAddress: ip,
      metadata: { hotelId, billId, amount, paymentMode },
    })

    return NextResponse.json(
      { success: true, payments, payment: payments[0] },
      { status: 201, headers: PRIVATE_NO_STORE_HEADERS }
    )
  } catch (err) {
    // Delete uploaded file if DB insert failed to avoid orphaned storage objects
    await cleanupUploadedReceipt(uploadedFilename)
    return safeJsonError(err, 'Failed to submit payment', 400, 'payments.post', true)
  }
}
