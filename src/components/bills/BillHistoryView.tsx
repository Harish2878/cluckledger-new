'use client'

import React, { useState } from 'react'
import { FileText, Search, Eye, Trash2, Plus, RotateCcw } from 'lucide-react'
import { Bill } from '@/types'
import { formatDateIN, formatINR } from '@/lib/calculations'

interface BillHistoryViewProps {
  bills: Bill[]
  onViewInvoice: (bill: Bill) => void
  onRefresh: () => void
  onOpenCreateBill: () => void
}

export default function BillHistoryView({
  bills,
  onViewInvoice,
  onRefresh,
  onOpenCreateBill,
}: BillHistoryViewProps) {
  const [searchTerm, setSearchTerm] = useState('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')

  const filtered = bills.filter((b) => {
    const q = searchTerm.trim().toLowerCase()
    const matchSearch =
      !q ||
      b.billNo.toLowerCase().includes(q) ||
      b.hotelName.toLowerCase().includes(q) ||
      b.hotelMobile.includes(q)
    const matchFrom = !fromDate || b.date >= fromDate
    const matchTo = !toDate || b.date <= toDate
    return matchSearch && matchFrom && matchTo
  })

  const handleDelete = async (bill: Bill) => {
    if (!confirm(`Delete bill ${bill.billNo} (${bill.hotelName}) permanently?`)) return
    try {
      const res = await fetch(`/api/bills/${bill.id}`, { method: 'DELETE' })
      if (!res.ok) throw new Error('Delete failed')
      onRefresh()
    } catch (err: any) {
      alert(err.message || 'Could not delete bill')
    }
  }

  const totalOrig = filtered.reduce((s, b) => s + b.totalOriginalAmount, 0)
  const totalDisc = filtered.reduce((s, b) => s + b.totalDiscountAmount, 0)
  const totalPayable = filtered.reduce((s, b) => s + b.finalPayableAmount, 0)
  const totalPending = filtered.reduce((s, b) => s + b.remainingBalance, 0)

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-black text-[#0b192c] tracking-tight flex items-center gap-2">
            <FileText className="w-6 h-6 text-red-600" />
            Bill History &amp; Invoices
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Search previous bills by hotel or bill number, view applied discounts, print or download PDF invoices
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenCreateBill}
          className="self-start sm:self-auto px-4 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl font-bold text-xs sm:text-sm shadow-sm flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" />
          <span>Create New Bill</span>
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <div className="grid grid-cols-2 md:grid-cols-12 gap-3 items-center">
          <div className="col-span-2 md:col-span-6 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5 sm:top-3" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search hotel name or bill no..."
              className="w-full pl-10 pr-3 py-2.5 sm:py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0b192c]"
            />
          </div>

          <div className="col-span-1 md:col-span-2">
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              title="From Date"
              className="w-full px-3 py-2.5 sm:py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
            />
          </div>

          <div className="col-span-1 md:col-span-2">
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              title="To Date"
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
                title="Clear Filters"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
          <span>
            Showing <strong className="text-[#0b192c]">{filtered.length}</strong> bills
          </span>
          <div className="flex flex-wrap items-center gap-4">
            <span>Orig Value: <strong>{formatINR(totalOrig)}</strong></span>
            <span className="text-emerald-700">Discounts: <strong>-{formatINR(totalDisc)}</strong></span>
            <span>Payable: <strong className="text-[#0b192c]">{formatINR(totalPayable)}</strong></span>
            <span className="text-red-600">Balance: <strong>{formatINR(totalPending)}</strong></span>
          </div>
        </div>
      </div>

      {/* Mobile Card List */}
      <div className="md:hidden space-y-3">
        {filtered.map((b) => (
          <div key={`mob-bill-${b.id}`} className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-mono text-xs font-black text-[#0b192c]">{b.billNo}</div>
                <div className="text-sm font-black text-slate-900 truncate">{b.hotelName}</div>
                <div className="text-[11px] text-slate-500">{formatDateIN(b.date)} • {b.totalQuantityKg.toFixed(2)} KG</div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-sm font-black text-[#0b192c]">{formatINR(b.finalPayableAmount)}</div>
                <div className="text-[11px] font-bold text-red-600">Bal: {formatINR(b.remainingBalance)}</div>
              </div>
            </div>
            <div className="text-xs text-slate-600 truncate">
              {b.items.map((i) => i.itemName).join(', ')}
            </div>
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
              <span className="text-emerald-700 font-semibold">Saved: -{formatINR(b.totalDiscountAmount)}</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onViewInvoice(b)}
                  className="px-3 py-1.5 rounded-xl bg-[#0b192c] text-white font-bold inline-flex items-center gap-1"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>Invoice</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(b)}
                  className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl"
                  title="Delete Bill"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        ))}
        {filtered.length === 0 && (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-400">
            No bills match your filter criteria.
          </div>
        )}
      </div>

      {/* Desktop Table */}
      <div className="hidden md:block bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-[#0b192c] text-white font-bold uppercase tracking-wider">
                <th className="py-3 px-3.5">Bill No</th>
                <th className="py-3 px-3.5">Date</th>
                <th className="py-3 px-3.5">Hotel</th>
                <th className="py-3 px-3.5">Chicken Items</th>
                <th className="py-3 px-3.5 text-right">Qty (KG)</th>
                <th className="py-3 px-3.5 text-right">Orig Amt</th>
                <th className="py-3 px-3.5 text-right">Discount</th>
                <th className="py-3 px-3.5 text-right">Payable</th>
                <th className="py-3 px-3.5 text-right">Adv Paid</th>
                <th className="py-3 px-3.5 text-right">Balance</th>
                <th className="py-3 px-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((b) => (
                <tr key={b.id} className="hover:bg-slate-50/80 transition">
                  <td className="py-3 px-3.5 font-mono font-bold text-[#0b192c] whitespace-nowrap">{b.billNo}</td>
                  <td className="py-3 px-3.5 text-slate-600 whitespace-nowrap">{formatDateIN(b.date)}</td>
                  <td className="py-3 px-3.5 font-bold text-slate-900">
                    {b.hotelName}
                    <span className="block text-[10px] font-normal text-slate-400">{b.hotelMobile}</span>
                  </td>
                  <td className="py-3 px-3.5 text-slate-600 max-w-[180px] truncate" title={b.items.map((i) => i.itemName).join(', ')}>
                    {b.items.map((i) => i.itemName).join(', ')}
                  </td>
                  <td className="py-3 px-3.5 text-right font-semibold">{b.totalQuantityKg.toFixed(2)}</td>
                  <td className="py-3 px-3.5 text-right text-slate-500">{formatINR(b.totalOriginalAmount)}</td>
                  <td className="py-3 px-3.5 text-right text-emerald-700 font-bold whitespace-nowrap">
                    -{formatINR(b.totalDiscountAmount)}
                  </td>
                  <td className="py-3 px-3.5 text-right font-black text-[#0b192c] whitespace-nowrap">
                    {formatINR(b.finalPayableAmount)}
                  </td>
                  <td className="py-3 px-3.5 text-right text-emerald-700 font-bold whitespace-nowrap">
                    {formatINR(b.amountPaid)}
                  </td>
                  <td className="py-3 px-3.5 text-right font-black text-red-600 whitespace-nowrap">
                    {formatINR(b.remainingBalance)}
                  </td>
                  <td className="py-3 px-3.5 text-right whitespace-nowrap">
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => onViewInvoice(b)}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-[#0b192c] hover:text-white text-[#0b192c] font-bold transition inline-flex items-center gap-1"
                        title="View / Print / Download PDF"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Invoice</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(b)}
                        className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition"
                        title="Delete Bill"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={11} className="py-12 text-center text-slate-400">
                    No bills match your filter criteria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
