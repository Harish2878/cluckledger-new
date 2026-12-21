import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, requireOwner } from '@/lib/route-guard'
import { createBill, getItemNameSuggestions, listBills, recordAuditLog } from '@/lib/db'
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
} from '@/lib/security'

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
    const date = sp.get('date') || undefined
    const fromDate = sp.get('fromDate') || undefined
    const toDate = sp.get('toDate') || undefined

    if (date && !isValidIsoDate(date)) {
      return NextResponse.json(
        { error: 'Invalid date filter format (expected YYYY-MM-DD).' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }
    if (fromDate && !isValidIsoDate(fromDate)) {
      return NextResponse.json(
        { error: 'Invalid fromDate filter format (expected YYYY-MM-DD).' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }
    if (toDate && !isValidIsoDate(toDate)) {
      return NextResponse.json(
        { error: 'Invalid toDate filter format (expected YYYY-MM-DD).' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    const bills = await listBills({
      hotelId: enforcedHotelId,
      date,
      fromDate,
      toDate,
      paymentStatus: sp.get('paymentStatus') || undefined,
      search: sanitizeText(sp.get('search') || '', 120) || undefined,
    })

    const itemSuggestions = user.role === 'owner' ? await getItemNameSuggestions() : []
    return NextResponse.json(
      { success: true, bills, itemSuggestions },
      { headers: PRIVATE_NO_STORE_HEADERS }
    )
  } catch (err) {
    return safeJsonError(err, 'Failed to fetch bills', 500, 'bills.get')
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

  const user = await requireOwner(req)
  if (!user) {
    const auth = await requireAuth(req)
    return NextResponse.json(
      { error: auth ? 'Forbidden: Shop Owner permission required' : 'Unauthorized' },
      { status: auth ? 403 : 401, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  const limit = checkRateLimit(`bills:post:${user.id}`, 120, 60 * 1000)
  if (!limit.allowed) return rateLimitResponse(limit.retryAfterSeconds)

  try {
    const body = await req.json()
    const hotelId = sanitizeText(body.hotelId, 80)
    const date = sanitizeText(body.date, 20)
    const rawItems = Array.isArray(body.items) ? body.items : []
    const advancePaid = Number(body.advancePaid ?? 0)
    const paymentMode = body.paymentMode || 'Cash'
    const notes = sanitizeText(body.notes, 500)

    if (!isValidId(hotelId)) {
      return NextResponse.json(
        { error: 'Please select a valid hotel.' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }
    if (date && !isValidIsoDate(date)) {
      return NextResponse.json(
        { error: 'Invalid bill date (expected YYYY-MM-DD).' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }
    if (rawItems.length === 0 || rawItems.length > 100) {
      return NextResponse.json(
        { error: 'A bill must contain between 1 and 100 items.' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }
    if (!isValidFiniteNumber(advancePaid, 0, 100_000_000)) {
      return NextResponse.json(
        { error: 'Advance paid must be a valid non-negative amount.' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }
    if (!isValidPaymentMode(paymentMode, true)) {
      return NextResponse.json(
        { error: 'Invalid payment mode.' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    const sanitizedItems = rawItems.map((it: any) => ({
      itemName: sanitizeText(it?.itemName, 120),
      quantityKg: Number(it?.quantityKg),
      originalRatePerKg: Number(it?.originalRatePerKg),
      discountPerKg: Number(it?.discountPerKg ?? 0),
    }))

    const bill = await createBill({
      date,
      hotelId,
      billDiscountOverridePerKg:
        body.billDiscountOverridePerKg !== null &&
        body.billDiscountOverridePerKg !== undefined &&
        body.billDiscountOverridePerKg !== ''
          ? Number(body.billDiscountOverridePerKg)
          : null,
      items: sanitizedItems,
      advancePaid,
      paymentMode,
      notes: notes || undefined,
    })

    await recordAuditLog({
      actor: user,
      action: 'bill_created',
      resourceType: 'bill',
      resourceId: bill.id,
      ipAddress: getClientIp(req),
      metadata: {
        billNo: bill.billNo,
        hotelId: bill.hotelId,
        finalPayableAmount: bill.finalPayableAmount,
        advancePaid: bill.amountPaid,
      },
    })

    return NextResponse.json(
      { success: true, bill },
      { status: 201, headers: PRIVATE_NO_STORE_HEADERS }
    )
  } catch (err) {
    return safeJsonError(err, 'Failed to create bill', 400, 'bills.post', true)
  }
}
