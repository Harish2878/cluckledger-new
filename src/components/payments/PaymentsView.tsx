'use client'

import React, { useState } from 'react'
import {
  WalletCards,
  Plus,
  CheckCircle2,
  Clock,
  X,
  AlertCircle,
  Eye,
  Receipt,
  XCircle,
  FileImage,
  Sparkles,
} from 'lucide-react'
import { Bill, Hotel, PaymentApprovalStatus, PaymentMode, PaymentRecord } from '@/types'
import { formatDateIN, formatDateTimeIST, formatINR, getISTDate } from '@/lib/calculations'
import PendingApprovalsSection from '@/components/payments/PendingApprovalsSection'
import ReceiptPreviewModal from '@/components/payments/ReceiptPreviewModal'

interface PaymentsViewProps {
  hotels: Hotel[]
  bills: Bill[]
  payments: PaymentRecord[]
  onRefresh: () => void
  onViewInvoice: (bill: Bill) => void
  onReviewPayment: (paymentId: string, decision: 'Approved' | 'Rejected', rejectionReason?: string) => Promise<void>
}

export default function PaymentsView({
  hotels,
  bills,
  payments,
  onRefresh,
  onViewInvoice,
  onReviewPayment,
}: PaymentsViewProps) {
  const [approvalFilter, setApprovalFilter] = useState<'All' | PaymentApprovalStatus>('All')
  const [modalOpen, setModalOpen] = useState(false)
  const [previewPayment, setPreviewPayment] = useState<PaymentRecord | null>(null)

  // Payment Form State (Owner direct recording)
  const [selectedHotelId, setSelectedHotelId] = useState('')
  const [selectedBillId, setSelectedBillId] = useState('')
  const [amount, setAmount] = useState('')
  const [paymentDate, setPaymentDate] = useState(() => getISTDate(0))
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('Cash')
  const [transactionRef, setTransactionRef] = useState('')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const openPayModal = (hotelId?: string, billId?: string) => {
    const hId = hotelId || (hotels[0]?.id || '')
    setSelectedHotelId(hId)
    setSelectedBillId(billId || '')
    setPaymentDate(getISTDate(0))
    setPaymentMode('Cash')
    setTransactionRef('')
    setNotes('')
    setError('')

    if (billId) {
      const target = bills.find((b) => b.id === billId)
      setAmount(target ? String(target.remainingBalance) : '')
    } else {
      setAmount('')
    }

    setModalOpen(true)
  }

  const openHotelBills = bills.filter(
    (b) => b.hotelId === selectedHotelId && b.remainingBalance > 0
  )
  const selectedHotel = hotels.find((h) => h.id === selectedHotelId)
  const selectedBill = bills.find((b) => b.id === selectedBillId)

  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    const amt = parseFloat(amount)
    if (!selectedHotelId) {
      setError('Please select a hotel customer.')
      return
    }
    if (!amt || amt <= 0) {
      setError('Please enter a valid received amount greater than 0.')
      return
    }

    setSaving(true)
    try {
      const res = await fetch('/api/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hotelId: selectedHotelId,
          billId: selectedBillId || null,
          amount: amt,
          paymentDate,
          paymentMode,
          transactionRef: transactionRef.trim() || undefined,
          notes: notes.trim() || undefined,
        }),
      })

      const data = await res.json()
      if (!res.ok || !data.success) throw new Error(data.error || 'Could not record payment')

      setModalOpen(false)
      onRefresh()
    } catch (err: any) {
      setError(err.message || 'Error recording payment')
    } finally {
      setSaving(false)
    }
  }

  const pendingPayments = payments.filter((p) => p.approvalStatus === 'Pending')
  const approvedPayments = payments.filter((p) => p.approvalStatus === 'Approved')
  const rejectedPayments = payments.filter((p) => p.approvalStatus === 'Rejected')

  const pendingApprovalSum = pendingPayments.reduce((s, p) => s + p.amount, 0)
  const totalReceivedAll = approvedPayments.reduce((s, p) => s + p.amount, 0)
  const rejectedSum = rejectedPayments.reduce((s, p) => s + p.amount, 0)
  const totalOutstandingAll = hotels.reduce((s, h) => s + h.outstandingBalance, 0)
  const totalAdvanceCreditsAll = hotels.reduce((s, h) => s + h.advanceCredit, 0)

  const filteredPayments =
    approvalFilter === 'All'
      ? payments
      : payments.filter((p) => p.approvalStatus === approvalFilter)

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-black text-[#0b192c] tracking-tight flex items-center gap-2">
            <WalletCards className="w-6 h-6 text-red-600" />
            Payment Management &amp; Hotel Approvals
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Verify hotel payment submissions, track confirmed payments, outstanding balances &amp; advance credits in real time
          </p>
        </div>

        <button
          type="button"
          onClick={() => openPayModal()}
          className="self-start sm:self-auto px-4 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl font-bold text-xs sm:text-sm shadow-sm shadow-red-600/20 flex items-center gap-2 transition"
        >
          <Plus className="w-4 h-4" />
          <span>Record Payment</span>
        </button>
      </div>

      {/* Top 4 KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white p-3.5 sm:p-5 rounded-2xl border border-amber-200 shadow-xs flex items-center justify-between gap-2">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700">
              Payment Approvals Queue
            </span>
            <div className="text-2xl font-black text-amber-700 mt-1">{formatINR(pendingApprovalSum)}</div>
            <p className="text-xs text-slate-500 mt-0.5">{pendingPayments.length} awaiting approval</p>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center">
            <Clock className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Total Payments Received
            </span>
            <div className="text-2xl font-black text-emerald-700 mt-1">{formatINR(totalReceivedAll)}</div>
            <p className="text-xs text-slate-500 mt-0.5">{approvedPayments.length} approved receipts</p>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Rejected Payments
            </span>
            <div className="text-2xl font-black text-red-600 mt-1">{formatINR(rejectedSum)}</div>
            <p className="text-xs text-slate-500 mt-0.5">{rejectedPayments.length} rejected submissions</p>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center">
            <XCircle className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Hotel Outstanding / Credit
            </span>
            <div className="text-xl font-black text-red-600 mt-1">{formatINR(totalOutstandingAll)}</div>
            <p className="text-xs text-emerald-700 font-bold mt-0.5">
              Adv Credit: {formatINR(totalAdvanceCreditsAll)}
            </p>
          </div>
          <div className="w-11 h-11 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center">
            <Sparkles className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Pending Payment Approvals Queue */}
      <PendingApprovalsSection
        pendingPayments={pendingPayments}
        onReviewPayment={onReviewPayment}
        onViewReceipt={setPreviewPayment}
      />

      {/* Hotel-Wise Outstanding Balances & Advance Credits */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
        <div>
          <h3 className="font-bold text-[#0b192c] text-base">
            Hotel-Wise Outstanding Balances &amp; Advance Credits
          </h3>
          <p className="text-xs text-slate-500">
            Formula: Outstanding Balance = MAX(0, Total Bills − Confirmed Payments) • Extra payments show as Advance Credit
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {hotels.map((h) => (
            <div
              key={h.id}
              className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 flex flex-col justify-between space-y-3"
            >
              <div className="space-y-1.5">
                <h4 className="font-bold text-[#0b192c] text-sm leading-snug line-clamp-1">{h.name}</h4>
                <span className="text-[11px] text-slate-500 font-mono block">{h.mobile}</span>

                <div className="pt-1 space-y-1 text-xs">
                  <div className="flex justify-between text-slate-600">
                    <span>Total Bills:</span>
                    <strong className="text-[#0b192c]">{formatINR(h.totalSales)}</strong>
                  </div>
                  <div className="flex justify-between text-emerald-700">
                    <span>Confirmed Paid:</span>
                    <strong>{formatINR(h.totalPaid)}</strong>
                  </div>
                  <div className="flex justify-between pt-1 border-t border-slate-200">
                    <span className="font-semibold text-slate-600">Outstanding:</span>
                    <strong className={h.outstandingBalance > 0 ? 'text-red-600' : 'text-slate-700'}>
                      {formatINR(h.outstandingBalance)}
                    </strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-semibold text-emerald-700">Advance Credit:</span>
                    <strong className="text-emerald-700">
                      {h.advanceCredit > 0 ? `+${formatINR(h.advanceCredit)}` : '₹0'}
                    </strong>
                  </div>
                  {h.pendingApprovalCount > 0 && (
                    <div className="text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-lg text-center">
                      {h.pendingApprovalCount} Awaiting Approval ({formatINR(h.pendingApprovalAmount)})
                    </div>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => openPayModal(h.id)}
                className="w-full py-2 rounded-xl bg-white hover:bg-[#0b192c] text-[#0b192c] hover:text-white border border-slate-200 text-xs font-bold transition shadow-xs"
              >
                + Record Payment
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Complete Payment History Log (Pending / Approved / Rejected) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-bold text-[#0b192c] text-base flex items-center gap-2">
            <Receipt className="w-4 h-4 text-red-600" />
            Payment History &amp; Approval Log
          </h3>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: 'All', label: `All (${payments.length})` },
                { key: 'Pending', label: `Awaiting Approval (${pendingPayments.length})` },
                { key: 'Approved', label: `Approved (${approvedPayments.length})` },
                { key: 'Rejected', label: `Rejected (${rejectedPayments.length})` },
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
          </div>
        </div>

          {/* Mobile Cards for Payment History */}
          <div className="md:hidden space-y-2.5">
            {filteredPayments.map((p) => (
              <div key={`mob-pay-${p.id}`} className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-[#0b192c] truncate">{p.hotelName}</div>
                    <div className="text-[11px] text-slate-500">
                      {formatDateIN(p.paymentDate)} • {p.paymentMode} • {p.submittedByRole === 'hotel' ? 'Hotel Submitted' : 'Owner Recorded'}
                    </div>
                  </div>
                  <div
                    className={`font-black text-sm shrink-0 ${
                      p.approvalStatus === 'Approved'
                        ? 'text-emerald-700'
                        : p.approvalStatus === 'Rejected'
                        ? 'text-red-500 line-through'
                        : 'text-amber-700'
                    }`}
                  >
                    {p.approvalStatus === 'Approved' ? '+' : ''} {formatINR(p.amount)}
                  </div>
                </div>
                <div className="text-[11px] font-mono text-slate-600 truncate">
                  {p.transactionRef || p.billNo || 'On-Account'}
                </div>
                {p.rejectionReason && (
                  <div className="text-[11px] text-red-600 font-semibold">
                    Rejected: {p.rejectionReason}
                  </div>
                )}
                <div className="flex items-center justify-between gap-2 pt-1">
                  {p.approvalStatus === 'Approved' ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-50 text-emerald-700 border border-emerald-200">
                      <CheckCircle2 className="w-3 h-3" />
                      Approved
                    </span>
                  ) : p.approvalStatus === 'Rejected' ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-red-50 text-red-700 border border-red-200">
                      <XCircle className="w-3 h-3" />
                      Rejected
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-50 text-amber-700 border border-amber-200">
                      <Clock className="w-3 h-3" />
                      Awaiting Approval
                    </span>
                  )}
                  {p.receiptUrl && (
                    <button
                      type="button"
                      onClick={() => setPreviewPayment(p)}
                      className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-[#0b192c] font-bold inline-flex items-center gap-1"
                    >
                      <FileImage className="w-3.5 h-3.5" />
                      <span>Receipt</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
            {filteredPayments.length === 0 && (
              <div className="py-6 text-center text-xs text-slate-400">
                No payments found for this filter.
              </div>
            )}
          </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-400 uppercase tracking-wider font-bold">
                <th className="pb-3 px-2">Payment Date</th>
                <th className="pb-3 px-2">Hotel</th>
                <th className="pb-3 px-2">Mode</th>
                <th className="pb-3 px-2">Reference / Notes</th>
                <th className="pb-3 px-2">Receipt</th>
                <th className="pb-3 px-2">Approval Status</th>
                <th className="pb-3 px-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredPayments.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50">
                  <td className="py-2.5 px-2 text-slate-600 whitespace-nowrap">
                    {formatDateIN(p.paymentDate)}
                    <span className="block text-[10px] text-slate-400">
                      {p.submittedByRole === 'hotel' ? 'Hotel Submitted' : 'Owner Recorded'}
                    </span>
                  </td>
                  <td className="py-2.5 px-2 font-bold text-[#0b192c]">{p.hotelName}</td>
                  <td className="py-2.5 px-2">
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 font-bold text-[11px]">
                      {p.paymentMode}
                    </span>
                  </td>
                  <td className="py-2.5 px-2 text-slate-500">
                    <div className="font-mono font-bold text-[#0b192c]">
                      {p.transactionRef || p.billNo || 'On-Account'}
                    </div>
                    {p.notes && <div className="text-[11px]">{p.notes}</div>}
                    {p.rejectionReason && (
                      <div className="text-[11px] text-red-600 font-semibold">
                        Rejected: {p.rejectionReason}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-2 whitespace-nowrap">
                    {p.receiptUrl ? (
                      <button
                        type="button"
                        onClick={() => setPreviewPayment(p)}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-[#0b192c] hover:text-white text-[#0b192c] font-bold inline-flex items-center gap-1 transition"
                      >
                        <FileImage className="w-3.5 h-3.5" />
                        <span>View</span>
                      </button>
                    ) : (
                      <span className="text-slate-400">-</span>
                    )}
                  </td>
                  <td className="py-2.5 px-2">
                    {p.approvalStatus === 'Approved' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-50 text-emerald-700 border border-emerald-200">
                        <CheckCircle2 className="w-3 h-3" />
                        Approved
                      </span>
                    ) : p.approvalStatus === 'Rejected' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-red-50 text-red-700 border border-red-200">
                        <XCircle className="w-3 h-3" />
                        Rejected
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-50 text-amber-700 border border-amber-200">
                        <Clock className="w-3 h-3" />
                        Awaiting Approval
                      </span>
                    )}
                    {p.approvedAt && (
                      <span className="block text-[10px] text-slate-400 mt-0.5">
                        {formatDateTimeIST(p.approvedAt)}
                      </span>
                    )}
                  </td>
                  <td
                    className={`py-2.5 px-2 text-right font-black text-sm whitespace-nowrap ${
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
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    No payments found for this filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bills Amount Reference */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-[#0b192c] text-base">Bills Summary Reference</h3>
            <p className="text-xs text-slate-500">Original invoices remain permanently unchanged</p>
          </div>
        </div>

        {/* Mobile Cards for Bills Summary Reference */}
        <div className="md:hidden space-y-2.5">
          {bills.map((b) => (
            <div key={`mob-bref-${b.id}`} className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-mono font-bold text-[#0b192c]">{b.billNo}</div>
                  <div className="font-bold text-slate-900 truncate">{b.hotelName}</div>
                  <div className="text-[11px] text-slate-500">{formatDateIN(b.date)}</div>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-black text-[#0b192c]">{formatINR(b.finalPayableAmount)}</div>
                  <div className="text-[11px] font-semibold text-emerald-700">Paid: {formatINR(b.amountPaid)}</div>
                </div>
              </div>
              <div className="flex items-center gap-2 pt-1.5 border-t border-slate-200/70">
                <button
                  type="button"
                  onClick={() => openPayModal(b.hotelId, b.id)}
                  className="flex-1 py-2 rounded-xl bg-red-600 text-white font-bold text-xs"
                >
                  + Pay
                </button>
                <button
                  type="button"
                  onClick={() => onViewInvoice(b)}
                  className="flex-1 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 font-bold text-xs inline-flex items-center justify-center gap-1"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Invoice</span>
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 uppercase tracking-wider font-bold">
                <th className="py-2.5 px-2">Bill No</th>
                <th className="py-2.5 px-2">Date</th>
                <th className="py-2.5 px-2">Hotel</th>
                <th className="py-2.5 px-2 text-right">Final Payable</th>
                <th className="py-2.5 px-2 text-right">Adv Paid</th>
                <th className="py-2.5 px-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {bills.map((b) => (
                <tr key={b.id} className="hover:bg-slate-50">
                  <td className="py-2.5 px-2 font-mono font-bold text-[#0b192c]">{b.billNo}</td>
                  <td className="py-2.5 px-2 text-slate-600">{formatDateIN(b.date)}</td>
                  <td className="py-2.5 px-2 font-semibold text-slate-900">{b.hotelName}</td>
                  <td className="py-2.5 px-2 text-right font-bold text-[#0b192c]">{formatINR(b.finalPayableAmount)}</td>
                  <td className="py-2.5 px-2 text-right font-semibold text-emerald-700">{formatINR(b.amountPaid)}</td>
                  <td className="py-2.5 px-2 text-right space-x-1.5 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => openPayModal(b.hotelId, b.id)}
                      className="px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold text-[11px]"
                    >
                      + Pay
                    </button>
                    <button
                      type="button"
                      onClick={() => onViewInvoice(b)}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px] inline-flex items-center gap-1"
                    >
                      <Eye className="w-3 h-3" />
                      Invoice
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Owner Direct Record Payment Modal */}
      {modalOpen && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4 my-auto max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-black text-[#0b192c] text-lg flex items-center gap-2">
                <WalletCards className="w-5 h-5 text-red-600" />
                Record Confirmed Payment
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {error && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl flex items-center gap-2 font-semibold">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSavePayment} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Select Hotel *
                </label>
                <select
                  value={selectedHotelId}
                  onChange={(e) => {
                    setSelectedHotelId(e.target.value)
                    setSelectedBillId('')
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-bold text-[#0b192c] bg-white"
                >
                  {hotels.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name} ({h.outstandingBalance > 0 ? `Due: ${formatINR(h.outstandingBalance)}` : `Credit: ${formatINR(h.advanceCredit)}`})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Reference Bill (Optional)
                </label>
                <select
                  value={selectedBillId}
                  onChange={(e) => {
                    const bId = e.target.value
                    setSelectedBillId(bId)
                    const bObj = bills.find((item) => item.id === bId)
                    if (bObj && bObj.remainingBalance > 0) setAmount(String(bObj.remainingBalance))
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-semibold text-slate-800 bg-slate-50"
                >
                  <option value="">General Account / Advance Payment</option>
                  {openHotelBills.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.billNo} ({formatDateIN(b.date)}) — {formatINR(b.finalPayableAmount)}
                    </option>
                  ))}
                </select>
              </div>

              {selectedHotel && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                  <span className="text-slate-600 font-semibold">
                    {selectedBill ? `Ref Bill ${selectedBill.billNo}:` : 'Current Hotel Balance:'}
                  </span>
                  <div className="text-right">
                    <strong className={`text-sm block ${selectedHotel.outstandingBalance > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                      {selectedHotel.outstandingBalance > 0
                        ? `Due: ${formatINR(selectedHotel.outstandingBalance)}`
                        : `Adv Credit: ${formatINR(selectedHotel.advanceCredit)}`}
                    </strong>
                    {parseFloat(amount) > 0 && (
                      <span className="text-[10px] text-slate-500">
                        After payment:{' '}
                        {(() => {
                          const newPaid = selectedHotel.totalPaid + (parseFloat(amount) || 0)
                          const net = selectedHotel.totalSales - newPaid
                          return net >= 0
                            ? `Due ${formatINR(net)}`
                            : `Adv Credit ${formatINR(Math.abs(net))}`
                        })()}
                      </span>
                    )}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Received Amount (₹) *
                  </label>
                  <input
                    type="number"
                    required
                    min="0.01"
                    step="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="e.g. 50000"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-black text-[#0b192c]"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Payment Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={paymentDate}
                    onChange={(e) => setPaymentDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-bold text-[#0b192c]"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Payment Method *
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['Cash', 'UPI', 'Bank Transfer'] as PaymentMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setPaymentMode(mode)}
                      className={`py-2 px-1 rounded-xl font-bold border text-center transition ${
                        paymentMode === mode
                          ? 'bg-[#0b192c] text-white border-[#0b192c]'
                          : 'bg-slate-50 text-slate-700 border-slate-200'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Transaction Reference ID
                </label>
                <input
                  type="text"
                  value={transactionRef}
                  onChange={(e) => setTransactionRef(e.target.value)}
                  placeholder="e.g. UPI-889911 or Cash Voucher"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 font-medium text-slate-900"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Notes
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional remark"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 font-medium text-slate-900"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold shadow-md disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Payment'}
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
