'use client'

import React, { useEffect, useRef, useState } from 'react'
import {
  BellRing,
  CheckCircle2,
  Clock,
  Tag,
  Eye,
  Download,
  Search,
  RotateCcw,
  WalletCards,
  RefreshCw,
  Building2,
  Phone,
  MapPin,
  Plus,
  X,
  AlertCircle,
  Upload,
  FileImage,
  XCircle,
  Sparkles,
} from 'lucide-react'
import {
  Bill,
  DailyRateInfo,
  HotelPortalSummary,
  OrderRequest,
  PaymentApprovalStatus,
  PaymentMode,
  PaymentRecord,
  User,
} from '@/types'
import { formatDateIN, formatDateTimeIST, formatINR, formatTimeIST, getISTDate } from '@/lib/calculations'
import ReceiptPreviewModal from '@/components/payments/ReceiptPreviewModal'
import CluckLedgerLogo from '@/components/branding/CluckLedgerLogo'
import PushNotificationToggle from '@/components/portal/PushNotificationToggle'
import HotelOrderRequestsSection from '@/components/portal/HotelOrderRequestsSection'
import {
  APP_CHECKOUT_TAGLINE,
  APP_NAME,
  APP_TAGLINE,
  DEFAULT_SHOP_ADDRESS,
  DEFAULT_SHOP_CONTACT,
  DEFAULT_SHOP_NAME,
} from '@/lib/branding'

export type HotelTab = 'hotel-dashboard' | 'hotel-bills' | 'hotel-payments'

interface HotelPortalViewProps {
  user: User
  activeTab: HotelTab
  hotelSummary: HotelPortalSummary | null
  dailyRate: DailyRateInfo | null
  bills: Bill[]
  payments: PaymentRecord[]
  orders: OrderRequest[]
  serverClockOffsetMs?: number
  loading: boolean
  onRefresh: () => void
  onSelectTab: (tab: HotelTab) => void
  onViewInvoice: (bill: Bill) => void
}

function ApprovalBadge({ payment }: { payment: PaymentRecord }) {
  if (payment.approvalStatus === 'Approved') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-50 text-emerald-700 border border-emerald-200">
        <CheckCircle2 className="w-3 h-3" />
        Approved
      </span>
    )
  }
  if (payment.approvalStatus === 'Rejected') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-red-50 text-red-700 border border-red-200">
        <XCircle className="w-3 h-3" />
        Rejected
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-50 text-amber-700 border border-amber-200">
      <Clock className="w-3 h-3" />
      Awaiting Approval
    </span>
  )
}

export default function HotelPortalView({
  user,
  activeTab,
  hotelSummary,
  dailyRate,
  bills,
  payments,
  orders,
  serverClockOffsetMs = 0,
  loading,
  onRefresh,
  onSelectTab,
  onViewInvoice,
}: HotelPortalViewProps) {
  const [searchTerm, setSearchTerm] = useState('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')

  // Payment history filter
  const [approvalFilter, setApprovalFilter] = useState<'All' | PaymentApprovalStatus>('All')

  // Hotel Payment Submission Modal State
  const [submitModalOpen, setSubmitModalOpen] = useState(false)
  const [payAmount, setPayAmount] = useState('')
  const [payMode, setPayMode] = useState<PaymentMode>('UPI')
  const [payDate, setPayDate] = useState(() => getISTDate(0))
  const [payNotes, setPayNotes] = useState('')
  const [receiptFile, setReceiptFile] = useState<File | null>(null)
  const [submittingPayment, setSubmittingPayment] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [submitSuccess, setSubmitSuccess] = useState('')

  // Receipt Preview
  const [previewPayment, setPreviewPayment] = useState<PaymentRecord | null>(null)

  // Live Paper Rate Change Pop-Up Notification (auto-dismisses after 7s, never duplicates)
  const watchedRate = dailyRate || hotelSummary?.dailyRate || null
  const [ratePopup, setRatePopup] = useState<{ ratePerKg: number; updatedAt: string } | null>(null)
  const initialRateCapturedRef = useRef(false)
  const lastNotifiedKeyRef = useRef('')
  const lastRateValueRef = useRef<number | null>(null)

  useEffect(() => {
    if (!watchedRate || !watchedRate.ratePerKg || watchedRate.ratePerKg <= 0) return
    const key = `${watchedRate.ratePerKg}|${watchedRate.updatedAt || ''}`
    if (!initialRateCapturedRef.current) {
      initialRateCapturedRef.current = true
      lastNotifiedKeyRef.current = key
      lastRateValueRef.current = watchedRate.ratePerKg
      return
    }
    if (key === lastNotifiedKeyRef.current) return
    if (watchedRate.ratePerKg === lastRateValueRef.current) {
      lastNotifiedKeyRef.current = key
      return
    }
    lastNotifiedKeyRef.current = key
    lastRateValueRef.current = watchedRate.ratePerKg
    setRatePopup({ ratePerKg: watchedRate.ratePerKg, updatedAt: watchedRate.updatedAt })
  }, [watchedRate?.ratePerKg, watchedRate?.updatedAt])

  useEffect(() => {
    if (!ratePopup) return
    const timer = setTimeout(() => setRatePopup(null), 7000)
    return () => clearTimeout(timer)
  }, [ratePopup])

  const openSubmitModal = () => {
    setPayAmount(
      hotelSummary && hotelSummary.totalPendingBalance > 0
        ? String(hotelSummary.totalPendingBalance)
        : ''
    )
    setPayMode('UPI')
    setPayDate(getISTDate(0))
    setPayNotes('')
    setReceiptFile(null)
    setSubmitError('')
    setSubmitModalOpen(true)
  }

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitError('')
    const amt = parseFloat(payAmount)
    if (!Number.isFinite(amt) || amt <= 0) {
      setSubmitError('Please enter a valid payment amount greater than 0.')
      return
    }

    setSubmittingPayment(true)
    try {
      const form = new FormData()
      form.append('amount', String(amt))
      form.append('paymentMode', payMode)
      form.append('paymentDate', payDate || getISTDate(0))
      if (payNotes.trim()) form.append('notes', payNotes.trim())
      if (receiptFile) form.append('receipt', receiptFile)

      const res = await fetch('/api/payments', {
        method: 'POST',
        body: form,
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Could not submit payment')
      }

      setSubmitModalOpen(false)
      setSubmitSuccess(
        `Payment of ${formatINR(amt)} (${payMode}) submitted to Shop Owner for verification (Awaiting Approval).`
      )
      onRefresh()
    } catch (err: any) {
      setSubmitError(err.message || 'Failed to submit payment')
    } finally {
      setSubmittingPayment(false)
    }
  }

  if (loading && !hotelSummary) {
    return (
      <div className="p-6 max-w-7xl mx-auto space-y-4">
        <div className="h-28 bg-white rounded-3xl border border-slate-200 animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-white rounded-2xl border border-slate-200 animate-pulse" />
          ))}
        </div>
      </div>
    )
  }

  if (!hotelSummary) {
    return (
      <div className="p-8 text-center text-slate-500 text-sm">
        Could not load hotel billing information. Please try refreshing.
      </div>
    )
  }

  const { hotel } = hotelSummary
  const liveRate = dailyRate || hotelSummary.dailyRate
  const commonRatePerKg = liveRate?.ratePerKg ?? 0

  const filteredBills = bills.filter((b) => {
    const q = searchTerm.trim().toLowerCase()
    const matchSearch =
      !q ||
      b.billNo.toLowerCase().includes(q) ||
      b.items.some((it) => it.itemName.toLowerCase().includes(q))
    const matchFrom = !fromDate || b.date >= fromDate
    const matchTo = !toDate || b.date <= toDate
    return matchSearch && matchFrom && matchTo
  })

  const pendingPaymentsList = payments.filter((p) => p.approvalStatus === 'Pending')
  const approvedPaymentsList = payments.filter((p) => p.approvalStatus === 'Approved')
  const rejectedPaymentsList = payments.filter((p) => p.approvalStatus === 'Rejected')
  const filteredPayments =
    approvalFilter === 'All'
      ? payments
      : payments.filter((p) => p.approvalStatus === approvalFilter)

  /** Shared two-card Hotel Portal balance summary: Available Balance & Payable Balance only. */
  const renderBalanceCards = () => (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <div
        className={`p-5 rounded-2xl border shadow-xs flex items-center justify-between ${
          hotelSummary.availableAdvanceCredit > 0
            ? 'bg-emerald-50/70 border-emerald-300'
            : 'bg-white border-slate-200'
        }`}
      >
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
            Available Balance
          </span>
          <div className="text-2xl font-black text-emerald-700 mt-1.5">
            {formatINR(hotelSummary.availableAdvanceCredit)}
          </div>
          <div className="text-xs text-emerald-800/80 mt-0.5">
            Credit available toward future bills
          </div>
        </div>
        <div className="w-11 h-11 rounded-2xl bg-emerald-100/80 text-emerald-700 flex items-center justify-center shrink-0">
          <Sparkles className="w-5 h-5" />
        </div>
      </div>

      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Payable Balance
          </span>
          <div
            className={`text-2xl font-black mt-1.5 ${
              hotelSummary.totalPendingBalance > 0 ? 'text-red-600' : 'text-emerald-700'
            }`}
          >
            {formatINR(hotelSummary.totalPendingBalance)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 space-y-0.5">
            {hotelSummary.openingBalance > 0 && (
              <div className="text-amber-800 font-semibold">
                Opening: {formatINR(hotelSummary.openingBalance)} + Bills: {formatINR(hotelSummary.totalBilledAmount)} - Paid: {formatINR(hotelSummary.totalPaidAmount)}
              </div>
            )}
            {hotelSummary.pendingApprovalCount > 0 ? (
              <span className="text-amber-700 font-semibold">
                {formatINR(hotelSummary.pendingApprovalAmount)} awaiting approval
              </span>
            ) : (
              <span>Current remaining payable amount</span>
            )}
          </div>
        </div>
        <div className="w-11 h-11 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center shrink-0">
          <WalletCards className="w-5 h-5" />
        </div>
      </div>
    </div>
  )

  const supplierName = user.shopName || DEFAULT_SHOP_NAME
  const supplierAddress = user.shopAddress || DEFAULT_SHOP_ADDRESS
  const supplierContact = user.shopContact || DEFAULT_SHOP_CONTACT

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Live Paper Rate Update Pop-Up Notification */}
      {ratePopup && (
        <div
          id="hotel-rate-update-popup"
          role="alert"
          aria-live="assertive"
          className="fixed top-4 right-4 left-4 sm:left-auto sm:max-w-md z-50 bg-[#0b192c] text-white rounded-2xl border border-red-500/40 shadow-2xl p-4 flex items-start gap-3 animate-in fade-in slide-in-from-top-3 duration-200"
        >
          <div className="w-10 h-10 rounded-xl bg-red-600/20 border border-red-500/30 text-red-400 flex items-center justify-center shrink-0">
            <BellRing className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-black uppercase tracking-wider text-red-400">
                Today&apos;s Paper Rate Updated
              </span>
              {ratePopup.updatedAt && (
                <span className="text-[10px] text-slate-400 font-medium">
                  {formatTimeIST(ratePopup.updatedAt)}
                </span>
              )}
            </div>
            <p className="text-sm font-bold text-white leading-snug">
              Paper rate updated: ₹
              {Number.isInteger(ratePopup.ratePerKg)
                ? ratePopup.ratePerKg
                : ratePopup.ratePerKg.toFixed(2)}{' '}
              per kg, effective today.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setRatePopup(null)}
            className="p-1 text-slate-400 hover:text-white rounded-lg hover:bg-white/10 shrink-0"
            aria-label="Close rate notification"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {/* Supplying Chicken Shop Brand Strip (Same Identity on Every Hotel Dashboard) */}
      <div className="bg-white rounded-2xl border border-slate-200 px-5 py-3.5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-3.5 min-w-0">
          <CluckLedgerLogo size={46} className="shrink-0 shadow-xs" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-black text-[#0b192c] text-sm tracking-tight">{APP_NAME}</span>
              <span className="px-2 py-0.5 rounded-md bg-red-50 text-red-700 border border-red-200 text-[10px] font-extrabold uppercase tracking-wider">
                {APP_TAGLINE}
              </span>
            </div>
            <div className="font-black text-[#0b192c] text-sm sm:text-base mt-0.5 truncate">
              Supplier: {supplierName}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {APP_CHECKOUT_TAGLINE}
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-5 text-xs text-slate-600">
          <div className="inline-flex items-start sm:items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5 sm:mt-0" />
            <span>{supplierAddress}</span>
          </div>
          <div className="inline-flex items-center gap-1.5 font-mono font-bold text-[#0b192c] shrink-0">
            <Phone className="w-3.5 h-3.5 text-red-600 shrink-0" />
            <span>{supplierContact}</span>
          </div>
        </div>
      </div>

      {/* Hotel Header Banner */}
      <div className="bg-gradient-to-r from-[#0b192c] via-[#102847] to-[#0b192c] text-white p-6 rounded-3xl shadow-lg border border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-red-600 text-white text-[11px] font-extrabold uppercase tracking-wider">
              <Building2 className="w-3 h-3" />
              Hotel Customer Portal
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 text-[11px] font-bold">
              <Tag className="w-3 h-3" />
              Your Contract Discount: ₹{hotel.defaultDiscountPerKg}/KG
            </span>
          </div>

          <h2 className="text-xl sm:text-2xl font-black tracking-tight">{hotel.name}</h2>
          <div className="text-xs text-slate-300 flex flex-wrap gap-x-4 gap-y-1">
            <span>Owner / Contact: <strong className="text-white">{hotel.ownerName || 'N/A'}</strong></span>
            <span className="inline-flex items-center gap-1">
              <Phone className="w-3 h-3 text-red-400" />
              {hotel.mobile}
            </span>
            {hotel.address && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3 h-3 text-slate-400" />
                {hotel.address}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start lg:self-auto shrink-0">
          <PushNotificationToggle />

          <button
            type="button"
            id="btn-hotel-submit-payment"
            onClick={openSubmitModal}
            className="px-4 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shadow-md shadow-red-600/25 transition"
          >
            <Plus className="w-4 h-4" />
            <span>Submit Payment</span>
          </button>

          <button
            type="button"
            onClick={onRefresh}
            className="px-4 py-2.5 bg-white/10 hover:bg-white/20 border border-white/15 text-white rounded-xl text-xs font-bold inline-flex items-center gap-2 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Sync Live Updates</span>
          </button>
        </div>
      </div>

      {/* Simple Today's Paper Rate Box (Identical Top Position on All Hotels, Read-Only & Live SSE Synced) */}
      <div
        id="hotel-daily-paper-rate-card"
        className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div className="space-y-1">
          <h3 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-500 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse shrink-0" />
            <span>Today&apos;s Paper Rate</span>
          </h3>
          <div className="text-3xl sm:text-4xl font-black text-[#0b192c] tracking-tight">
            {commonRatePerKg > 0 ? (
              <>
                {formatINR(commonRatePerKg)}{' '}
                <span className="text-base sm:text-lg font-bold text-slate-500">/ KG</span>
              </>
            ) : (
              <span className="text-lg sm:text-xl font-bold text-slate-400">Not Set Yet</span>
            )}
          </div>
        </div>

        <div className="text-xs sm:text-sm text-slate-500 font-medium sm:text-right">
          Last Updated:{' '}
          <strong className="text-[#0b192c] font-bold">
            {liveRate?.updatedAt ? formatTimeIST(liveRate.updatedAt) : '—'}
          </strong>
        </div>
      </div>

      {submitSuccess && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{submitSuccess}</span>
          </div>
          <button
            type="button"
            onClick={() => setSubmitSuccess('')}
            className="p-1 text-amber-700 hover:text-amber-950 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* OVERVIEW TAB */}
      {activeTab === 'hotel-dashboard' && (
        <>
          {renderBalanceCards()}

          <HotelOrderRequestsSection
            orders={orders}
            serverClockOffsetMs={serverClockOffsetMs}
            onRefresh={onRefresh}
          />

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Recent Bills */}
            <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div>
                  <h3 className="font-bold text-[#0b192c] text-base">Recent Supply Bills &amp; Discounts</h3>
                  <p className="text-xs text-slate-500">Original invoices remain immutable after creation</p>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectTab('hotel-bills')}
                  className="text-xs font-bold text-red-600 hover:text-red-700"
                >
                  View All Bills →
                </button>
              </div>

              {/* Mobile Cards for Recent Bills */}
              <div className="md:hidden space-y-2.5">
                {hotelSummary.recentBills.map((b) => (
                  <div key={`mob-rb-${b.id}`} className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-mono font-bold text-[#0b192c]">{b.billNo}</div>
                        <div className="text-[11px] text-slate-500">{formatDateIN(b.date)} • {b.totalQuantityKg.toFixed(2)} KG</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onViewInvoice(b)}
                        className="px-3 py-1.5 rounded-xl bg-[#0b192c] text-white font-bold inline-flex items-center gap-1"
                      >
                        <Download className="w-3 h-3" />
                        <span>PDF</span>
                      </button>
                    </div>
                    <div className="flex items-center justify-between pt-1.5 border-t border-slate-200/70">
                      <span className="text-emerald-700 font-semibold">Saved: -{formatINR(b.totalDiscountAmount)}</span>
                      <span className="font-black text-[#0b192c]">Payable: {formatINR(b.finalPayableAmount)}</span>
                    </div>
                  </div>
                ))}
                {hotelSummary.recentBills.length === 0 && (
                  <div className="py-6 text-center text-xs text-slate-400">No supply bills recorded yet.</div>
                )}
              </div>

            <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 text-slate-400 uppercase font-bold">
                      <th className="pb-2.5">Bill No</th>
                      <th className="pb-2.5">Date</th>
                      <th className="pb-2.5 text-right">KG</th>
                      <th className="pb-2.5 text-right">Discount</th>
                      <th className="pb-2.5 text-right">Payable</th>
                      <th className="pb-2.5 text-right">Invoice</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {hotelSummary.recentBills.map((b) => (
                      <tr key={b.id} className="hover:bg-slate-50">
                        <td className="py-2.5 font-mono font-bold text-[#0b192c] whitespace-nowrap">{b.billNo}</td>
                        <td className="py-2.5 text-slate-600 whitespace-nowrap">{formatDateIN(b.date)}</td>
                        <td className="py-2.5 text-right font-semibold">{b.totalQuantityKg.toFixed(2)}</td>
                        <td className="py-2.5 text-right text-emerald-700 font-bold whitespace-nowrap">
                          -{formatINR(b.totalDiscountAmount)}
                        </td>
                        <td className="py-2.5 text-right font-black text-[#0b192c] whitespace-nowrap">
                          {formatINR(b.finalPayableAmount)}
                        </td>
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => onViewInvoice(b)}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-[#0b192c] hover:text-white text-[#0b192c] font-bold inline-flex items-center gap-1 transition"
                          >
                            <Download className="w-3 h-3" />
                            <span>PDF</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                    {hotelSummary.recentBills.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-slate-400">
                          No supply bills recorded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Recent Submitted & Approved Payments */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div>
                  <h3 className="font-bold text-[#0b192c] text-base">Recent Payments</h3>
                  <p className="text-xs text-slate-500">Real-time approval status</p>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectTab('hotel-payments')}
                  className="text-xs font-bold text-red-600 hover:text-red-700"
                >
                  All History →
                </button>
              </div>

              <div className="space-y-2.5">
                {hotelSummary.recentPayments.map((p) => (
                  <div
                    key={p.id}
                    className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                      p.approvalStatus === 'Pending'
                        ? 'bg-amber-50/50 border-amber-200'
                        : p.approvalStatus === 'Rejected'
                        ? 'bg-red-50/50 border-red-200'
                        : 'bg-slate-50 border-slate-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-bold text-[#0b192c]">
                        {p.billNo || 'Advance / Account'} • {p.paymentMode}
                      </div>
                      <div
                        className={`font-black ${
                          p.approvalStatus === 'Approved'
                            ? 'text-emerald-700'
                            : p.approvalStatus === 'Rejected'
                            ? 'text-red-600 line-through'
                            : 'text-amber-700'
                        }`}
                      >
                        {formatINR(p.amount)}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-[11px] text-slate-500">
                        {formatDateIN(p.paymentDate)}
                      </span>
                      <ApprovalBadge payment={p} />
                    </div>

                    {p.approvedAt && (
                      <div className="text-[10px] text-slate-500">
                        {p.approvalStatus === 'Approved' ? 'Confirmed' : 'Reviewed'}:{' '}
                        <strong className="text-slate-700">{formatDateTimeIST(p.approvedAt)}</strong>
                      </div>
                    )}
                    {p.rejectionReason && (
                      <div className="text-[10px] text-red-600 font-medium">
                        Reason: {p.rejectionReason}
                      </div>
                    )}
                  </div>
                ))}
                {hotelSummary.recentPayments.length === 0 && (
                  <p className="text-xs text-slate-400 py-6 text-center">No payments recorded yet.</p>
                )}
              </div>

              <button
                type="button"
                onClick={openSubmitModal}
                className="w-full py-2.5 rounded-xl bg-[#0b192c] hover:bg-[#132f57] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition"
              >
                <Plus className="w-4 h-4 text-red-400" />
                <span>Submit New Payment</span>
              </button>
            </div>
          </div>
        </>
      )}

      {/* MY BILLS & INVOICES TAB */}
      {activeTab === 'hotel-bills' && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold text-[#0b192c] text-base">My Bills &amp; Invoices</h3>
              <span className="text-xs text-slate-500 font-semibold">{filteredBills.length} bills</span>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-12 gap-3 items-center">
              <div className="col-span-2 md:col-span-6 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5 sm:top-3" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search bill number or chicken item..."
                  className="w-full pl-10 pr-3 py-2.5 sm:py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0b192c]"
                />
              </div>
              <div className="col-span-1 md:col-span-2">
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="w-full px-3 py-2.5 sm:py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
                />
              </div>
              <div className="col-span-1 md:col-span-2">
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="w-full px-3 py-2.5 sm:py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
                />
              </div>
              <div className="col-span-2 md:col-span-2 flex items-center justify-end">
                {(searchTerm || fromDate || toDate) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchTerm('')
                      setFromDate('')
                      setToDate('')
                    }}
                    className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-red-50 text-slate-600 hover:text-red-600 text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Mobile Cards for Hotel Bills */}
          <div className="md:hidden space-y-3">
            {filteredBills.map((b) => (
              <div key={`mob-hb-${b.id}`} className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-mono text-xs font-black text-[#0b192c]">{b.billNo}</div>
                    <div className="text-[11px] text-slate-500">{formatDateIN(b.date)} • {b.totalQuantityKg.toFixed(2)} KG</div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-black text-[#0b192c]">{formatINR(b.finalPayableAmount)}</div>
                    <div className="text-[11px] font-semibold text-emerald-700">Saved: -{formatINR(b.totalDiscountAmount)}</div>
                  </div>
                </div>
                <div className="text-xs text-slate-600 line-clamp-2">
                  {b.items.map((it) => `${it.itemName} (${it.quantityKg}kg @ ₹${it.finalRatePerKg})`).join(', ')}
                </div>
                <div className="pt-2 border-t border-slate-100 flex justify-end">
                  <button
                    type="button"
                    onClick={() => onViewInvoice(b)}
                    className="w-full py-2 rounded-xl bg-[#0b192c] hover:bg-red-600 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>View / Print PDF Invoice</span>
                  </button>
                </div>
              </div>
            ))}
            {filteredBills.length === 0 && (
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-400">
                No invoices match your filter.
              </div>
            )}
          </div>

          <div className="hidden md:block bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-[#0b192c] text-white font-bold uppercase tracking-wider">
                    <th className="py-3 px-3.5">Bill No</th>
                    <th className="py-3 px-3.5">Date</th>
                    <th className="py-3 px-3.5">Items Supplied</th>
                    <th className="py-3 px-3.5 text-right">Qty (KG)</th>
                    <th className="py-3 px-3.5 text-right">Orig Amt</th>
                    <th className="py-3 px-3.5 text-right">Discount Saved</th>
                    <th className="py-3 px-3.5 text-right">Payable</th>
                    <th className="py-3 px-3.5 text-right">Invoice</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredBills.map((b) => (
                    <tr key={b.id} className="hover:bg-slate-50">
                      <td className="py-3 px-3.5 font-mono font-bold text-[#0b192c] whitespace-nowrap">{b.billNo}</td>
                      <td className="py-3 px-3.5 text-slate-600 whitespace-nowrap">{formatDateIN(b.date)}</td>
                      <td className="py-3 px-3.5 text-slate-700 font-medium">
                        {b.items.map((it) => `${it.itemName} (${it.quantityKg}kg @ ₹${it.finalRatePerKg})`).join(', ')}
                      </td>
                      <td className="py-3 px-3.5 text-right font-semibold">{b.totalQuantityKg.toFixed(2)}</td>
                      <td className="py-3 px-3.5 text-right text-slate-500">{formatINR(b.totalOriginalAmount)}</td>
                      <td className="py-3 px-3.5 text-right text-emerald-700 font-bold">-{formatINR(b.totalDiscountAmount)}</td>
                      <td className="py-3 px-3.5 text-right font-black text-[#0b192c]">{formatINR(b.finalPayableAmount)}</td>
                      <td className="py-3 px-3.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onViewInvoice(b)}
                          className="px-3 py-1.5 rounded-lg bg-[#0b192c] hover:bg-red-600 text-white font-bold inline-flex items-center gap-1 transition"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>View / PDF</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                  {filteredBills.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-slate-400">
                        No invoices match your filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* PAYMENT SUBMISSION & HISTORY TAB */}
      {activeTab === 'hotel-payments' && (
        <div className="space-y-6">
          {renderBalanceCards()}

          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-[#0b192c] text-base">
                  Payment Submissions &amp; Receipts History
                </h3>
                <p className="text-xs text-slate-500">
                  Track submitted, approved, and rejected payments along with confirmation dates
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    { key: 'All', label: `All (${payments.length})` },
                    { key: 'Pending', label: `Awaiting Approval (${pendingPaymentsList.length})` },
                    { key: 'Approved', label: `Approved (${approvedPaymentsList.length})` },
                    { key: 'Rejected', label: `Rejected (${rejectedPaymentsList.length})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setApprovalFilter(tab.key)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                      approvalFilter === tab.key
                        ? 'bg-[#0b192c] text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}

                <button
                  type="button"
                  onClick={openSubmitModal}
                  className="px-3.5 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Submit Payment</span>
                </button>
              </div>
            </div>

            {/* Mobile Cards for Hotel Payments */}
            <div className="md:hidden space-y-2.5">
              {filteredPayments.map((p) => (
                <div key={`mob-hp-${p.id}`} className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#0b192c]">{formatDateIN(p.paymentDate)} • {p.paymentMode}</span>
                    <span
                      className={`font-black text-sm ${
                        p.approvalStatus === 'Approved'
                          ? 'text-emerald-700'
                          : p.approvalStatus === 'Rejected'
                          ? 'text-red-500 line-through'
                          : 'text-amber-700'
                      }`}
                    >
                      {p.approvalStatus === 'Approved' ? '+' : ''} {formatINR(p.amount)}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 truncate">
                    {p.billNo ? `Bill ${p.billNo}` : p.notes || 'Account Payment'}
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <ApprovalBadge payment={p} />
                    {p.receiptUrl && (
                      <button
                        type="button"
                        onClick={() => setPreviewPayment(p)}
                        className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[#0b192c] font-bold inline-flex items-center gap-1"
                      >
                        <FileImage className="w-3.5 h-3.5" />
                        <span>Receipt</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {filteredPayments.length === 0 && (
                <div className="py-6 text-center text-xs text-slate-400">No payment records found for this filter.</div>
              )}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-400 uppercase font-bold">
                    <th className="pb-3 px-2">Payment Date</th>
                    <th className="pb-3 px-2">Mode</th>
                    <th className="pb-3 px-2">Payment Details / Notes</th>
                    <th className="pb-3 px-2">Receipt</th>
                    <th className="pb-3 px-2">Status &amp; Confirmation</th>
                    <th className="pb-3 px-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPayments.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="py-3 px-2 text-slate-700 font-medium whitespace-nowrap">
                        {formatDateIN(p.paymentDate)}
                      </td>
                      <td className="py-3 px-2 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-bold text-[11px]">
                          {p.paymentMode}
                        </span>
                      </td>
                      <td className="py-3 px-2 text-slate-600">
                        <div className="font-bold text-[#0b192c]">
                          {p.billNo ? `Bill ${p.billNo}` : 'Account Payment'}
                        </div>
                        {p.notes && <div className="text-[11px] text-slate-500">{p.notes}</div>}
                        {p.rejectionReason && (
                          <div className="text-[11px] text-red-600 font-semibold">
                            Rejection reason: {p.rejectionReason}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-2 whitespace-nowrap">
                        {p.receiptUrl ? (
                          <button
                            type="button"
                            onClick={() => setPreviewPayment(p)}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-[#0b192c] hover:text-white text-[#0b192c] font-bold inline-flex items-center gap-1 transition"
                          >
                            <FileImage className="w-3.5 h-3.5" />
                            <span>Receipt</span>
                          </button>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>
                      <td className="py-3 px-2">
                        <ApprovalBadge payment={p} />
                        {p.approvedAt && (
                          <div className="text-[10px] text-slate-500 mt-1">
                            {formatDateTimeIST(p.approvedAt)}
                          </div>
                        )}
                      </td>
                      <td
                        className={`py-3 px-2 text-right font-black text-sm whitespace-nowrap ${
                          p.approvalStatus === 'Approved'
                            ? 'text-emerald-700'
                            : p.approvalStatus === 'Rejected'
                            ? 'text-red-500 line-through'
                            : 'text-amber-700'
                        }`}
                      >
                        {p.approvalStatus === 'Approved' ? '+' : ''} {formatINR(p.amount)}
                      </td>
                    </tr>
                  ))}
                  {filteredPayments.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        No payment records found for this filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Hotel Payment Submission Modal */}
      {submitModalOpen && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-lg w-full p-6 space-y-4 my-auto max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-black text-[#0b192c] text-lg flex items-center gap-2">
                  <WalletCards className="w-5 h-5 text-red-600" />
                  Submit Payment to Shop Owner
                </h3>
                <p className="text-xs text-slate-500">
                  Available Balance: <strong className="text-emerald-700">{formatINR(hotelSummary.availableAdvanceCredit)}</strong> •
                  Payable Balance: <strong className="text-red-600">{formatINR(hotelSummary.totalPendingBalance)}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSubmitModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {submitError && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl flex items-center gap-2 font-semibold">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{submitError}</span>
              </div>
            )}

            <form onSubmit={handleSubmitPayment} className="space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Payment Amount (₹) *
                  </label>
                  <input
                    id="hotel-payment-amount"
                    type="number"
                    required
                    min="0.01"
                    step="0.01"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    placeholder="e.g. 50000"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-black text-base text-[#0b192c] focus:outline-none focus:ring-2 focus:ring-[#0b192c]"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Payment Date *
                  </label>
                  <input
                    id="hotel-payment-date"
                    type="date"
                    required
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-bold text-[#0b192c]"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Payment Method *
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['Cash', 'UPI', 'Bank Transfer'] as PaymentMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setPayMode(mode)}
                      className={`py-2.5 px-2 rounded-xl font-bold border text-center transition ${
                        payMode === mode
                          ? 'bg-[#0b192c] text-white border-[#0b192c]'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Upload Payment Screenshot or Receipt (PNG / JPG / PDF)
                </label>
                <label className="flex items-center justify-between gap-2 px-3.5 py-3 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 cursor-pointer transition">
                  <div className="flex items-center gap-2 min-w-0">
                    <Upload className="w-4 h-4 text-red-600 shrink-0" />
                    <span className="truncate font-semibold text-slate-700">
                      {receiptFile ? receiptFile.name : 'Choose screenshot or receipt file (max 5 MB)...'}
                    </span>
                  </div>
                  <input
                    id="hotel-payment-receipt"
                    type="file"
                    accept="image/png,image/jpeg,image/webp,.pdf"
                    onChange={(e) => setReceiptFile(e.target.files?.[0] || null)}
                    className="hidden"
                  />
                  {receiptFile && (
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.preventDefault()
                        setReceiptFile(null)
                      }}
                      className="text-red-600 font-bold text-[11px] shrink-0"
                    >
                      Clear
                    </button>
                  )}
                </label>
              </div>

              <div>
                <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Notes (Optional)
                </label>
                <input
                  id="hotel-payment-notes"
                  type="text"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  placeholder="e.g. Payment for chicken supply bills"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 font-medium text-slate-900"
                />
              </div>

              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-800">
                Note: Your balance will update immediately once the Shop Owner accepts this payment submission.
              </div>

              <div className="pt-2 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSubmitModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  id="btn-confirm-submit-payment"
                  disabled={submittingPayment}
                  className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold shadow-md disabled:opacity-50"
                >
                  {submittingPayment ? 'Submitting...' : 'Submit Payment for Approval'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {previewPayment && (
        <ReceiptPreviewModal
          payment={previewPayment}
          onClose={() => setPreviewPayment(null)}
        />
      )}
    </div>
  )
}
