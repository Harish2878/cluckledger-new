'use client'

import React, { useState } from 'react'
import {
  AlertCircle,
  BellRing,
  CheckCircle2,
  Clock,
  Lock,
  ShoppingBag,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { OrderRequest } from '@/types'
import { formatDateIN, formatTimeIST } from '@/lib/calculations'

interface OwnerOrderRequestsSectionProps {
  orders: OrderRequest[]
  onRefresh: () => void
}

export default function OwnerOrderRequestsSection({
  orders,
  onRefresh,
}: OwnerOrderRequestsSectionProps) {
  const [reviewingOrder, setReviewingOrder] = useState<OrderRequest | null>(null)
  const [qtyEdits, setQtyEdits] = useState<Record<string, string>>({})
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const openOrders = orders.filter((o) => o.status === 'Submitted')

  const openReviewModal = (order: OrderRequest) => {
    setReviewingOrder(order)
    const map: Record<string, string> = {}
    order.items.forEach((it) => {
      map[it.id] = String(it.finalQuantityKg)
    })
    setQtyEdits(map)
    setNotes(order.notes || '')
    setError('')
  }

  const handleSaveReview = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!reviewingOrder) return
    setError('')

    const itemsPayload = reviewingOrder.items.map((it) => {
      const val = parseFloat(qtyEdits[it.id] ?? String(it.finalQuantityKg))
      if (!Number.isFinite(val) || val <= 0) {
        throw new Error(`Final quantity for "${it.itemName}" must be greater than 0 KG.`)
      }
      return { id: it.id, finalQuantityKg: val }
    })

    setSaving(true)
    try {
      const res = await fetch(`/api/orders/${reviewingOrder.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: itemsPayload,
          status: 'Locked',
          notes: notes.trim() || undefined,
        }),
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to save order review')
      }
      setReviewingOrder(null)
      onRefresh()
    } catch (err: any) {
      setError(err.message || 'Could not update final quantities')
    } finally {
      setSaving(false)
    }
  }

  if (orders.length === 0) return null

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-amber-50 text-amber-700 border border-amber-200">
            <ShoppingBag className="w-4 h-4" />
          </div>
          <div>
            <h3 className="font-bold text-[#0b192c] text-base flex items-center gap-2">
              <span>Hotel Order Requests</span>
              {openOrders.length > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-black">
                  <BellRing className="w-3 h-3" />
                  {openOrders.length} New
                </span>
              )}
            </h3>
            <p className="text-xs text-slate-500">
              Review hotel orders, adjust final quantities, and lock against further hotel edits
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-2.5">
        {orders.slice(0, 8).map((order) => (
          <div
            key={order.id}
            className={`p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
              order.status === 'Submitted'
                ? 'bg-amber-50/60 border-amber-200'
                : 'bg-slate-50 border-slate-200/80'
            }`}
          >
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono font-bold text-[#0b192c]">{order.orderNo}</span>
                <span className="font-bold text-[#0b192c]">{order.hotelName}</span>
                <span className="text-slate-500">
                  {formatDateIN(order.orderDate)} • Submitted {formatTimeIST(order.submittedAt)} • Edit Deadline: {formatTimeIST(order.editDeadlineAt)}
                </span>
                {order.status === 'Submitted' && !order.isLocked ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-bold">
                    <Clock className="w-3 h-3" />
                    Time left: {Math.max(1, Math.ceil(order.remainingEditSeconds / 60))}m
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                    <Lock className="w-3 h-3" />
                    Locked
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {order.items.map((it) => (
                  <span
                    key={it.id}
                    className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-semibold text-slate-700"
                  >
                    {it.itemName}: <strong>{it.finalQuantityKg} KG</strong>
                    {it.finalQuantityKg !== it.requestedQuantityKg && (
                      <span className="text-slate-400 ml-1">
                        (req {it.requestedQuantityKg} KG)
                      </span>
                    )}
                  </span>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => openReviewModal(order)}
              className="px-3.5 py-2 rounded-xl bg-[#0b192c] hover:bg-[#132f57] text-white font-bold inline-flex items-center gap-1.5 shrink-0 self-start sm:self-center"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-red-400" />
              <span>Adjust Final Qty &amp; Lock</span>
            </button>
          </div>
        ))}
      </div>

      {reviewingOrder && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-lg w-full p-5 sm:p-6 space-y-4 my-auto max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-black text-[#0b192c] text-lg flex items-center gap-2">
                  <SlidersHorizontal className="w-5 h-5 text-red-600" />
                  <span>Review {reviewingOrder.orderNo}</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">{reviewingOrder.hotelName}</p>
              </div>
              <button
                type="button"
                onClick={() => setReviewingOrder(null)}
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

            <form onSubmit={handleSaveReview} className="space-y-3.5 text-xs">
              <div className="space-y-2.5">
                {reviewingOrder.items.map((it) => (
                  <div
                    key={it.id}
                    className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="font-bold text-[#0b192c]">{it.itemName}</div>
                      <div className="text-[11px] text-slate-500">
                        Hotel requested: {it.requestedQuantityKg} KG
                      </div>
                    </div>
                    <div className="w-28">
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                        Final KG
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        value={qtyEdits[it.id] ?? String(it.finalQuantityKg)}
                        onChange={(e) =>
                          setQtyEdits({ ...qtyEdits, [it.id]: e.target.value })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-black text-[#0b192c]"
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div>
                <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Owner Notes (Optional)
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 font-medium text-slate-900"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReviewingOrder(null)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl bg-[#0b192c] hover:bg-[#132f57] text-white font-bold shadow-md inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span>{saving ? 'Confirming...' : 'Accept & Confirm Final Qty (Lock)'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
