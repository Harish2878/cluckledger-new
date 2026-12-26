'use client'

import React, { useState, useEffect } from 'react'
import {
  TrendingUp,
  ShoppingBag,
  Receipt,
  CheckCircle2,
  Clock,
  Plus,
  Eye,
  ArrowRight,
  Tag,
  History,
  Save,
  AlertCircle,
  X,
  MapPin,
  Phone,
  Edit2,
  Building2,
  MessageCircle,
} from 'lucide-react'
import { Bill, DailyRateHistoryItem, DailyRateInfo, DashboardSummary, OrderRequest, PaymentRecord, User } from '@/types'
import { formatDateIN, formatDateTimeIST, formatINR } from '@/lib/calculations'
import PendingApprovalsSection from '@/components/payments/PendingApprovalsSection'
import ReceiptPreviewModal from '@/components/payments/ReceiptPreviewModal'
import WhatsAppShareModal from '@/components/dashboard/WhatsAppShareModal'
import OwnerOrderRequestsSection from '@/components/dashboard/OwnerOrderRequestsSection'
import CluckLedgerLogo from '@/components/branding/CluckLedgerLogo'
import {
  APP_CHECKOUT_TAGLINE,
  APP_NAME,
  APP_TAGLINE,
  DEFAULT_SHOP_ADDRESS,
  DEFAULT_SHOP_CONTACT,
  DEFAULT_SHOP_NAME,
} from '@/lib/branding'

interface DashboardViewProps {
  user: User
  summary: DashboardSummary | null
  dailyRate: DailyRateInfo | null
  rateHistory: DailyRateHistoryItem[]
  orders: OrderRequest[]
  loading: boolean
  onRefresh: () => void
  onUpdateDailyRate: (ratePerKg: number) => Promise<void>
  onSaveShopInfo: (data: { shopName: string; shopContact: string; shopAddress: string }) => Promise<void>
  onReviewPayment: (paymentId: string, decision: 'Approved' | 'Rejected', rejectionReason?: string) => Promise<void>
  onCreateBill: () => void
  onViewBill: (bill: Bill) => void
  onViewAllBills: () => void
  onViewHotels: () => void
}

export default function DashboardView({
  user,
  summary,
  dailyRate,
  rateHistory,
  orders,
  loading,
  onRefresh,
  onUpdateDailyRate,
  onSaveShopInfo,
  onReviewPayment,
  onCreateBill,
  onViewBill,
  onViewAllBills,
  onViewHotels,
}: DashboardViewProps) {
  const activeRate = dailyRate || summary?.dailyRate || null

  const [rateInput, setRateInput] = useState('')
  const [updatingRate, setUpdatingRate] = useState(false)
  const [rateMsg, setRateMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [previewPayment, setPreviewPayment] = useState<PaymentRecord | null>(null)
  const [whatsappOpen, setWhatsappOpen] = useState(false)
  const [whatsappHotelId, setWhatsappHotelId] = useState<string | null>(null)

  // Inline Business Information Editor
  const [editingBiz, setEditingBiz] = useState(false)
  const [bizNameInput, setBizNameInput] = useState(user.shopName || DEFAULT_SHOP_NAME)
  const [bizContactInput, setBizContactInput] = useState(user.shopContact || DEFAULT_SHOP_CONTACT)
  const [bizAddressInput, setBizAddressInput] = useState(user.shopAddress || DEFAULT_SHOP_ADDRESS)
  const [savingBiz, setSavingBiz] = useState(false)
  const [bizMsg, setBizMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  useEffect(() => {
    setBizNameInput(user.shopName || DEFAULT_SHOP_NAME)
    setBizContactInput(user.shopContact || DEFAULT_SHOP_CONTACT)
    setBizAddressInput(user.shopAddress || DEFAULT_SHOP_ADDRESS)
  }, [user.shopName, user.shopContact, user.shopAddress])

  const handleSaveBusinessInfo = async (e: React.FormEvent) => {
    e.preventDefault()
    setBizMsg(null)
    if (!bizNameInput.trim() || !bizContactInput.trim() || !bizAddressInput.trim()) {
      setBizMsg({ type: 'err', text: 'Business Name, Shop Address, and Contact Number are required.' })
      return
    }
    setSavingBiz(true)
    try {
      await onSaveShopInfo({
        shopName: bizNameInput.trim(),
        shopContact: bizContactInput.trim(),
        shopAddress: bizAddressInput.trim(),
      })
      setEditingBiz(false)
      setBizMsg({ type: 'ok', text: 'Business details updated across Owner Dashboard, Hotel Portals & Invoices!' })
    } catch (err: any) {
      setBizMsg({ type: 'err', text: err.message || 'Could not update business details' })
    } finally {
      setSavingBiz(false)
    }
  }

  useEffect(() => {
    if (activeRate && activeRate.ratePerKg > 0) {
      setRateInput(String(activeRate.ratePerKg))
    } else if (activeRate) {
      setRateInput('')
    }
  }, [activeRate?.ratePerKg])

  const handleRateSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setRateMsg(null)
    const parsed = parseFloat(rateInput)
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setRateMsg({ type: 'err', text: 'Please enter a valid positive rate per KG.' })
      return
    }
    setUpdatingRate(true)
    try {
      await onUpdateDailyRate(parsed)
      setRateMsg({ type: 'ok', text: `Today Paper Rate updated to ${formatINR(parsed)}/KG across all hotels!` })
    } catch (err: any) {
      setRateMsg({ type: 'err', text: err.message || 'Could not update rate' })
    } finally {
      setUpdatingRate(false)
    }
  }

  if (loading || !summary) {
    return (
      <div className="p-6 max-w-7xl mx-auto space-y-4">
        <div className="h-24 bg-white rounded-3xl animate-pulse border border-slate-200" />
        <div className="h-32 bg-white rounded-2xl animate-pulse border border-slate-200" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-28 bg-white rounded-2xl animate-pulse border border-slate-200" />
          ))}
        </div>
      </div>
    )
  }

  const baseRateNum = activeRate?.ratePerKg ?? 0
  const activeShopName = user.shopName || DEFAULT_SHOP_NAME
  const activeShopAddress = user.shopAddress || DEFAULT_SHOP_ADDRESS
  const activeShopContact = user.shopContact || DEFAULT_SHOP_CONTACT

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto">
      {/* CluckLedger Branded Shop Owner Identity Hero Banner */}
      <div className="bg-gradient-to-r from-[#0b192c] via-[#102847] to-[#0b192c] text-white p-6 rounded-3xl shadow-lg border border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-5 relative overflow-hidden">
        <div className="absolute right-0 top-0 w-64 h-64 bg-red-600/15 rounded-full blur-3xl -mr-16 -mt-16 pointer-events-none" />
        <div className="flex items-start gap-3.5 sm:gap-4 relative z-10 min-w-0">
          <div className="p-1.5 rounded-2xl bg-white/10 border border-white/15 shrink-0">
            <CluckLedgerLogo size={48} className="sm:hidden" showRing />
            <CluckLedgerLogo size={60} className="hidden sm:block" showRing />
          </div>
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-red-600 text-white text-[10px] sm:text-[11px] font-black uppercase tracking-wider">
                {APP_NAME} • {APP_TAGLINE}
              </span>
              <span className="text-[11px] text-slate-300 font-semibold">
                {formatDateIN(summary.todayDate)}
              </span>
            </div>
            <h2 className="text-lg sm:text-2xl font-black tracking-tight text-white">
              {activeShopName}
            </h2>
            <p className="text-xs text-red-200/95 font-medium">
              {APP_CHECKOUT_TAGLINE}
            </p>
            <div className="text-xs text-slate-200 flex flex-wrap gap-x-4 gap-y-1">
              <span className="inline-flex items-start gap-1">
                <MapPin className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
                <span>{activeShopAddress}</span>
              </span>
              <span className="inline-flex items-center gap-1 font-mono font-bold text-white shrink-0">
                <Phone className="w-3.5 h-3.5 text-red-400" />
                <span>{activeShopContact}</span>
              </span>
            </div>
            <p className="text-xs text-slate-300 pt-0.5">
              Supplied Weight: <strong className="text-white">{summary.totalKgSold.toFixed(2)} KG</strong> • Discounts Given: <strong className="text-emerald-300">{formatINR(summary.totalDiscountGiven)}</strong>
            </p>
          </div>
        </div>

        <div className="relative z-10 w-full lg:w-auto flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
          <button
            type="button"
            id="btn-share-whatsapp"
            onClick={() => {
              setWhatsappHotelId(summary.hotelBalances[0]?.hotelId || null)
              setWhatsappOpen(true)
            }}
            className="justify-center px-4 py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-bold text-sm shadow-lg shadow-emerald-700/30 flex items-center gap-2 transition active:scale-[0.98]"
          >
            <MessageCircle className="w-4 h-4" />
            <span>Share on WhatsApp</span>
          </button>

          <button
            type="button"
            onClick={onCreateBill}
            className="justify-center px-5 py-3 bg-red-600 hover:bg-red-700 text-white rounded-2xl font-bold text-sm shadow-lg shadow-red-700/30 flex items-center gap-2 transition active:scale-[0.98]"
          >
            <Plus className="w-4 h-4" />
            <span>Quick Create New Bill</span>
          </button>
        </div>
      </div>

      {/* Dedicated Business Information Section (Owner Editable Address & Contact) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-slate-100 text-[#0b192c]">
              <Building2 className="w-4 h-4 text-red-600" />
            </div>
            <div>
              <h3 className="font-bold text-[#0b192c] text-sm sm:text-base">
                Business Information — {activeShopName}
              </h3>
              <p className="text-xs text-slate-500">
                Synced across Owner Dashboard, every Hotel Portal, and all generated PDF invoices
              </p>
            </div>
          </div>

          {!editingBiz && (
            <button
              type="button"
              id="btn-edit-business-info"
              onClick={() => {
                setBizMsg(null)
                setEditingBiz(true)
              }}
              className="px-3.5 py-2 rounded-xl bg-[#0b192c] hover:bg-[#132f57] text-white text-xs font-bold inline-flex items-center gap-1.5 transition"
            >
              <Edit2 className="w-3.5 h-3.5 text-red-400" />
              <span>Edit Address &amp; Contact</span>
            </button>
          )}
        </div>

        {bizMsg && (
          <div
            className={`p-3 rounded-xl text-xs font-semibold flex items-center gap-2 ${
              bizMsg.type === 'ok'
                ? 'bg-emerald-50 border border-emerald-200 text-emerald-700'
                : 'bg-red-50 border border-red-200 text-red-700'
            }`}
          >
            {bizMsg.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
            )}
            <span>{bizMsg.text}</span>
          </div>
        )}

        {editingBiz ? (
          <form onSubmit={handleSaveBusinessInfo} className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-1 text-xs">
            <div className="md:col-span-4">
              <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                Business Name *
              </label>
              <input
                id="biz-shop-name-input"
                type="text"
                required
                value={bizNameInput}
                onChange={(e) => setBizNameInput(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 font-bold text-[#0b192c] focus:outline-none focus:ring-2 focus:ring-[#0b192c]"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                Contact Number *
              </label>
              <input
                id="biz-shop-contact-input"
                type="text"
                required
                value={bizContactInput}
                onChange={(e) => setBizContactInput(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 font-mono font-bold text-[#0b192c] focus:outline-none focus:ring-2 focus:ring-[#0b192c]"
              />
            </div>

            <div className="md:col-span-5">
              <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                Complete Shop Address *
              </label>
              <input
                id="biz-shop-address-input"
                type="text"
                required
                value={bizAddressInput}
                onChange={(e) => setBizAddressInput(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0b192c]"
              />
            </div>

            <div className="md:col-span-12 flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setEditingBiz(false)
                  setBizNameInput(activeShopName)
                  setBizContactInput(activeShopContact)
                  setBizAddressInput(activeShopAddress)
                }}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                id="btn-save-business-info"
                disabled={savingBiz}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingBiz ? 'Saving...' : 'Save Business Info'}</span>
              </button>
            </div>
          </form>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs bg-slate-50 p-3.5 rounded-xl border border-slate-200/80">
            <div className="md:col-span-3">
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Business Name</span>
              <strong className="text-[#0b192c]">{activeShopName}</strong>
            </div>
            <div className="md:col-span-6">
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Complete Shop Address</span>
              <strong className="text-slate-700">{activeShopAddress}</strong>
            </div>
            <div className="md:col-span-3 md:text-right">
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Contact Number</span>
              <strong className="font-mono text-[#0b192c]">{activeShopContact}</strong>
            </div>
          </div>
        )}
      </div>

      {/* Dedicated DAILY CHICKEN RATE Box (Same Position on Owner & Hotel Dashboards) */}
      <div className="bg-white rounded-2xl border-2 border-[#0b192c]/15 p-5 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200 text-[11px] font-black uppercase tracking-wider">
                <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse" />
                Live Global Rate
              </span>
              <span className="text-xs font-bold text-slate-500">
                Common Chicken Rate for All Hotels
              </span>
            </div>

            <div className="flex flex-wrap items-baseline gap-3 pt-1">
              <h3 className="text-sm font-black uppercase tracking-wider text-slate-500">
                Today Paper Rate:
              </h3>
              <div className="text-3xl font-black text-[#0b192c]">
                {baseRateNum > 0 ? (
                  <>
                    {formatINR(baseRateNum)} <span className="text-sm font-bold text-slate-500">/ KG</span>
                  </>
                ) : (
                  <span className="text-lg font-bold text-slate-400">Not Set Yet</span>
                )}
              </div>
              {activeRate?.updatedAt && (
                <span className="text-xs text-slate-500 font-medium">
                  Last Updated: <strong className="text-slate-800">{formatDateTimeIST(activeRate.updatedAt)}</strong>
                </span>
              )}
            </div>
          </div>

          {/* Owner Edit Rate Controls */}
          <form onSubmit={handleRateSubmit} className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <span className="absolute left-3.5 top-2.5 font-black text-[#0b192c] text-sm">₹</span>
              <input
                id="daily-chicken-rate-input"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={rateInput}
                onChange={(e) => setRateInput(e.target.value)}
                placeholder="Enter rate"
                className="w-36 sm:w-40 pl-8 pr-10 py-2.5 bg-slate-50 border border-slate-300 rounded-xl font-black text-sm text-[#0b192c] focus:outline-none focus:ring-2 focus:ring-[#0b192c]"
              />
              <span className="absolute right-3 top-3 text-[11px] font-bold text-slate-400">/KG</span>
            </div>

            <button
              type="submit"
              disabled={updatingRate}
              className="px-4 py-2.5 bg-[#0b192c] hover:bg-[#132f57] text-white rounded-xl font-bold text-xs sm:text-sm shadow-sm inline-flex items-center gap-1.5 transition disabled:opacity-50"
            >
              <Save className="w-4 h-4 text-red-400" />
              <span>{updatingRate ? 'Updating...' : 'Update Rate'}</span>
            </button>

            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="px-3 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-xs inline-flex items-center gap-1.5 transition"
              title="View Today Paper Rate Update History"
            >
              <History className="w-4 h-4" />
              <span className="hidden sm:inline">Rate History</span>
            </button>
          </form>
        </div>

        {rateMsg && (
          <div
            className={`p-3 rounded-xl text-xs font-semibold flex items-center gap-2 ${
              rateMsg.type === 'ok'
                ? 'bg-emerald-50 border border-emerald-200 text-emerald-700'
                : 'bg-red-50 border border-red-200 text-red-700'
            }`}
          >
            {rateMsg.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
            )}
            <span>{rateMsg.text}</span>
          </div>
        )}

        {/* Live Hotel-Wise Calculated Final Rate Preview Strip */}
        {baseRateNum > 0 && summary.hotelBalances.length > 0 && (
          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[11px] font-bold uppercase text-slate-400 mr-1">
              Live Hotel Final Rates:
            </span>
            {summary.hotelBalances.map((hb) => {
              const finalRate = Math.max(0, baseRateNum - hb.defaultDiscountPerKg)
              return (
                <div
                  key={hb.hotelId}
                  className="px-3 py-1 rounded-xl bg-slate-50 border border-slate-200 inline-flex items-center gap-1.5"
                >
                  <span className="font-bold text-[#0b192c]">{hb.hotelName}:</span>
                  <span className="text-red-600 font-semibold">-{formatINR(hb.defaultDiscountPerKg)}</span>
                  <span className="text-slate-400">=</span>
                  <strong className="text-emerald-700 font-black">{formatINR(finalRate)}/KG</strong>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* 5 Core KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs hover:shadow-md transition">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Today&apos;s Total Sales
            </span>
            <div className="p-2 rounded-xl bg-red-50 text-red-600">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-xl sm:text-2xl font-black text-[#0b192c]">
              {formatINR(summary.todaySales, 0)}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              All-time: <strong className="text-slate-700">{formatINR(summary.totalSales, 0)}</strong>
            </div>
          </div>
        </div>

        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs hover:shadow-md transition">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Today&apos;s Total Orders
            </span>
            <div className="p-2 rounded-xl bg-blue-50 text-blue-700">
              <ShoppingBag className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-xl sm:text-2xl font-black text-[#0b192c]">
              {summary.todayOrders}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              Today received: <strong className="text-emerald-700">{formatINR(summary.todayReceived, 0)}</strong>
            </div>
          </div>
        </div>

        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs hover:shadow-md transition">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Total Bills
            </span>
            <div className="p-2 rounded-xl bg-slate-100 text-[#0b192c]">
              <Receipt className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-xl sm:text-2xl font-black text-[#0b192c]">
              {summary.totalBills}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              {summary.totalKgSold.toFixed(1)} KG billed
            </div>
          </div>
        </div>

        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs hover:shadow-md transition">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Total Amount Received
            </span>
            <div className="p-2 rounded-xl bg-emerald-50 text-emerald-600">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-xl sm:text-2xl font-black text-emerald-700">
              {formatINR(summary.totalAmountReceived, 0)}
            </div>
            <div className="text-[11px] text-emerald-700 font-semibold mt-1">
              Confirmed payments
            </div>
          </div>
        </div>

        <div className="col-span-2 lg:col-span-1 bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs hover:shadow-md transition">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Outstanding Amount
            </span>
            <div className="p-2 rounded-xl bg-amber-50 text-amber-600">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-xl sm:text-2xl font-black text-red-600">
              {formatINR(summary.totalPendingPayments, 0)}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              {summary.totalAdvanceCredit > 0
                ? `Adv. credit: ${formatINR(summary.totalAdvanceCredit, 0)}`
                : 'Hotel receivables due'}
            </div>
          </div>
        </div>
      </div>

      {/* Real-Time Hotel Order Requests (Notify Owner & Adjust Final Quantities) */}
      <OwnerOrderRequestsSection orders={orders} onRefresh={onRefresh} />

      {/* Real-Time Pending Hotel Payment Approvals on Owner Dashboard */}
      {summary.pendingPayments.length > 0 && (
        <PendingApprovalsSection
          compact
          pendingPayments={summary.pendingPayments}
          onReviewPayment={onReviewPayment}
          onViewReceipt={setPreviewPayment}
        />
      )}

      {/* Main Grid: Recent Hotel Orders & Hotel Balances */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <h3 className="font-bold text-[#0b192c] text-base">Recent Hotel Orders</h3>
              <p className="text-xs text-slate-500">Latest chicken orders, custom discounts &amp; billing totals</p>
            </div>
            <button
              type="button"
              onClick={onViewAllBills}
              className="text-xs font-bold text-red-600 hover:text-red-700 inline-flex items-center gap-1"
            >
              <span>All Bill History</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Mobile Cards for Recent Orders */}
          <div className="md:hidden space-y-2.5">
            {summary.recentOrders.map((b) => (
              <div key={`mob-${b.id}`} className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono text-xs font-black text-[#0b192c]">{b.billNo}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span className="inline-block px-2 py-0.5 rounded-md bg-blue-50 text-blue-900 border border-blue-200/80 text-[11px] font-bold">
                        {formatDateIN(b.date)}
                      </span>
                      <span className="text-[11px] text-slate-500 font-medium">• {b.totalQuantityKg.toFixed(1)} KG</span>
                    </div>
                    <div className="text-sm font-bold text-slate-900 truncate mt-0.5">{b.hotelName}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onViewBill(b)}
                    className="px-3 py-1.5 rounded-xl bg-[#0b192c] text-white text-xs font-bold inline-flex items-center gap-1 shrink-0"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>View</span>
                  </button>
                </div>
                <div className="flex items-center justify-between text-xs pt-1.5 border-t border-slate-200/70">
                  <span className="text-emerald-700 font-semibold">Disc: -{formatINR(b.totalDiscountAmount, 0)}</span>
                  <span className="font-black text-[#0b192c]">Payable: {formatINR(b.finalPayableAmount, 0)}</span>
                  <span className="font-bold text-red-600">Bal: {formatINR(b.remainingBalance, 0)}</span>
                </div>
              </div>
            ))}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-slate-400 uppercase font-bold">
                  <th className="pb-2.5">Bill No</th>
                  <th className="pb-2.5">Hotel</th>
                  <th className="pb-2.5 text-right">KG</th>
                  <th className="pb-2.5 text-right">Discount</th>
                  <th className="pb-2.5 text-right">Payable</th>
                  <th className="pb-2.5 text-right">Balance</th>
                  <th className="pb-2.5 text-right">Invoice</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {summary.recentOrders.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50">
                    <td className="py-2.5 font-mono font-bold text-[#0b192c] whitespace-nowrap">
                      {b.billNo}
                      <div className="mt-0.5">
                        <span className="inline-block px-2 py-0.5 rounded-md bg-blue-50 text-blue-900 border border-blue-200/80 font-sans text-[11px] font-bold">
                          {formatDateIN(b.date)}
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 font-bold text-slate-800">{b.hotelName}</td>
                    <td className="py-2.5 text-right font-semibold">{b.totalQuantityKg.toFixed(1)}</td>
                    <td className="py-2.5 text-right text-emerald-700 font-semibold whitespace-nowrap">
                      -{formatINR(b.totalDiscountAmount, 0)}
                    </td>
                    <td className="py-2.5 text-right font-black text-[#0b192c] whitespace-nowrap">
                      {formatINR(b.finalPayableAmount, 0)}
                    </td>
                    <td className="py-2.5 text-right font-bold text-red-600 whitespace-nowrap">
                      {formatINR(b.remainingBalance, 0)}
                    </td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => onViewBill(b)}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-[#0b192c] hover:text-white text-[#0b192c] font-bold transition inline-flex items-center gap-1"
                      >
                        <Eye className="w-3 h-3" />
                        <span>View</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Hotel Discounts & Pending Summary */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <h3 className="font-bold text-[#0b192c] text-base">Hotels &amp; Balances</h3>
              <p className="text-xs text-slate-500">Customized discount &amp; due per hotel</p>
            </div>
            <button
              type="button"
              onClick={onViewHotels}
              className="text-xs font-bold text-red-600 hover:text-red-700 inline-flex items-center gap-1"
            >
              <span>Manage</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-2.5">
            {summary.hotelBalances.map((hb) => (
              <div
                key={hb.hotelId}
                className="p-3 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#0b192c] truncate">{hb.hotelName}</div>
                  <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                    <span className="inline-flex items-center gap-0.5 text-red-700 font-bold">
                      <Tag className="w-3 h-3" />
                      ₹{hb.defaultDiscountPerKg}/KG
                    </span>
                    <span>•</span>
                    <span>{hb.totalBills} bills</span>
                    {hb.openingBalance > 0 && (
                      <>
                        <span>•</span>
                        <span className="text-amber-700 font-semibold">
                          Opening: {formatINR(hb.openingBalance, 0)}
                        </span>
                      </>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <div className="text-right">
                    {hb.advanceCredit > 0 ? (
                      <>
                        <div className="text-sm font-black text-emerald-700">
                          +{formatINR(hb.advanceCredit, 0)}
                        </div>
                        <div className="text-[10px] uppercase font-bold text-emerald-600">
                          Adv Credit
                        </div>
                      </>
                    ) : (
                      <>
                        <div className={`text-sm font-black ${hb.outstandingBalance > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                          {formatINR(hb.outstandingBalance, 0)}
                        </div>
                        <div className="text-[10px] uppercase font-bold text-slate-400">
                          {hb.outstandingBalance > 0 ? 'Outstanding' : 'Current Balance'}
                        </div>
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setWhatsappHotelId(hb.hotelId)
                      setWhatsappOpen(true)
                    }}
                    title={`Share ${hb.hotelName} summary on WhatsApp`}
                    className="p-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 transition"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Rate History Modal */}
      {historyOpen && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-lg w-full p-6 space-y-4 my-auto max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-black text-[#0b192c] text-lg flex items-center gap-2">
                <History className="w-5 h-5 text-red-600" />
                Today Paper Rate History
              </h3>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-500">
              All historical rate updates with exact timestamps. Old invoices preserve their original rates permanently.
            </p>

            <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden text-xs">
              {rateHistory.map((item) => (
                <div key={item.id} className="p-3 flex items-center justify-between bg-white hover:bg-slate-50">
                  <div>
                    <div className="font-bold text-[#0b192c]">
                      {formatINR(item.ratePerKg)} / KG
                      {item.previousRatePerKg !== null && (
                        <span className="text-[11px] font-normal text-slate-400 ml-2">
                          (from {formatINR(item.previousRatePerKg)})
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Updated by {item.updatedByName}
                    </div>
                  </div>
                  <div className="text-right font-mono text-[11px] text-slate-600 font-semibold">
                    {formatDateTimeIST(item.updatedAt)}
                  </div>
                </div>
              ))}
              {rateHistory.length === 0 && (
                <div className="p-6 text-center text-slate-400">No rate changes recorded yet.</div>
              )}
            </div>
          </div>
        </div>
      )}

      {previewPayment && (
        <ReceiptPreviewModal
          payment={previewPayment}
          onClose={() => setPreviewPayment(null)}
        />
      )}

      {whatsappOpen && (
        <WhatsAppShareModal
          shopName={activeShopName}
          hotels={summary.hotelBalances}
          initialHotelId={whatsappHotelId}
          onClose={() => setWhatsappOpen(false)}
        />
      )}
    </div>
  )
}
