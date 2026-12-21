'use client'

import React, { useEffect, useState } from 'react'
import {
  AlertCircle,
  Check,
  Copy,
  ExternalLink,
  MessageCircle,
  RefreshCw,
  X,
} from 'lucide-react'
import { HotelBalanceSummary, HotelWhatsappSummary } from '@/types'
import { formatDateIN, formatINR } from '@/lib/calculations'
import { DEFAULT_SHOP_NAME } from '@/lib/branding'

interface WhatsAppShareModalProps {
  shopName: string
  hotels: HotelBalanceSummary[]
  initialHotelId?: string | null
  onClose: () => void
}

export default function WhatsAppShareModal({
  shopName,
  hotels,
  initialHotelId,
  onClose,
}: WhatsAppShareModalProps) {
  const [selectedHotelId, setSelectedHotelId] = useState<string>(
    () => initialHotelId || hotels[0]?.hotelId || ''
  )
  const [data, setData] = useState<HotelWhatsappSummary | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)

  const fetchHotelSummary = async (hotelId: string) => {
    if (!hotelId) {
      setData(null)
      return
    }
    setLoading(true)
    setError('')
    try {
      const res = await fetch(`/api/hotels/${encodeURIComponent(hotelId)}/whatsapp-summary`, {
        cache: 'no-store',
      })
      const json = await res.json()
      if (!res.ok || !json.success || !json.summary) {
        throw new Error(json.error || 'Could not load hotel billing summary')
      }
      setData(json.summary)
    } catch (err: any) {
      setError(err.message || 'Failed to load hotel summary from database')
      setData(null)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (selectedHotelId) {
      fetchHotelSummary(selectedHotelId)
    }
  }, [selectedHotelId])

  const buildWhatsappMessage = (summary: HotelWhatsappSummary): string => {
    const balanceLine =
      summary.advanceCredit > 0 && summary.outstandingBalance === 0
        ? `Current Outstanding Balance: ₹0 (Advance Credit: ${formatINR(summary.advanceCredit)})`
        : `Current Outstanding Balance: ${formatINR(summary.outstandingBalance)}`

    return [
      `*${shopName || DEFAULT_SHOP_NAME} — Daily Bill Summary*`,
      '',
      `Hotel: ${summary.hotelName}`,
      `Date: ${formatDateIN(summary.date)}`,
      `Today's Total Bill Amount: ${formatINR(summary.todayBillTotal)}`,
      balanceLine,
    ].join('\n')
  }

  const preparedMessage = data ? buildWhatsappMessage(data) : ''
  const whatsappUrl = preparedMessage
    ? `https://wa.me/?text=${encodeURIComponent(preparedMessage)}`
    : ''

  const handleCopy = async () => {
    if (!preparedMessage) return
    try {
      await navigator.clipboard.writeText(preparedMessage)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Fallback ignored if clipboard permissions are denied
    }
  }

  return (
    <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto">
      <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-lg w-full p-5 sm:p-6 space-y-4 my-auto max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h3 className="font-black text-[#0b192c] text-lg flex items-center gap-2">
              <MessageCircle className="w-5 h-5 text-emerald-600" />
              Share on WhatsApp
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Select one hotel to prepare its daily bill &amp; outstanding balance message
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100"
            aria-label="Close WhatsApp share modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {hotels.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 bg-slate-50 rounded-2xl border border-slate-200">
            No hotels registered yet. Add a hotel first to share its daily summary.
          </div>
        ) : (
          <>
            <div className="space-y-1.5">
              <label
                htmlFor="whatsapp-hotel-select"
                className="block text-[11px] font-bold uppercase tracking-wider text-slate-600"
              >
                Select Hotel
              </label>
              <div className="flex items-center gap-2">
                <select
                  id="whatsapp-hotel-select"
                  value={selectedHotelId}
                  onChange={(e) => setSelectedHotelId(e.target.value)}
                  className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-bold text-[#0b192c] focus:outline-none focus:ring-2 focus:ring-emerald-600"
                >
                  {hotels.map((h) => (
                    <option key={h.hotelId} value={h.hotelId}>
                      {h.hotelName}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => fetchHotelSummary(selectedHotelId)}
                  disabled={loading}
                  title="Refresh from database"
                  className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 disabled:opacity-50"
                >
                  <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {loading && !data && (
              <div className="p-6 text-center text-xs text-slate-500 bg-slate-50 rounded-2xl border border-slate-200">
                Fetching latest hotel billing summary...
              </div>
            )}

            {data && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                    <span className="text-slate-500 font-bold block">
                      Today&apos;s Bills ({data.todayBillCount})
                    </span>
                    <strong className="text-base font-black text-[#0b192c]">
                      {formatINR(data.todayBillTotal)}
                    </strong>
                  </div>
                  <div className="p-3 rounded-2xl bg-red-50/70 border border-red-200">
                    <span className="text-red-700 font-bold block">
                      {data.advanceCredit > 0 && data.outstandingBalance === 0
                        ? 'Advance Credit'
                        : 'Outstanding Balance'}
                    </span>
                    <strong
                      className={`text-base font-black ${
                        data.advanceCredit > 0 && data.outstandingBalance === 0
                          ? 'text-emerald-700'
                          : data.outstandingBalance > 0
                          ? 'text-red-600'
                          : 'text-emerald-700'
                      }`}
                    >
                      {data.advanceCredit > 0 && data.outstandingBalance === 0
                        ? `+${formatINR(data.advanceCredit)}`
                        : formatINR(data.outstandingBalance)}
                    </strong>
                  </div>
                </div>

                <div className="text-[11px] text-slate-500 bg-slate-50 px-3 py-2 rounded-xl border border-slate-100">
                  Calculation: Opening {formatINR(data.openingBalance)} + All Bills{' '}
                  {formatINR(data.totalBills)} − Approved Payments{' '}
                  {formatINR(data.approvedPaymentsTotal)}
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    WhatsApp Message Preview (Only Selected Hotel)
                  </div>
                  <pre className="whitespace-pre-wrap font-sans text-xs bg-emerald-50/60 border border-emerald-200 text-[#0b192c] rounded-2xl p-3.5 leading-relaxed">
                    {preparedMessage}
                  </pre>
                </div>

                <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition"
                  >
                    {copied ? (
                      <>
                        <Check className="w-4 h-4 text-emerald-600" />
                        <span>Copied!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4" />
                        <span>Copy Message</span>
                      </>
                    )}
                  </button>

                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold shadow-md shadow-emerald-600/20 inline-flex items-center justify-center gap-2 transition"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>Open WhatsApp to Send</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>

                <p className="text-[11px] text-slate-400 text-center">
                  WhatsApp will open so you can choose {data.hotelName}&apos;s group and press Send manually.
                </p>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
