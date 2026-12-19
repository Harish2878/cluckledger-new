'use client'

import React, { useState } from 'react'
import {
  Building2,
  Plus,
  Search,
  Phone,
  MapPin,
  User,
  Edit2,
  Trash2,
  FilePlus,
  Eye,
  X,
  AlertCircle,
  Tag,
  Receipt,
  History,
  WalletCards,
} from 'lucide-react'
import { Bill, Hotel, OpeningBalanceHistoryItem, PaymentRecord } from '@/types'
import { formatDateTimeIST, formatINR } from '@/lib/calculations'

interface HotelsViewProps {
  hotels: Hotel[]
  bills: Bill[]
  payments: PaymentRecord[]
  onRefresh: () => void
  onCreateBillForHotel: (hotel: Hotel) => void
  onViewInvoice: (bill: Bill) => void
}

export default function HotelsView({
  hotels,
  bills,
  payments,
  onRefresh,
  onCreateBillForHotel,
  onViewInvoice,
}: HotelsViewProps) {
  const [searchTerm, setSearchTerm] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [editingHotel, setEditingHotel] = useState<Hotel | null>(null)
  const [viewingHotel, setViewingHotel] = useState<Hotel | null>(null)

  // Form State
  const [name, setName] = useState('')
  const [ownerName, setOwnerName] = useState('')
  const [mobile, setMobile] = useState('')
  const [address, setAddress] = useState('')
  const [defaultDiscountPerKg, setDefaultDiscountPerKg] = useState<string>('40')
  const [openingBalance, setOpeningBalance] = useState<string>('0')
  const [openingBalanceNote, setOpeningBalanceNote] = useState<string>('')
  const [portalUsername, setPortalUsername] = useState('')
  const [portalPassword, setPortalPassword] = useState('')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  // Opening Balance Edit & Audit History Modal State
  const [obHotel, setObHotel] = useState<Hotel | null>(null)
  const [obAmount, setObAmount] = useState('0')
  const [obNote, setObNote] = useState('')
  const [obHistory, setObHistory] = useState<OpeningBalanceHistoryItem[]>([])
  const [obLoading, setObLoading] = useState(false)
  const [obSaving, setObSaving] = useState(false)
  const [obError, setObError] = useState('')

  const openCreateModal = () => {
    setEditingHotel(null)
    setName('')
    setOwnerName('')
    setMobile('')
    setAddress('')
    setDefaultDiscountPerKg('0')
    setOpeningBalance('0')
    setOpeningBalanceNote('')
    setPortalUsername('')
    setPortalPassword('')
    setNotes('')
    setError('')
    setFormOpen(true)
  }

  const openEditModal = (h: Hotel) => {
    setEditingHotel(h)
    setName(h.name)
    setOwnerName(h.ownerName || '')
    setMobile(h.mobile)
    setAddress(h.address || '')
    setDefaultDiscountPerKg(String(h.defaultDiscountPerKg ?? 0))
    setOpeningBalance(String(h.openingBalance ?? 0))
    setOpeningBalanceNote('')
    setPortalUsername(h.portalUsername || '')
    setPortalPassword('')
    setNotes(h.notes || '')
    setError('')
    setFormOpen(true)
  }

  const openOpeningBalanceModal = async (h: Hotel) => {
    setObHotel(h)
    setObAmount(String(h.openingBalance ?? 0))
    setObNote('')
    setObError('')
    setObHistory([])
    setObLoading(true)
    try {
      const res = await fetch(`/api/hotels/${h.id}/opening-balance`)
      const data = await res.json()
      if (res.ok && data.success) {
        setObHistory(Array.isArray(data.history) ? data.history : [])
      }
    } catch {
      // Ignore fetch error; empty list fallback
    } finally {
      setObLoading(false)
    }
  }

  const handleSaveOpeningBalance = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!obHotel) return
    setObError('')
    const amt = parseFloat(obAmount)
    if (isNaN(amt) || amt < 0) {
      setObError('Opening balance must be 0 or greater.')
      return
    }
    setObSaving(true)
    try {
      const res = await fetch(`/api/hotels/${obHotel.id}/opening-balance`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          openingBalance: amt,
          note: obNote.trim() || 'Opening balance updated by Shop Owner',
        }),
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Could not update opening balance')
      }
      if (data.hotel) setObHotel(data.hotel)
      if (Array.isArray(data.history)) setObHistory(data.history)
      setObNote('')
      onRefresh()
    } catch (err: any) {
      setObError(err.message || 'Failed to update opening balance')
    } finally {
      setObSaving(false)
    }
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    const discVal = parseFloat(defaultDiscountPerKg)
    if (isNaN(discVal) || discVal < 0) {
      setError('Default discount per KG must be 0 or greater.')
      return
    }
    const openingVal = openingBalance.trim() === '' ? 0 : parseFloat(openingBalance)
    if (isNaN(openingVal) || openingVal < 0) {
      setError('Opening balance must be 0 or greater.')
      return
    }

    setSaving(true)
    try {
      const url = editingHotel ? `/api/hotels/${editingHotel.id}` : '/api/hotels'
      const method = editingHotel ? 'PUT' : 'POST'
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          ownerName: ownerName.trim(),
          mobile: mobile.trim(),
          address: address.trim(),
          defaultDiscountPerKg: discVal,
          openingBalance: openingVal,
          openingBalanceNote: openingBalanceNote.trim() || undefined,
          portalUsername: portalUsername.trim() || undefined,
          portalPassword: portalPassword.trim() || undefined,
          notes: notes.trim() || undefined,
        }),
      })
      const data = await res.json()
      if (!res.ok || !data.success) throw new Error(data.error || 'Could not save hotel')
      setFormOpen(false)
      onRefresh()
    } catch (err: any) {
      setError(err.message || 'Error saving hotel')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (h: Hotel) => {
    if (!confirm(`Delete "${h.name}"? Existing historical bills and invoices will still be preserved in Bill History.`)) {
      return
    }
    try {
      const res = await fetch(`/api/hotels/${h.id}`, { method: 'DELETE' })
      const data = await res.json()
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to delete hotel')
      if (viewingHotel?.id === h.id) setViewingHotel(null)
      onRefresh()
    } catch (err: any) {
      alert(err.message || 'Failed to delete hotel')
    }
  }

  const filtered = hotels.filter((h) => {
    const q = searchTerm.trim().toLowerCase()
    if (!q) return true
    return (
      h.name.toLowerCase().includes(q) ||
      h.ownerName.toLowerCase().includes(q) ||
      h.mobile.includes(q) ||
      h.address.toLowerCase().includes(q)
    )
  })

  const viewingHotelBills = viewingHotel ? bills.filter((b) => b.hotelId === viewingHotel.id) : []
  const viewingHotelPayments = viewingHotel ? payments.filter((p) => p.hotelId === viewingHotel.id) : []

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-black text-[#0b192c] tracking-tight flex items-center gap-2">
            <Building2 className="w-6 h-6 text-red-600" />
            Hotel Management &amp; Custom Discounts
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Configure separate per-KG chicken discounts, contact info &amp; monitor outstanding dues for each hotel
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="self-start sm:self-auto px-4 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl font-bold text-xs sm:text-sm shadow-sm shadow-red-600/20 flex items-center gap-2 transition active:scale-[0.98]"
        >
          <Plus className="w-4 h-4" />
          <span>Add New Hotel</span>
        </button>
      </div>

      {/* Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative max-w-md w-full">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search hotels by name, owner or phone..."
            className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0b192c] shadow-xs"
          />
        </div>
        <div className="text-xs font-semibold text-slate-500">
          Showing <strong className="text-[#0b192c]">{filtered.length}</strong> of {hotels.length} hotels
        </div>
      </div>

      {/* Hotels Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 sm:gap-5">
        {filtered.map((h) => (
          <div
            key={h.id}
            className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs hover:shadow-md transition flex flex-col justify-between space-y-4"
          >
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-bold text-[#0b192c] text-base leading-snug">{h.name}</h3>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200 text-xs font-extrabold">
                      <Tag className="w-3 h-3" />
                      <span>Discount: ₹{h.defaultDiscountPerKg}/KG</span>
                    </div>
                    {h.portalUsername && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-slate-100 text-[#0b192c] border border-slate-200 text-[10px] font-mono font-bold">
                        Login: {h.portalUsername}
                      </span>
                    )}
                    {h.openingBalance > 0 && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                        Opening: {formatINR(h.openingBalance, 0)}
                      </span>
                    )}
                  </div>
                </div>

                <div className="text-right shrink-0">
                  {h.advanceCredit > 0 ? (
                    <>
                      <div className="text-sm font-black text-emerald-700">
                        +{formatINR(h.advanceCredit, 0)}
                      </div>
                      <div className="text-[10px] font-bold uppercase text-emerald-600">
                        Adv Credit
                      </div>
                    </>
                  ) : (
                    <>
                      <div
                        className={`text-sm font-black ${
                          h.outstandingBalance > 0 ? 'text-red-600' : 'text-emerald-700'
                        }`}
                      >
                        {h.outstandingBalance > 0 ? formatINR(h.outstandingBalance, 0) : '₹0'}
                      </div>
                      <div className="text-[10px] font-bold uppercase text-slate-400">
                        {h.outstandingBalance > 0 ? 'Outstanding' : 'Balance'}
                      </div>
                    </>
                  )}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1.5 text-xs text-slate-600">
                <div className="flex items-center gap-2">
                  <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="font-semibold text-slate-800">{h.ownerName || 'Owner not specified'}</span>
                </div>
                <div className="flex items-center gap-2">
                  <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="font-mono font-semibold text-slate-800">{h.mobile}</span>
                </div>
                {h.address && (
                  <div className="flex items-start gap-2">
                    <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                    <span className="line-clamp-2 text-slate-500">{h.address}</span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2 text-center bg-[#0b192c]/[0.03] rounded-xl p-2 text-[11px]">
                <div>
                  <span className="text-slate-400 block">Bills</span>
                  <strong className="text-[#0b192c]">{h.totalBills}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block">Sales</span>
                  <strong className="text-[#0b192c]">{formatINR(h.totalSales, 0)}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block">Disc Given</span>
                  <strong className="text-emerald-700">{formatINR(h.totalDiscountGiven, 0)}</strong>
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onCreateBillForHotel(h)}
                className="px-3.5 py-2 sm:py-1.5 rounded-xl bg-[#0b192c] hover:bg-[#132f57] text-white text-xs font-bold transition inline-flex items-center gap-1.5"
              >
                <FilePlus className="w-3.5 h-3.5 text-red-400" />
                <span>Create Bill</span>
              </button>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => openOpeningBalanceModal(h)}
                  className="p-2.5 sm:p-1.5 rounded-lg text-slate-500 hover:text-amber-700 hover:bg-amber-50 transition"
                  title="Opening Balance & Audit History"
                >
                  <History className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewingHotel(h)}
                  className="p-2.5 sm:p-1.5 rounded-lg text-slate-500 hover:text-[#0b192c] hover:bg-slate-100 transition"
                  title="View Hotel Information"
                >
                  <Eye className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => openEditModal(h)}
                  className="p-2.5 sm:p-1.5 rounded-lg text-slate-500 hover:text-blue-700 hover:bg-blue-50 transition"
                  title="Edit Hotel & Discount"
                >
                  <Edit2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(h)}
                  className="p-2.5 sm:p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition"
                  title="Delete Hotel"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        ))}

        {filtered.length === 0 && (
          <div className="col-span-full py-12 text-center bg-white rounded-2xl border border-slate-200 text-slate-400 space-y-2">
            <Building2 className="w-8 h-8 mx-auto text-slate-300" />
            <p className="text-xs font-medium">No hotels found matching "{searchTerm}".</p>
          </div>
        )}
      </div>

      {/* Add / Edit Hotel Modal */}
      {formOpen && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-lg w-full p-6 space-y-4 my-auto max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-black text-[#0b192c] text-lg flex items-center gap-2">
                <Building2 className="w-5 h-5 text-red-600" />
                {editingHotel ? 'Edit Hotel & Discount Setting' : 'Add New Hotel Customer'}
              </h3>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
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

            <form onSubmit={handleSave} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Hotel Name *
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Novotel Hotel & Convention"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#0b192c] font-semibold text-slate-900"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Owner Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder="e.g. Mr. Ravi Verma"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#0b192c] font-medium text-slate-900"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Mobile Number *
                  </label>
                  <input
                    type="tel"
                    required
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    placeholder="e.g. 9848012345"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#0b192c] font-mono font-semibold text-slate-900"
                  />
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-red-50/70 border border-red-200 space-y-1.5">
                <label className="block font-black text-red-700 uppercase tracking-wider">
                  Default Discount Per KG (₹ / KG) *
                </label>
                <div className="flex items-center gap-3">
                  <div className="relative flex-1">
                    <span className="absolute left-3 top-2.5 font-black text-red-600">₹</span>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      required
                      value={defaultDiscountPerKg}
                      onChange={(e) => setDefaultDiscountPerKg(e.target.value)}
                      placeholder="40"
                      className="w-full pl-7 pr-14 py-2 bg-white rounded-xl border border-red-300 focus:outline-none focus:ring-2 focus:ring-red-600 font-black text-base text-[#0b192c]"
                    />
                    <span className="absolute right-3 top-2.5 text-[11px] font-bold text-slate-500">
                      per KG
                    </span>
                  </div>
                </div>
                <p className="text-[11px] text-slate-600">
                  Example: If chicken rate is ₹280/KG and this hotel&apos;s discount is ₹{defaultDiscountPerKg || 0}/KG, final billed rate becomes ₹{Math.max(0, 280 - (parseFloat(defaultDiscountPerKg) || 0))}/KG automatically.
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-2">
                <label className="block font-black text-amber-900 uppercase tracking-wider">
                  Previous / Opening Balance (₹)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 font-black text-amber-700">₹</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={openingBalance}
                    onChange={(e) => setOpeningBalance(e.target.value)}
                    placeholder="0"
                    className="w-full pl-7 pr-4 py-2 bg-white rounded-xl border border-amber-300 focus:outline-none focus:ring-2 focus:ring-amber-600 font-black text-base text-[#0b192c]"
                  />
                </div>
                {editingHotel && parseFloat(openingBalance || '0') !== (editingHotel.openingBalance ?? 0) && (
                  <input
                    type="text"
                    value={openingBalanceNote}
                    onChange={(e) => setOpeningBalanceNote(e.target.value)}
                    placeholder="Reason for opening balance change (recorded in audit log)"
                    className="w-full px-3 py-2 bg-white rounded-xl border border-amber-300 focus:outline-none focus:ring-2 focus:ring-amber-600 text-xs font-medium text-slate-800"
                  />
                )}
                <p className="text-[11px] text-amber-900/80">
                  Defaults to ₹0 for new hotels. Outstanding Balance = Opening Balance + New Bills - Approved Payments.
                </p>
              </div>

              <div>
                <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Address
                </label>
                <textarea
                  rows={2}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Full hotel address & delivery dock details"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#0b192c] font-medium text-slate-900"
                />
              </div>

              {/* Hotel Login Credentials Section */}
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="text-[11px] font-black text-[#0b192c] uppercase tracking-wider">
                  Hotel Portal Login Account (Optional)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-600 mb-1">Portal Username</label>
                    <input
                      type="text"
                      value={portalUsername}
                      onChange={(e) => setPortalUsername(e.target.value)}
                      placeholder="e.g. novotel"
                      className="w-full px-3 py-2 bg-white rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#0b192c] font-mono font-semibold text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-600 mb-1">
                      {editingHotel?.portalUsername ? 'New Password (leave blank to keep)' : 'Portal Password'}
                    </label>
                    <input
                      type="password"
                      value={portalPassword}
                      onChange={(e) => setPortalPassword(e.target.value)}
                      placeholder={editingHotel?.portalUsername ? '••••••••' : 'Min 6 chars'}
                      className="w-full px-3 py-2 bg-white rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#0b192c] font-medium text-slate-900"
                    />
                  </div>
                </div>
                <p className="text-[10px] text-slate-500">
                  Allows this hotel to sign in at the common login page to view their own bills, discounts &amp; download invoices.
                </p>
              </div>

              <div>
                <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Notes (Optional)
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Preferred timing, weekly settlement cycle, etc."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#0b192c] font-medium text-slate-900"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 rounded-xl bg-[#0b192c] hover:bg-[#132f57] text-white font-bold shadow-md disabled:opacity-50"
                >
                  {saving ? 'Saving...' : editingHotel ? 'Save Changes' : 'Create Hotel'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* View Hotel Information Modal */}
      {viewingHotel && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 z-50 overflow-y-auto">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-2xl w-full p-5 sm:p-6 space-y-5 my-auto max-h-[92vh] overflow-y-auto">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-black text-[#0b192c] text-xl">{viewingHotel.name}</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Owner: {viewingHotel.ownerName || 'N/A'} • Mobile: {viewingHotel.mobile}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewingHotel(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
              <div className="p-3 rounded-2xl bg-red-50 border border-red-200">
                <span className="text-red-600 font-bold block">Default Discount</span>
                <strong className="text-lg font-black text-red-700">₹{viewingHotel.defaultDiscountPerKg}/KG</strong>
              </div>
              <div className="p-3 rounded-2xl bg-amber-50/70 border border-amber-200">
                <span className="text-amber-800 font-bold block">Opening Bal</span>
                <strong className="text-lg font-black text-amber-900">{formatINR(viewingHotel.openingBalance, 0)}</strong>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                <span className="text-slate-500 font-bold block">Total Sales</span>
                <strong className="text-lg font-black text-[#0b192c]">{formatINR(viewingHotel.totalSales, 0)}</strong>
              </div>
              <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200">
                <span className="text-emerald-700 font-bold block">Total Paid</span>
                <strong className="text-lg font-black text-emerald-700">{formatINR(viewingHotel.totalPaid, 0)}</strong>
              </div>
              <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200">
                <span className="text-amber-700 font-bold block">
                  {viewingHotel.advanceCredit > 0 ? 'Advance Credit' : 'Outstanding Balance'}
                </span>
                <strong className={`text-lg font-black ${viewingHotel.advanceCredit > 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                  {viewingHotel.advanceCredit > 0
                    ? `+${formatINR(viewingHotel.advanceCredit, 0)}`
                    : formatINR(viewingHotel.outstandingBalance, 0)}
                </strong>
              </div>
            </div>

            {viewingHotel.address && (
              <div className="text-xs text-slate-600 bg-slate-50 p-3 rounded-xl border border-slate-100">
                <strong className="text-[#0b192c]">Address:</strong> {viewingHotel.address}
                {viewingHotel.notes && <div className="mt-1 italic text-slate-500">Note: {viewingHotel.notes}</div>}
              </div>
            )}

            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Receipt className="w-3.5 h-3.5 text-red-600" />
                Recent Bills ({viewingHotelBills.length})
              </h4>
              {viewingHotelBills.length === 0 ? (
                <p className="text-xs text-slate-400 py-3">No bills created for this hotel yet.</p>
              ) : (
                <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100 text-xs">
                  {viewingHotelBills.map((b) => (
                    <div key={b.id} className="p-2.5 flex items-center justify-between hover:bg-slate-50">
                      <div>
                        <span className="font-mono font-bold text-[#0b192c]">{b.billNo}</span>
                        <span className="text-slate-400 ml-2">{b.date}</span>
                        <span className="block text-[11px] text-slate-500">
                          {b.totalQuantityKg} KG • Disc Saved: {formatINR(b.totalDiscountAmount, 0)}
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="text-right">
                          <span className="font-bold text-[#0b192c] block">{formatINR(b.finalPayableAmount)}</span>
                          <span className="text-[11px] font-semibold text-slate-500">
                            {b.amountPaid > 0 ? `Adv Paid: ${formatINR(b.amountPaid)}` : `Bal: ${formatINR(b.remainingBalance)}`}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setViewingHotel(null)
                            onViewInvoice(b)
                          }}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-[#0b192c] hover:text-white font-bold transition"
                        >
                          Invoice
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="text-[11px] text-slate-400">
              Total payment entries recorded: {viewingHotelPayments.length}
            </div>
          </div>
        </div>
      )}
      {/* Opening Balance Edit & Audit History Modal */}
      {obHotel && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-lg w-full p-6 space-y-4 my-auto max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-black text-[#0b192c] text-lg flex items-center gap-2">
                  <WalletCards className="w-5 h-5 text-amber-600" />
                  Opening Balance &amp; Audit History
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">{obHotel.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setObHotel(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 grid grid-cols-3 gap-2 text-center text-xs">
              <div>
                <span className="text-slate-500 block">Opening</span>
                <strong className="text-amber-800 font-black">{formatINR(obHotel.openingBalance)}</strong>
              </div>
              <div>
                <span className="text-slate-500 block">+ New Bills</span>
                <strong className="text-[#0b192c] font-black">{formatINR(obHotel.totalSales)}</strong>
              </div>
              <div>
                <span className="text-slate-500 block">- Approved Paid</span>
                <strong className="text-emerald-700 font-black">{formatINR(obHotel.totalPaid)}</strong>
              </div>
            </div>

            {obError && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl flex items-center gap-2 font-semibold">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{obError}</span>
              </div>
            )}

            <form onSubmit={handleSaveOpeningBalance} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Updated Opening Balance (₹)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={obAmount}
                  onChange={(e) => setObAmount(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#0b192c] font-black text-base text-[#0b192c]"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Audit Note / Reason
                </label>
                <input
                  type="text"
                  value={obNote}
                  onChange={(e) => setObNote(e.target.value)}
                  placeholder="e.g. Verified old ledger balance before software launch"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#0b192c] font-medium text-slate-900"
                />
              </div>
              <button
                type="submit"
                disabled={obSaving}
                className="w-full py-2.5 rounded-xl bg-[#0b192c] hover:bg-[#132f57] text-white font-bold shadow-sm disabled:opacity-50"
              >
                {obSaving ? 'Updating...' : 'Update Opening Balance & Log Audit'}
              </button>
            </form>

            <div className="space-y-2 pt-2 border-t border-slate-100">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <History className="w-3.5 h-3.5 text-amber-600" />
                Audit History ({obHistory.length})
              </div>
              {obLoading ? (
                <p className="text-xs text-slate-400 py-3">Loading audit history...</p>
              ) : obHistory.length === 0 ? (
                <p className="text-xs text-slate-400 py-3">No opening balance changes recorded yet.</p>
              ) : (
                <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-2xl text-xs">
                  {obHistory.map((item) => (
                    <div key={item.id} className="p-3 flex items-center justify-between gap-2 bg-white">
                      <div className="min-w-0">
                        <div className="font-bold text-[#0b192c]">
                          {formatINR(item.previousBalance)} → {formatINR(item.newBalance)}
                        </div>
                        {item.note && (
                          <div className="text-[11px] text-slate-600 mt-0.5">{item.note}</div>
                        )}
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          By {item.updatedByName} • {formatDateTimeIST(item.createdAt)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
