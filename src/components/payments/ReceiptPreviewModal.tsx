'use client'

import React from 'react'
import { Download, FileText, X, CheckCircle2, Clock, XCircle } from 'lucide-react'
import { PaymentRecord } from '@/types'
import { formatDateIN, formatDateTimeIST, formatINR } from '@/lib/calculations'

interface ReceiptPreviewModalProps {
  payment: PaymentRecord
  onClose: () => void
}

/**
 * Shared lightbox modal displaying a hotel-uploaded payment screenshot or PDF receipt
 * alongside its payment reference and Shop Owner verification metadata.
 */
export default function ReceiptPreviewModal({ payment, onClose }: ReceiptPreviewModalProps) {
  const url = payment.receiptUrl || ''
  const isPdf = url.toLowerCase().endsWith('.pdf')

  return (
    <div className="fixed inset-0 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto">
      <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-2xl w-full overflow-hidden my-auto max-h-[92vh] flex flex-col">
        <div className="bg-[#0b192c] text-white px-5 py-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-black text-sm sm:text-base flex items-center gap-2 truncate">
              <FileText className="w-4 h-4 text-red-400 shrink-0" />
              <span>Payment Receipt — {payment.hotelName}</span>
            </h3>
            <p className="text-[11px] text-slate-300 truncate">
              {formatINR(payment.amount)} • {payment.paymentMode} • {formatDateIN(payment.paymentDate)}
              {payment.transactionRef ? ` • Ref: ${payment.transactionRef}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {url && (
              <a
                href={url}
                download={payment.receiptName || `receipt_${payment.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download</span>
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-300 hover:text-white rounded-lg hover:bg-white/10"
              aria-label="Close receipt preview"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 bg-slate-50 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-white rounded-2xl border border-slate-200 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-500">Approval Status:</span>
              {payment.approvalStatus === 'Approved' ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-black">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Approved
                </span>
              ) : payment.approvalStatus === 'Rejected' ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200 font-black">
                  <XCircle className="w-3.5 h-3.5" />
                  Rejected
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 font-black">
                  <Clock className="w-3.5 h-3.5" />
                  Awaiting Approval
                </span>
              )}
            </div>
            {payment.approvedAt && (
              <span className="text-[11px] text-slate-500">
                Reviewed: <strong className="text-slate-800">{formatDateTimeIST(payment.approvedAt)}</strong>
              </span>
            )}
          </div>

          {url ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-3 flex items-center justify-center min-h-[260px]">
              {isPdf ? (
                <iframe src={url} className="w-full h-[60vh] rounded-xl border-0" title="Payment Receipt PDF" />
              ) : (
                <img
                  src={url}
                  alt={payment.receiptName || 'Payment receipt screenshot'}
                  className="max-h-[62vh] w-auto object-contain rounded-xl shadow-xs"
                />
              )}
            </div>
          ) : (
            <div className="p-10 text-center text-xs text-slate-400 bg-white rounded-2xl border border-slate-200">
              No receipt file attached to this payment submission.
            </div>
          )}

          {payment.rejectionReason && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
              <strong>Rejection Reason:</strong> {payment.rejectionReason}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
