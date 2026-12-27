'use client'

import React, { useState, useMemo, useEffect, useRef } from 'react'
import {
  FilePlus,
  Plus,
  Trash2,
  Printer,
  CheckCircle2,
  AlertCircle,
  Tag,
  Sparkles,
  RotateCcw,
} from 'lucide-react'
import { Bill, Hotel, PaymentMode } from '@/types'
import { calculateBillItem, formatINR, getISTDate } from '@/lib/calculations'
import { APP_CHECKOUT_TAGLINE, APP_TAGLINE } from '@/lib/branding'

interface CreateBillViewProps {
  hotels: Hotel[]
  itemSuggestions: string[]
  dailyRatePerKg: number
  preSelectedHotel?: Hotel | null
  onBillCreated: (bill: Bill, autoPrint?: boolean) => void
  onCancel: () => void
}

interface DraftLine {
  id: string
  itemName: string
  quantityKg: string
  originalRatePerKg: string
  discountPerKg: string
}

const EXAMPLE_CUTS = [
  'Boneless Chicken',
  'Wings Chicken',
  'Liver',
  'Kadanakaya',
  'Dum Chicken',
  'Curry Chicken',
  'Skinless Chicken Full Body',
  'Skin Chicken Full Body',
]

export default function CreateBillView({
  hotels,
  itemSuggestions,
  dailyRatePerKg,
  preSelectedHotel,
  onBillCreated,
  onCancel,
}: CreateBillViewProps) {
  const [selectedHotelId, setSelectedHotelId] = useState(preSelectedHotel?.id || '')
  const [date, setDate] = useState(() => getISTDate(0))

  const initialDiscount = preSelectedHotel ? String(preSelectedHotel.defaultDiscountPerKg) : '0'
  // Track hotel discount & optional one-time bill override (does NOT overwrite hotel default!)
  const [useSpecialBillDiscount, setUseSpecialBillDiscount] = useState(false)
  const [specialBillDiscountPerKg, setSpecialBillDiscountPerKg] = useState<string>(initialDiscount)

  const baseRateStr = dailyRatePerKg > 0 ? String(dailyRatePerKg) : ''
  const prevBaseRateRef = useRef<string>(baseRateStr)
  const prevHotelIdRef = useRef<string>(preSelectedHotel?.id || '')
  const prevHotelDiscRef = useRef<string>(initialDiscount)

  const [lines, setLines] = useState<DraftLine[]>([
    {
      id: 'row_1',
      itemName: '',
      quantityKg: '0',
      originalRatePerKg: baseRateStr,
      discountPerKg: initialDiscount,
    },
  ])

  // If the common rate updates in real time while drafting, update any row still on the previous default
  useEffect(() => {
    const nextStr = dailyRatePerKg > 0 ? String(dailyRatePerKg) : ''
    if (prevBaseRateRef.current !== nextStr) {
      const oldStr = prevBaseRateRef.current
      prevBaseRateRef.current = nextStr
      setLines((prev) =>
        prev.map((row) =>
          row.originalRatePerKg === oldStr ? { ...row, originalRatePerKg: nextStr } : row
        )
      )
    }
  }, [dailyRatePerKg])
  const [activeRowIndex, setActiveRowIndex] = useState(0)
  const [advancePaid, setAdvancePaid] = useState<string>('0')
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('Cash')
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState<'save' | 'print' | null>(null)
  const [error, setError] = useState('')
  const [invalidTargetId, setInvalidTargetId] = useState<string | null>(null)

  const focusAndHighlightError = (message: string, targetId?: string) => {
    setError(message)
    setInvalidTargetId(targetId || null)
    if (targetId && typeof document !== 'undefined') {
      const el = document.getElementById(targetId)
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
        setTimeout(() => {
          ;(el as HTMLElement).focus()
        }, 120)
      }
    }
  }

  const selectedHotel = hotels.find((h) => h.id === selectedHotelId) || null

  // Automatically apply and sync the selected hotel's saved default discount when hotel loads or updates
  useEffect(() => {
    const nextHotelId = selectedHotel?.id || ''
    const nextDiscStr = selectedHotel ? String(selectedHotel.defaultDiscountPerKg) : '0'
    const hotelChanged = prevHotelIdRef.current !== nextHotelId
    const discountChanged = prevHotelDiscRef.current !== nextDiscStr

    if (!useSpecialBillDiscount && (hotelChanged || discountChanged)) {
      const oldDiscStr = prevHotelDiscRef.current
      prevHotelIdRef.current = nextHotelId
      prevHotelDiscRef.current = nextDiscStr
      setSpecialBillDiscountPerKg(nextDiscStr)
      setLines((prev) =>
        prev.map((row) =>
          hotelChanged || row.discountPerKg === oldDiscStr || row.discountPerKg === '0'
            ? { ...row, discountPerKg: nextDiscStr }
            : row
        )
      )
    } else {
      prevHotelIdRef.current = nextHotelId
      prevHotelDiscRef.current = nextDiscStr
    }
  }, [selectedHotel, useSpecialBillDiscount])

  const effectiveDefaultDiscount = useMemo(() => {
    if (useSpecialBillDiscount) {
      return Math.max(0, parseFloat(specialBillDiscountPerKg) || 0)
    }
    return selectedHotel ? selectedHotel.defaultDiscountPerKg : 0
  }, [selectedHotel, useSpecialBillDiscount, specialBillDiscountPerKg])

  const handleHotelChange = (hotelId: string) => {
    setSelectedHotelId(hotelId)
    setUseSpecialBillDiscount(false)
    if (invalidTargetId === 'bill-hotel-select') {
      setInvalidTargetId(null)
      setError('')
    }
    const h = hotels.find((item) => item.id === hotelId)
    const discStr = h ? String(h.defaultDiscountPerKg) : '0'
    setSpecialBillDiscountPerKg(discStr)
    // Apply selected hotel's saved discount automatically to all current lines
    setLines((prev) =>
      prev.map((row) => ({
        ...row,
        discountPerKg: discStr,
      }))
    )
  }

  const handleSpecialBillDiscountChange = (val: string) => {
    setSpecialBillDiscountPerKg(val)
    const clean = val === '' ? '0' : val
    setLines((prev) =>
      prev.map((row) => ({
        ...row,
        discountPerKg: clean,
      }))
    )
  }

  const applyZeroDiscount = () => {
    setUseSpecialBillDiscount(true)
    setSpecialBillDiscountPerKg('0')
    setLines((prev) => prev.map((row) => ({ ...row, discountPerKg: '0' })))
  }

  const resetToHotelDefaultDiscount = () => {
    setUseSpecialBillDiscount(false)
    const discStr = selectedHotel ? String(selectedHotel.defaultDiscountPerKg) : '0'
    setSpecialBillDiscountPerKg(discStr)
    setLines((prev) => prev.map((row) => ({ ...row, discountPerKg: discStr })))
  }

  const handleLineChange = (index: number, field: keyof DraftLine, value: string) => {
    if (invalidTargetId && invalidTargetId.endsWith(`-${index}`)) {
      setInvalidTargetId(null)
      setError('')
    }
    setLines((prev) => {
      const copy = [...prev]
      if (!copy[index]) return prev
      copy[index] = { ...copy[index], [field]: value }
      return copy
    })
  }

  const handleAddItemRow = () => {
    const newId = `row_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    setLines((prev) => [
      ...prev,
      {
        id: newId,
        itemName: '',
        quantityKg: '0',
        originalRatePerKg: dailyRatePerKg > 0 ? String(dailyRatePerKg) : '',
        discountPerKg: String(effectiveDefaultDiscount),
      },
    ])
    setActiveRowIndex(lines.length)
  }

  const handleRemoveItemRow = (index: number) => {
    setLines((prev) => {
      if (prev.length <= 1) {
        setError('A bill must contain at least one chicken item.')
        return prev
      }
      return prev.filter((_, idx) => idx !== index)
    })
  }

  // Real-time calculated line items
  const calculatedLines = useMemo(() => {
    return lines.map((row) =>
      calculateBillItem({
        id: row.id,
        itemName: row.itemName,
        quantityKg: parseFloat(row.quantityKg) || 0,
        originalRatePerKg: parseFloat(row.originalRatePerKg) || 0,
        discountPerKg: parseFloat(row.discountPerKg) || 0,
      })
    )
  }, [lines])

  const totalQuantityKg = calculatedLines.reduce((s, it) => s + it.quantityKg, 0)
  const totalOriginalAmount = calculatedLines.reduce((s, it) => s + it.originalAmount, 0)
  const totalDiscountAmount = calculatedLines.reduce((s, it) => s + it.totalDiscount, 0)
  const finalPayableAmount = Math.max(0, totalOriginalAmount - totalDiscountAmount)

  const parsedAdvance = Math.max(0, parseFloat(advancePaid) || 0)
  const effectiveAdvance = Math.min(parsedAdvance, finalPayableAmount)
  const remainingBalance = Math.max(0, finalPayableAmount - effectiveAdvance)

  const allSuggestions = useMemo(() => {
    return Array.from(new Set([...EXAMPLE_CUTS, ...itemSuggestions]))
  }, [itemSuggestions])

  const handleSubmit = async (autoPrint: boolean) => {
    setError('')
    setInvalidTargetId(null)

    if (!selectedHotelId) {
      focusAndHighlightError('Please select a Hotel Name before generating the bill.', 'bill-hotel-select')
      return
    }

    for (let i = 0; i < lines.length; i++) {
      const row = lines[i]
      const qty = parseFloat(row.quantityKg)
      const rate = parseFloat(row.originalRatePerKg)
      const disc = parseFloat(row.discountPerKg || '0')

      if (!row.itemName.trim()) {
        focusAndHighlightError(
          `Please enter the Chicken Item name for Item #${i + 1} (or click a Quick Example button).`,
          `bill-item-name-${i}`
        )
        return
      }
      if (!Number.isFinite(qty) || qty <= 0) {
        focusAndHighlightError(
          `Item #${i + 1} Quantity (KG) must be greater than 0.`,
          `bill-item-qty-${i}`
        )
        return
      }
      if (!Number.isFinite(rate) || rate <= 0) {
        focusAndHighlightError(
          `Item #${i + 1} Original Rate (₹/KG) must be greater than 0.`,
          `bill-item-rate-${i}`
        )
        return
      }
      if (!Number.isFinite(disc) || disc < 0) {
        focusAndHighlightError(
          `Item #${i + 1} Discount (₹/KG) cannot be negative.`,
          `bill-item-disc-${i}`
        )
        return
      }
      if (disc > rate) {
        focusAndHighlightError(
          `Item #${i + 1} discount (₹${disc}/KG) cannot exceed original rate (₹${rate}/KG).`,
          `bill-item-disc-${i}`
        )
        return
      }
    }

    setSubmitting(autoPrint ? 'print' : 'save')
    try {
      const res = await fetch('/api/bills', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: date || getISTDate(0),
          hotelId: selectedHotelId,
          billDiscountOverridePerKg: useSpecialBillDiscount ? parseFloat(specialBillDiscountPerKg || '0') : null,
          items: lines.map((r) => ({
            itemName: r.itemName.trim(),
            quantityKg: parseFloat(r.quantityKg),
            originalRatePerKg: parseFloat(r.originalRatePerKg),
            discountPerKg: parseFloat(r.discountPerKg || '0'),
          })),
          advancePaid: effectiveAdvance,
          paymentMode,
          notes: notes.trim() || undefined,
        }),
      })

      const rawText = await res.text()
      let data: any = {}
      try {
        data = rawText ? JSON.parse(rawText) : {}
      } catch {}

      if (res.status === 401) {
        throw new Error('Your login session has expired. Please refresh the page and log in again.')
      }
      if (!res.ok || !data.success || !data.bill) {
        throw new Error(data.error || `Could not create bill (HTTP ${res.status})`)
      }

      onBillCreated(data.bill, autoPrint)
    } catch (err: any) {
      setError(err.message || 'Error creating bill')
    } finally {
      setSubmitting(null)
    }
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200 text-[10px] font-extrabold uppercase tracking-wider mb-1.5">
            {APP_TAGLINE}
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-[#0b192c] tracking-tight flex items-center gap-2">
            <FilePlus className="w-6 h-6 text-red-600 shrink-0" />
            Create Hotel Order &amp; Fast Checkout
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            {APP_CHECKOUT_TAGLINE} — auto-applies hotel discount per KG for instant supply bills.
          </p>
        </div>

        <button
          type="button"
          onClick={onCancel}
          className="self-start sm:self-auto px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-bold text-slate-600 transition"
        >
          Cancel
        </button>
      </div>

      {error && (
        <div className="p-3.5 bg-red-50 border border-red-200 text-red-700 text-xs font-semibold rounded-2xl flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {/* 1. Hotel Selection & Customized Discount Banner */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            1. Select Hotel &amp; Discount Rules
          </h3>
          {selectedHotel && (
            <span className="px-2.5 py-0.5 rounded-full bg-[#0b192c] text-white text-[11px] font-bold">
              Saved Default Discount: ₹{selectedHotel.defaultDiscountPerKg}/KG
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-2">
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Hotel Name *
            </label>
            <select
              id="bill-hotel-select"
              value={selectedHotelId}
              onChange={(e) => handleHotelChange(e.target.value)}
              className={`w-full px-3.5 py-2.5 bg-slate-50 rounded-xl text-sm font-bold text-[#0b192c] focus:outline-none focus:ring-2 ${
                invalidTargetId === 'bill-hotel-select'
                  ? 'border-2 border-red-500 ring-2 ring-red-200 focus:ring-red-600'
                  : 'border border-slate-200 focus:ring-[#0b192c]'
              }`}
            >
              <option value="">-- Select Hotel Customer --</option>
              {hotels.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name} (Discount: ₹{h.defaultDiscountPerKg}/KG | Mobile: {h.mobile})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Order / Bill Date *
            </label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-[#0b192c] focus:outline-none focus:ring-2 focus:ring-[#0b192c]"
            />
          </div>
        </div>

        {selectedHotel && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-1">
            {/* Auto-displayed Hotel Info */}
            <div className="lg:col-span-6 p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs flex items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="font-black text-[#0b192c] text-sm">{selectedHotel.name}</div>
                <div className="text-slate-600">
                  Owner: <strong>{selectedHotel.ownerName || 'N/A'}</strong> • Mobile: <strong className="font-mono">{selectedHotel.mobile}</strong>
                </div>
                {selectedHotel.address && (
                  <div className="text-slate-500 text-[11px]">{selectedHotel.address}</div>
                )}
              </div>
              <div className="text-right shrink-0">
                <span className="text-[10px] font-bold uppercase text-slate-400 block">Prev Pending</span>
                <span className={`font-black text-sm ${selectedHotel.outstandingBalance > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                  {formatINR(selectedHotel.outstandingBalance)}
                </span>
              </div>
            </div>

            {/* Individual Bill Discount Override Control */}
            <div className="lg:col-span-6 p-3.5 rounded-2xl bg-red-50/70 border border-red-200 text-xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-black text-red-700 flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5" />
                  Bill Discount Control (₹/KG)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={applyZeroDiscount}
                    className="px-2 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-700"
                  >
                    Zero Discount (₹0)
                  </button>
                  {useSpecialBillDiscount && (
                    <button
                      type="button"
                      onClick={resetToHotelDefaultDiscount}
                      className="px-2 py-1 rounded-lg bg-[#0b192c] text-white text-[11px] font-bold inline-flex items-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Reset (₹{selectedHotel.defaultDiscountPerKg})
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
                <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useSpecialBillDiscount}
                    onChange={(e) => {
                      const checked = e.target.checked
                      setUseSpecialBillDiscount(checked)
                      if (!checked) {
                        resetToHotelDefaultDiscount()
                      }
                    }}
                    className="rounded border-slate-300 text-red-600 focus:ring-red-500"
                  />
                  <span>Apply special one-time discount for this bill:</span>
                </label>
                {useSpecialBillDiscount && (
                  <div className="relative w-28">
                    <span className="absolute left-2.5 top-1.5 font-bold text-red-600">₹</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={specialBillDiscountPerKg}
                      onChange={(e) => handleSpecialBillDiscountChange(e.target.value)}
                      className="w-full pl-6 pr-2 py-1 bg-white border border-red-300 rounded-lg font-black text-[#0b192c]"
                    />
                  </div>
                )}
              </div>

              <p className="text-[11px] text-slate-500">
                Hotel&apos;s permanent default (<strong>₹{selectedHotel.defaultDiscountPerKg}/KG</strong>) will NOT be changed when applying a one-time bill override.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* 2. Manual Chicken Items Entry */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                2. Chicken Items — Manual Entry
              </h3>
              <span className="px-2 py-0.5 rounded-full bg-slate-100 text-[#0b192c] border border-slate-200 text-[10px] font-black">
                Today Paper Rate: {dailyRatePerKg > 0 ? `${formatINR(dailyRatePerKg)}/KG` : 'Not set yet'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Type any chicken cut name manually (or click an example pill below to fill the active row)
            </p>
          </div>

          <button
            type="button"
            id="btn-add-chicken-item"
            onClick={handleAddItemRow}
            className="px-3.5 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-xs"
          >
            <Plus className="w-4 h-4 pointer-events-none" />
            <span className="pointer-events-none">Add Chicken Item</span>
          </button>
        </div>

        {/* Optional Non-Binding Example Chips */}
        <div className="flex flex-wrap items-center gap-1.5 p-2.5 rounded-xl bg-slate-50 border border-slate-100">
          <span className="text-[10px] font-bold uppercase text-slate-400 mr-1 inline-flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-red-500" />
            Quick Examples:
          </span>
          {EXAMPLE_CUTS.map((example) => (
            <button
              key={example}
              type="button"
              onClick={() => handleLineChange(activeRowIndex, 'itemName', example)}
              className="px-2.5 py-1 rounded-lg bg-white hover:bg-[#0b192c] hover:text-white border border-slate-200 text-[11px] font-semibold text-slate-700 transition"
            >
              + {example}
            </button>
          ))}
        </div>

        <datalist id="chicken-manual-suggestions">
          {allSuggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>

        {/* Item Rows */}
        <div className="space-y-3">
          {lines.map((row, idx) => {
            const calc = calculatedLines[idx]
            return (
              <div
                key={row.id}
                onFocus={() => setActiveRowIndex(idx)}
                className={`p-3.5 rounded-2xl border transition space-y-2.5 ${
                  activeRowIndex === idx
                    ? 'bg-slate-50/90 border-[#0b192c]/30 shadow-xs'
                    : 'bg-slate-50/50 border-slate-200'
                }`}
              >
                <div className="grid grid-cols-12 gap-2.5 items-end text-xs">
                  {/* Manual Item Name */}
                  <div className="col-span-12 md:col-span-4">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Chicken Item #{idx + 1} Name (Manual Entry) *
                    </label>
                    <input
                      id={`bill-item-name-${idx}`}
                      type="text"
                      list="chicken-manual-suggestions"
                      value={row.itemName}
                      onChange={(e) => handleLineChange(idx, 'itemName', e.target.value)}
                      placeholder="Type item name (e.g. Boneless Chicken)"
                      className={`w-full px-3 py-2 bg-white rounded-xl font-bold text-[#0b192c] placeholder-slate-400 focus:outline-none focus:ring-2 ${
                        invalidTargetId === `bill-item-name-${idx}`
                          ? 'border-2 border-red-500 ring-2 ring-red-200 focus:ring-red-600'
                          : 'border border-slate-300 focus:ring-[#0b192c]'
                      }`}
                    />
                  </div>

                  {/* Quantity in KG */}
                  <div className="col-span-6 sm:col-span-4 md:col-span-2">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Quantity (KG) *
                    </label>
                    <input
                      id={`bill-item-qty-${idx}`}
                      type="number"
                      step="any"
                      min="0.01"
                      value={row.quantityKg}
                      onChange={(e) => handleLineChange(idx, 'quantityKg', e.target.value)}
                      placeholder="KG"
                      className={`w-full px-3 py-2.5 bg-white rounded-xl font-bold text-[#0b192c] focus:outline-none focus:ring-2 ${
                        invalidTargetId === `bill-item-qty-${idx}`
                          ? 'border-2 border-red-500 ring-2 ring-red-200 focus:ring-red-600'
                          : 'border border-slate-300 focus:ring-[#0b192c]'
                      }`}
                    />
                  </div>

                  {/* Original Rate Per KG */}
                  <div className="col-span-6 sm:col-span-4 md:col-span-2">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Original Rate (₹/KG) *
                    </label>
                    <input
                      id={`bill-item-rate-${idx}`}
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={row.originalRatePerKg}
                      onChange={(e) => handleLineChange(idx, 'originalRatePerKg', e.target.value)}
                      placeholder="0.00"
                      className={`w-full px-3 py-2.5 bg-white rounded-xl font-bold text-[#0b192c] focus:outline-none focus:ring-2 ${
                        invalidTargetId === `bill-item-rate-${idx}`
                          ? 'border-2 border-red-500 ring-2 ring-red-200 focus:ring-red-600'
                          : 'border border-slate-300 focus:ring-[#0b192c]'
                      }`}
                    />
                  </div>

                  {/* Discount Per KG (Auto-loaded from Hotel, Editable!) */}
                  <div className="col-span-6 sm:col-span-4 md:col-span-2">
                    <label className="block text-[11px] font-bold text-red-700 mb-1">
                      Discount (₹/KG)
                    </label>
                    <input
                      id={`bill-item-disc-${idx}`}
                      type="number"
                      step="0.01"
                      min="0"
                      value={row.discountPerKg}
                      onChange={(e) => handleLineChange(idx, 'discountPerKg', e.target.value)}
                      placeholder="0"
                      className={`w-full px-3 py-2.5 bg-red-50/50 rounded-xl font-bold text-red-700 focus:outline-none focus:ring-2 focus:ring-red-600 ${
                        invalidTargetId === `bill-item-disc-${idx}`
                          ? 'border-2 border-red-600 ring-2 ring-red-200'
                          : 'border border-red-300'
                      }`}
                    />
                  </div>

                  {/* Final Payable Amount + Remove */}
                  <div className="col-span-4 sm:col-span-8 md:col-span-1 text-right">
                    <label className="block text-[11px] font-bold text-slate-500 mb-1">
                      Final Amt
                    </label>
                    <div className="py-2 font-black text-[#0b192c] text-sm whitespace-nowrap">
                      {formatINR(calc.finalAmount)}
                    </div>
                  </div>

                  <div className="col-span-2 sm:col-span-4 md:col-span-1 text-right">
                    <button
                      type="button"
                      onClick={() => handleRemoveItemRow(idx)}
                      className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition"
                      title="Remove item"
                    >
                      <Trash2 className="w-4 h-4 pointer-events-none" />
                    </button>
                  </div>
                </div>

                {/* Transparent Line Formula Breakdown */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70 text-[11px] text-slate-600">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span>
                      Final Rate:{' '}
                      <strong className="text-[#0b192c]">
                        {formatINR(calc.originalRatePerKg)} − {formatINR(calc.discountPerKg)} = {formatINR(calc.finalRatePerKg)}/KG
                      </strong>
                    </span>
                    <span>
                      Original Amount: <strong className="text-slate-800">{formatINR(calc.originalAmount)}</strong>
                    </span>
                    <span className="text-emerald-700 font-semibold">
                      Item Discount: <strong>- {formatINR(calc.totalDiscount)}</strong>
                    </span>
                  </div>
                  <div className="font-bold text-[#0b192c]">
                    Payable: {formatINR(calc.finalAmount)}
                  </div>
                </div>
              </div>
            )
          })}
        </div>

        <div className="pt-2 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <button
            type="button"
            onClick={handleAddItemRow}
            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-[#0b192c] rounded-xl font-bold transition inline-flex items-center gap-1.5 border border-slate-200"
          >
            <Plus className="w-3.5 h-3.5 text-red-600 pointer-events-none" />
            <span className="pointer-events-none">Add Another Chicken Item</span>
          </button>

          <div className="flex items-center gap-4">
            <span>
              Total Quantity: <strong className="text-[#0b192c]">{totalQuantityKg.toFixed(3)} KG</strong>
            </span>
            <span>
              Items Count: <strong className="text-[#0b192c]">{lines.length}</strong>
            </span>
          </div>
        </div>
      </div>

      {/* 3. Payment Method, Advance Payment & Grand Totals */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4 text-xs">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            3. Payment Method &amp; Delivery Notes
          </h3>

          <div>
            <label className="block font-bold text-slate-700 mb-1.5">Payment Method *</label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(['Cash', 'UPI', 'Bank Transfer', 'Credit'] as PaymentMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    setPaymentMode(mode)
                    if (mode === 'Credit') setAdvancePaid('0')
                  }}
                  className={`py-2.5 px-2 rounded-xl font-bold text-center border transition ${
                    paymentMode === mode
                      ? 'bg-[#0b192c] text-white border-[#0b192c] shadow-sm'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Delivery / Driver / Special Notes (Optional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Morning delivery verified by Chef, Crate #12"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#0b192c] font-medium text-slate-900"
            />
          </div>
        </div>

        <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4 text-xs">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              4. Bill Totals &amp; Balance Calculation
            </h3>
          </div>

          <div className="space-y-2 p-4 rounded-2xl bg-slate-50 border border-slate-200">
            <div className="flex justify-between text-slate-600">
              <span>Original Amount ({totalQuantityKg.toFixed(2)} KG):</span>
              <strong className="text-slate-900">{formatINR(totalOriginalAmount)}</strong>
            </div>

            <div className="flex justify-between text-emerald-700 font-semibold">
              <span>Total Hotel Discount Saved:</span>
              <strong>- {formatINR(totalDiscountAmount)}</strong>
            </div>

            <div className="flex justify-between text-base font-black text-[#0b192c] pt-2 border-t border-slate-200">
              <span>Final Payable Amount:</span>
              <span>{formatINR(finalPayableAmount)}</span>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2">
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-700">Advance Paid (₹):</span>
                <button
                  type="button"
                  onClick={() => setAdvancePaid(String(finalPayableAmount))}
                  className="px-2 py-0.5 rounded bg-emerald-100 hover:bg-emerald-200 text-emerald-800 text-[10px] font-bold"
                >
                  Full Pay
                </button>
              </div>
              <input
                type="number"
                min="0"
                step="0.01"
                value={advancePaid}
                onChange={(e) => setAdvancePaid(e.target.value)}
                className="w-32 px-2.5 py-1.5 text-right bg-white border border-emerald-300 rounded-xl font-black text-emerald-800 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div className="flex justify-between text-base font-black text-red-600 pt-2 border-t-2 border-red-200">
              <span>Remaining Balance:</span>
              <span>{formatINR(remainingBalance)}</span>
            </div>
          </div>

          {error && (
            <div className="p-3 bg-red-50 border border-red-300 text-red-700 text-xs font-semibold rounded-xl flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <button
              type="button"
              id="btn-save-bill"
              disabled={submitting !== null}
              onClick={() => handleSubmit(false)}
              className="py-3.5 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 font-bold text-[#0b192c] text-sm transition flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>{submitting === 'save' ? 'Saving Bill...' : 'Save Bill'}</span>
            </button>

            <button
              type="button"
              id="btn-save-print-bill"
              disabled={submitting !== null}
              onClick={() => handleSubmit(true)}
              className="py-3.5 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-sm shadow-md shadow-red-600/20 transition flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Printer className="w-4 h-4" />
              <span>{submitting === 'print' ? 'Generating Invoice...' : 'Save & Print Invoice'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
