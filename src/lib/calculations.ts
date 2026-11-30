import { BillItem, PaymentStatus } from '@/types'

/**
 * Get current business date (YYYY-MM-DD) in Asia/Kolkata timezone.
 */
export function getISTDate(offsetDays = 0): string {
  const now = new Date()
  if (offsetDays !== 0) {
    now.setDate(now.getDate() + offsetDays)
  }
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

export function rupeesToPaise(rupees: number): number {
  if (!Number.isFinite(rupees)) return 0
  return Math.round(rupees * 100)
}

export function paiseToRupees(paise: number): number {
  if (!Number.isFinite(paise)) return 0
  return Math.round(paise) / 100
}

export function kgToGrams(kg: number): number {
  if (!Number.isFinite(kg)) return 0
  return Math.round(kg * 1000)
}

export function gramsToKg(grams: number): number {
  if (!Number.isFinite(grams)) return 0
  return Math.round(grams) / 1000
}

export function formatINR(amount: number, decimals = 2): string {
  const safe = Number.isFinite(amount) ? amount : 0
  const hasFraction = Math.abs(safe % 1) > 0.001
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: hasFraction ? decimals : 0,
    maximumFractionDigits: decimals,
  }).format(safe)
}

export function formatDateIN(isoDate: string): string {
  if (!isoDate) return ''
  const parts = isoDate.split('-')
  if (parts.length !== 3) return isoDate
  return `${parts[2]}/${parts[1]}/${parts[0]}`
}

export function formatDateTimeIST(isoTimestamp: string): string {
  if (!isoTimestamp) return ''
  try {
    const dt = new Date(isoTimestamp)
    if (isNaN(dt.getTime())) return isoTimestamp
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(dt)
  } catch {
    return isoTimestamp
  }
}

export function formatTimeIST(isoTimestamp: string): string {
  if (!isoTimestamp) return ''
  try {
    const dt = new Date(isoTimestamp)
    if (isNaN(dt.getTime())) return isoTimestamp
    return new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kolkata',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(dt)
  } catch {
    return isoTimestamp
  }
}

/**
 * Calculates authoritative bill item totals using integer paise and integer grams.
 * Formula:
 *   Final Rate = Original Rate - Discount Per KG
 *   Original Amount = Quantity * Original Rate
 *   Total Discount = Quantity * Discount Per KG
 *   Final Amount = Original Amount - Total Discount
 */
export function calculateBillItem(input: {
  id?: string
  itemName: string
  quantityKg: number
  originalRatePerKg: number
  discountPerKg: number
}): BillItem {
  const qtyGrams = Math.max(0, kgToGrams(Number(input.quantityKg) || 0))
  const origRatePaise = Math.max(0, rupeesToPaise(Number(input.originalRatePerKg) || 0))
  const rawDiscPaise = Math.max(0, rupeesToPaise(Number(input.discountPerKg) || 0))
  // Clamp discount so it never exceeds original rate
  const discPaise = Math.min(rawDiscPaise, origRatePaise)
  const finalRatePaise = origRatePaise - discPaise

  const origAmountPaise = Math.round((qtyGrams * origRatePaise) / 1000)
  const totalDiscPaise = Math.round((qtyGrams * discPaise) / 1000)
  const finalAmountPaise = origAmountPaise - totalDiscPaise

  return {
    id: input.id || `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    itemName: input.itemName.trim(),
    quantityKg: gramsToKg(qtyGrams),
    originalRatePerKg: paiseToRupees(origRatePaise),
    discountPerKg: paiseToRupees(discPaise),
    finalRatePerKg: paiseToRupees(finalRatePaise),
    originalAmount: paiseToRupees(origAmountPaise),
    totalDiscount: paiseToRupees(totalDiscPaise),
    finalAmount: paiseToRupees(finalAmountPaise),
  }
}

export function derivePaymentStatus(finalPayablePaise: number, amountPaidPaise: number): PaymentStatus {
  if (amountPaidPaise >= finalPayablePaise && finalPayablePaise >= 0) {
    return 'Fully Paid'
  }
  if (amountPaidPaise > 0) {
    return 'Partially Paid'
  }
  return 'Pending'
}
