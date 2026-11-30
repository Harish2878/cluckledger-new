'use client'

import React, { useState } from 'react'
import { CheckCircle2, XCircle, Clock, FileImage, AlertCircle } from 'lucide-react'
import { PaymentRecord } from '@/types'
import { formatDateIN, formatDateTimeIST, formatINR } from '@/lib/calculations'

interface PendingApprovalsSectionProps {
  pendingPayments: PaymentRecord[]
  onReviewPayment: (paymentId: string, decision: 'Approved' | 'Rejected', rejectionReason?: string) => Promise<void>
  onViewReceipt: (payment: PaymentRecord) => void
  compact?: boolean
}

/**
 * Displays pending hotel-submitted payments awaiting Shop Owner verification
 * with Accept, Reject (with optional reason), and Receipt inspection controls.
 */
export default function PendingApprovalsSection({
  pendingPayments,
  onReviewPayment,
  onViewReceipt,
  compact = false,
}: PendingApprovalsSectionProps) {
  const [busyId, setBusyId] = useState<string | null>(null)
  const [rejectingId, setRejectingId] = useState<string | null>(null)
  const [reasonInput, setReasonInput] = useState('')
  const [actionError, setActionError] = useState('')

  const handleDecision = async (
    paymentId: string,
    decision: 'Approved' | 'Rejected',
    reason?: string
  ) => {
    setActionError('')
    setBusyId(paymentId)
    try {
      await onReviewPayment(paymentId, decision, reason)
      setRejectingId(null)
      setReasonInput('')
    } catch (err: any) {
      setActionError(err.message || 'Could not process payment decision')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="bg-white rounded-2xl border-2 border-amber-200/80 p-5 shadow-xs space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-amber-50 text-amber-600">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-bold text-[#0b192c] text-base flex items-center gap-2">
              <span>Hotel Payment Approvals</span>
              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-xs font-black">
                {pendingPayments.length}
              </span>
            </h3>
            <p className="text-xs text-slate-500">
              Hotel payments remain unconfirmed until you Accept. Accepting updates Paid, Balance &amp; Advance Credit in real time.
            </p>
          </div>
        </div>
      </div>

      {actionError && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {pendingPayments.length === 0 ? (
        <div className="py-5 text-center text-xs text-slate-400">
          No pending hotel payment submissions waiting for approval.
        </div>
      ) : (
        <div className={compact ? 'grid grid-cols-1 md:grid-cols-2 gap-3' : 'space-y-3'}>
          {pendingPayments.map((p) => {
            const isBusy = busyId === p.id
            const isRejecting = rejectingId === p.id
            return (
              <div
                key={p.id}
                className="p-4 rounded-2xl bg-amber-50/40 border border-amber-200/70 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-black text-[#0b192c] text-sm">{p.hotelName}</span>
                      <span className="px-2 py-0.5 rounded-lg bg-[#0b192c] text-white text-[10px] font-bold">
                        {p.paymentMode}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-black">
                        Awaiting Approval
                      </span>
                    </div>

                    <div className="text-xs text-slate-600 flex flex-wrap gap-x-3 gap-y-0.5">
                      <span>Payment Date: <strong className="text-slate-800">{formatDateIN(p.paymentDate)}</strong></span>
                      <span>
                        Ref No: <strong className="font-mono text-[#0b192c]">{p.transactionRef || 'N/A'}</strong>
                      </span>
                      <span className="text-slate-400">Submitted: {formatDateTimeIST(p.createdAt)}</span>
                    </div>

                    {p.notes && (
                      <div className="text-[11px] text-slate-500 italic">{p.notes}</div>
                    )}
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-lg sm:text-xl font-black text-[#0b192c]">
                      {formatINR(p.amount)}
                    </div>
                    {p.receiptUrl ? (
                      <button
                        type="button"
                        onClick={() => onViewReceipt(p)}
                        className="mt-1 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-[#0b192c] text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <FileImage className="w-3.5 h-3.5 text-red-600" />
                        <span>View Receipt</span>
                      </button>
                    ) : (
                      <span className="text-[10px] text-slate-400 block mt-1">No receipt file</span>
                    )}
                  </div>
                </div>

                {isRejecting ? (
                  <div className="p-3 rounded-xl bg-white border border-red-200 space-y-2">
                    <input
                      type="text"
                      value={reasonInput}
                      onChange={(e) => setReasonInput(e.target.value)}
                      placeholder="Optional rejection reason (e.g. UTR mismatch / receipt unclear)"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-600"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setRejectingId(null)
                          setReasonInput('')
                        }}
                        className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDecision(p.id, 'Rejected', reasonInput)}
                        className="px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold disabled:opacity-50"
                      >
                        {isBusy ? 'Rejecting...' : 'Confirm Reject'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-amber-200/60">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setRejectingId(p.id)
                        setReasonInput('')
                      }}
                      className="flex-1 sm:flex-none justify-center px-3.5 py-2.5 sm:py-1.5 rounded-xl border border-red-300 bg-white hover:bg-red-50 text-red-700 text-xs font-bold inline-flex items-center gap-1.5 transition disabled:opacity-50"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Reject</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleDecision(p.id, 'Approved')}
                      className="flex-1 sm:flex-none justify-center px-4 py-2.5 sm:py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{isBusy ? 'Approving...' : 'Accept'}</span>
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
