'use client'

import React, { useEffect, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Edit2,
  Lock,
  Plus,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react'
import { OrderRequest } from '@/types'
import { formatDateIN, formatTimeIST } from '@/lib/calculations'

interface HotelOrderRequestsSectionProps {
  orders: OrderRequest[]
  serverClockOffsetMs?: number
  onRefresh: () => void
}

interface DraftItem {
  itemName: string
  requestedQuantityKg: string
}

const DEFAULT_DRAFT_ITEMS: DraftItem[] = [
  { itemName: 'Skinless Chicken', requestedQuantityKg: '' },
]

function formatTimeLeftLabel(
  editDeadlineAt: string,
  status: string,
  serverNowMs: number
): {
  label: string
  locked: boolean
  expired: boolean
} {
  if (status === 'Cancelled') {
    return { label: 'Cancelled', locked: true, expired: false }
  }
  if (status !== 'Submitted') {
    return { label: 'Locked by Shop Owner', locked: true, expired: false }
  }
  const deadlineMs = new Date(editDeadlineAt).getTime()
  const diffMs = deadlineMs - serverNowMs
  if (!Number.isFinite(diffMs) || diffMs <= 0) {
    return { label: 'Locked', locked: true, expired: true }
  }
  const minsLeft = Math.ceil(diffMs / 60000)
  return {
    label: `Time left: ${minsLeft} minute${minsLeft === 1 ? '' : 's'}`,
    locked: false,
    expired: false,
  }
}

export default function HotelOrderRequestsSection({
  orders,
  serverClockOffsetMs = 0,
  onRefresh,
}: HotelOrderRequestsSectionProps) {
  const [serverNowMs, setServerNowMs] = useState(() => Date.now() + serverClockOffsetMs)
  const [modalOpen, setModalOpen] = useState(false)
  const [editingOrder, setEditingOrder] = useState<OrderRequest | null>(null)
  const [draftItems, setDraftItems] = useState<DraftItem[]>(DEFAULT_DRAFT_ITEMS)
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [cancellingId, setCancellingId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [successMsg, setSuccessMsg] = useState('')

  useEffect(() => {
    setServerNowMs(Date.now() + serverClockOffsetMs)
    const timer = setInterval(() => setServerNowMs(Date.now() + serverClockOffsetMs), 5000)
    return () => clearInterval(timer)
  }, [serverClockOffsetMs])

  const openCreate = () => {
    setEditingOrder(null)
    setDraftItems([{ itemName: 'Skinless Chicken', requestedQuantityKg: '' }])
    setNotes('')
    setError('')
    setModalOpen(true)
  }

  const openEdit = (order: OrderRequest) => {
    setEditingOrder(order)
    setDraftItems(
      order.items.map((it) => ({
        itemName: it.itemName,
        requestedQuantityKg: String(it.requestedQuantityKg),
      }))
    )
    setNotes(order.notes || '')
    setError('')
    setModalOpen(true)
  }

  const handleCancelOrder = async (order: OrderRequest) => {
    if (!confirm(`Cancel order ${order.orderNo}? This cannot be undone.`)) return
    setCancellingId(order.id)
    setError('')
    try {
      const res = await fetch(`/api/orders/${order.id}`, { method: 'DELETE' })
      const data = await res.json()
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Could not cancel order')
      }
      setSuccessMsg(`Order ${order.orderNo} cancelled.`)
      onRefresh()
    } catch (err: any) {
      setError(err.message || 'Failed to cancel order')
    } finally {
      setCancellingId(null)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    const parsed = draftItems
      .map((d) => ({
        itemName: d.itemName.trim(),
        requestedQuantityKg: parseFloat(d.requestedQuantityKg),
      }))
      .filter((d) => d.itemName || !Number.isNaN(d.requestedQuantityKg))

    if (parsed.length === 0) {
      setError('Please add at least one chicken item.')
      return
    }
    for (const item of parsed) {
      if (!item.itemName) {
        setError('Each item must have a name.')
        return
      }
      if (!Number.isFinite(item.requestedQuantityKg) || item.requestedQuantityKg <= 0) {
        setError(`Quantity for "${item.itemName}" must be greater than 0 KG.`)
        return
      }
    }

    setSaving(true)
    try {
      const url = editingOrder ? `/api/orders/${editingOrder.id}` : '/api/orders'
      const method = editingOrder ? 'PUT' : 'POST'
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: parsed,
          notes: notes.trim() || undefined,
        }),
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Could not save order request')
      }
      setModalOpen(false)
      setSuccessMsg(
        editingOrder
          ? `Order ${data.order.orderNo} updated (original 30-minute deadline unchanged).`
          : `Order ${data.order.orderNo} submitted! You can edit or cancel it for 30 minutes.`
      )
      onRefresh()
    } catch (err: any) {
      setError(err.message || 'Failed to save order request')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div>
          <h3 className="font-bold text-[#0b192c] text-base flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-red-600" />
            <span>Order Requests</span>
          </h3>
          <p className="text-xs text-slate-500">
            Submit today&apos;s chicken order. Editable for 30 minutes from original submit time, then locked automatically.
          </p>
        </div>

        <button
          type="button"
          id="btn-hotel-new-order"
          onClick={openCreate}
          className="px-4 py-2 rounded-xl bg-[#0b192c] hover:bg-[#132f57] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition"
        >
          <Plus className="w-3.5 h-3.5 text-red-400" />
          <span>New Order Request</span>
        </button>
      </div>

      {successMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successMsg}</span>
          </div>
          <button type="button" onClick={() => setSuccessMsg('')} className="p-1 text-emerald-700">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {error && !modalOpen && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {orders.length === 0 ? (
        <div className="py-8 text-center text-xs text-slate-400">
          No order requests submitted yet. Click &quot;New Order Request&quot; to place an order.
        </div>
      ) : (
        <div className="space-y-2.5">
          {orders.slice(0, 8).map((order) => {
            const countdown = formatTimeLeftLabel(order.editDeadlineAt, order.status, serverNowMs)
            return (
              <div
                key={order.id}
                className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono font-bold text-[#0b192c]">{order.orderNo}</span>
                    <span className="text-slate-500 ml-2">
                      {formatDateIN(order.orderDate)} • Submitted {formatTimeIST(order.submittedAt)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {countdown.locked ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-200 text-slate-700 font-bold text-[11px]">
                        <Lock className="w-3 h-3" />
                        <span>{countdown.label}</span>
                      </span>
                    ) : (
                      <>
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 font-bold text-[11px]">
                          <Clock className="w-3 h-3" />
                          <span>{countdown.label}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => openEdit(order)}
                          className="px-2.5 py-1 rounded-lg bg-[#0b192c] hover:bg-[#132f57] text-white font-bold inline-flex items-center gap-1"
                        >
                          <Edit2 className="w-3 h-3" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          disabled={cancellingId === order.id}
                          onClick={() => handleCancelOrder(order)}
                          className="px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 font-bold inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          <X className="w-3 h-3" />
                          <span>{cancellingId === order.id ? 'Cancelling...' : 'Cancel'}</span>
                        </button>
                      </>
                    )}
                  </div>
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

                {countdown.locked && countdown.expired && (
                  <div className="text-[11px] font-semibold text-slate-500 bg-white border border-slate-200 rounded-xl px-3 py-1.5">
                    Editing deadline expired. Contact the Shop Owner for assistance.
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-lg w-full p-5 sm:p-6 space-y-4 my-auto max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-black text-[#0b192c] text-lg flex items-center gap-2">
                  <ShoppingBag className="w-5 h-5 text-red-600" />
                  <span>{editingOrder ? `Edit ${editingOrder.orderNo}` : 'New Order Request'}</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Editable for 30 minutes from original submit time; locked automatically afterward.
                </p>
              </div>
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

            <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
              <div className="space-y-2">
                {draftItems.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <input
                      type="text"
                      required
                      value={row.itemName}
                      onChange={(e) => {
                        const next = [...draftItems]
                        next[idx] = { ...next[idx], itemName: e.target.value }
                        setDraftItems(next)
                      }}
                      placeholder="Item (e.g. Skinless Chicken)"
                      className="col-span-7 px-3 py-2 rounded-xl border border-slate-200 font-semibold text-slate-900"
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={row.requestedQuantityKg}
                      onChange={(e) => {
                        const next = [...draftItems]
                        next[idx] = { ...next[idx], requestedQuantityKg: e.target.value }
                        setDraftItems(next)
                      }}
                      placeholder="KG"
                      className="col-span-4 px-3 py-2 rounded-xl border border-slate-200 font-bold text-slate-900"
                    />
                    <button
                      type="button"
                      disabled={draftItems.length <= 1}
                      onClick={() => setDraftItems(draftItems.filter((_, i) => i !== idx))}
                      className="col-span-1 p-2 text-slate-400 hover:text-red-600 disabled:opacity-30"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    setDraftItems([...draftItems, { itemName: '', requestedQuantityKg: '' }])
                  }
                  className="text-xs font-bold text-red-600 hover:text-red-700 inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Item</span>
                </button>
              </div>

              <div>
                <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Delivery Notes (Optional)
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Morning delivery timing, cut preference, etc."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 font-medium text-slate-900"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl bg-[#0b192c] hover:bg-[#132f57] text-white font-bold shadow-md disabled:opacity-50"
                >
                  {saving ? 'Saving...' : editingOrder ? 'Save Changes' : 'Submit Order'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
