'use client'

import React, { useState, useEffect, useCallback } from 'react'
import LoginPage from '@/components/auth/LoginPage'
import Header from '@/components/layout/Header'
import Sidebar, { NavTab, HotelNavTab } from '@/components/layout/Sidebar'
import DashboardView from '@/components/dashboard/DashboardView'
import HotelsView from '@/components/hotels/HotelsView'
import CreateBillView from '@/components/billing/CreateBillView'
import BillHistoryView from '@/components/bills/BillHistoryView'
import PaymentsView from '@/components/payments/PaymentsView'
import ReportsView from '@/components/reports/ReportsView'
import HotelPortalView from '@/components/portal/HotelPortalView'
import InvoiceModal from '@/components/billing/InvoiceModal'
import BrandFooter from '@/components/branding/BrandFooter'
import { getSafeBrowserClient, resetBrowserClient } from '@/utils/supabase/client'
import {
  DEFAULT_SHOP_ADDRESS,
  DEFAULT_SHOP_CONTACT,
  DEFAULT_SHOP_NAME,
} from '@/lib/branding'
import {
  Bill,
  DailyRateHistoryItem,
  DailyRateInfo,
  DashboardSummary,
  Hotel,
  HotelPortalSummary,
  OrderRequest,
  PaymentRecord,
  User,
} from '@/types'
import { Settings, X, AlertCircle, CheckCircle2, Printer } from 'lucide-react'

export default function App() {
  const [user, setUser] = useState<User | null>(null)
  const [authChecked, setAuthChecked] = useState(false)
  const [currentTab, setCurrentTab] = useState<NavTab>('dashboard')
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  // Shared / Role-scoped State
  const [summary, setSummary] = useState<DashboardSummary | null>(null)
  const [hotelSummary, setHotelSummary] = useState<HotelPortalSummary | null>(null)
  const [dailyRate, setDailyRate] = useState<DailyRateInfo | null>(null)
  const [rateHistory, setRateHistory] = useState<DailyRateHistoryItem[]>([])
  const [hotels, setHotels] = useState<Hotel[]>([])
  const [bills, setBills] = useState<Bill[]>([])
  const [payments, setPayments] = useState<PaymentRecord[]>([])
  const [orders, setOrders] = useState<OrderRequest[]>([])
  const [serverClockOffsetMs, setServerClockOffsetMs] = useState(0)
  const [itemSuggestions, setItemSuggestions] = useState<string[]>([])
  const [loading, setLoading] = useState(false)

  // Modals & Shortcuts
  const [activeInvoiceBill, setActiveInvoiceBill] = useState<Bill | null>(null)
  const [autoPrintInvoice, setAutoPrintInvoice] = useState(false)
  const [billCreatedNotice, setBillCreatedNotice] = useState<Bill | null>(null)
  const [preSelectedHotel, setPreSelectedHotel] = useState<Hotel | null>(null)
  const [billFormKey, setBillFormKey] = useState(0)

  const openCreateBillScreen = (hotel: Hotel | null = null) => {
    setBillCreatedNotice(null)
    setPreSelectedHotel(hotel)
    setBillFormKey((k) => k + 1)
    setCurrentTab('create-bill')
  }

  // Always reset viewport scroll cleanly when switching navigation tabs
  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }, [currentTab])

  // Owner Shop Settings Modal
  const [shopModalOpen, setShopModalOpen] = useState(false)
  const [shopName, setShopName] = useState('')
  const [shopContact, setShopContact] = useState('')
  const [shopAddress, setShopAddress] = useState('')
  const [savingShop, setSavingShop] = useState(false)
  const [shopError, setShopError] = useState('')

  // 1. Verify HttpOnly session cookie on startup
  useEffect(() => {
    let active = true
    fetch('/api/auth/session')
      .then((res) => res.json())
      .then((data) => {
        if (!active) return
        if (data.authenticated && data.user) {
          const u = data.user as User
          setUser(u)
          setCurrentTab(u.role === 'hotel' ? 'hotel-dashboard' : 'dashboard')
        } else {
          setUser(null)
        }
      })
      .catch(() => {
        if (active) setUser(null)
      })
      .finally(() => {
        if (active) setAuthChecked(true)
      })
    return () => {
      active = false
    }
  }, [])

  // 2. Load strictly role-appropriate data from server
  const fetchAllData = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!user) return
      if (!opts?.silent) setLoading(true)
      try {
        const [dashRes, hotelsRes, billsRes, payRes, rateRes, settingsRes, ordersRes] = await Promise.all([
          fetch('/api/dashboard'),
          fetch('/api/hotels'),
          fetch('/api/bills'),
          fetch('/api/payments'),
          fetch('/api/rate'),
          fetch('/api/settings'),
          fetch('/api/orders'),
        ])

        if (dashRes.status === 401) {
          setUser(null)
          return
        }

        const [dashData, hotelsData, billsData, payData, rateData, settingsData, ordersData] = await Promise.all([
          dashRes.json(),
          hotelsRes.json(),
          billsRes.json(),
          payRes.json(),
          rateRes.json(),
          settingsRes.json(),
          ordersRes.json(),
        ])

        if (settingsData.success && settingsData.shop) {
          setUser((prev) =>
            prev &&
            (prev.shopName !== settingsData.shop.shopName ||
              prev.shopContact !== settingsData.shop.shopContact ||
              prev.shopAddress !== settingsData.shop.shopAddress)
              ? {
                  ...prev,
                  shopName: settingsData.shop.shopName,
                  shopContact: settingsData.shop.shopContact,
                  shopAddress: settingsData.shop.shopAddress,
                }
              : prev
          )
        }

        if (dashData.success) {
          if (dashData.role === 'hotel' && dashData.hotelSummary) {
            setHotelSummary(dashData.hotelSummary)
            setSummary(null)
          } else if (dashData.summary) {
            setSummary(dashData.summary)
            setHotelSummary(null)
            if (Array.isArray(dashData.itemSuggestions)) {
              setItemSuggestions(dashData.itemSuggestions)
            }
          }
        }
        if (rateData.success && rateData.rate) {
          setDailyRate(rateData.rate)
          if (Array.isArray(rateData.history)) {
            setRateHistory(rateData.history)
          }
        }
        if (hotelsData.success) setHotels(hotelsData.hotels)
        if (billsData.success) setBills(billsData.bills)
        if (payData.success) setPayments(payData.payments)
        if (ordersData.success && Array.isArray(ordersData.orders)) {
          setOrders(ordersData.orders)
          if (typeof ordersData.serverNow === 'string') {
            const srvMs = new Date(ordersData.serverNow).getTime()
            if (Number.isFinite(srvMs)) {
              setServerClockOffsetMs(srvMs - Date.now())
            }
          }
        }
      } catch (err) {
        console.error('Failed to fetch data:', err)
      } finally {
        if (!opts?.silent) setLoading(false)
      }
    },
    [user]
  )

  // 3. Initial load + Supabase Realtime & Server-Sent Events (SSE) for Daily Paper Rate & Payments
  useEffect(() => {
    if (!user) return
    fetchAllData()

    let cancelled = false
    const sbClient = getSafeBrowserClient()
    let sbChannel: any = null

    if (sbClient) {
      ;(async () => {
        try {
          const { data: sessionData } = await sbClient.auth.getSession()
          if (cancelled) return
          if (sessionData?.session?.access_token) {
            sbClient.realtime.setAuth(sessionData.session.access_token)
          }

          sbChannel = sbClient
            .channel(`cluckledger_realtime_${user.id}`)
            .on(
              'postgres_changes',
              { event: '*', schema: 'public', table: 'daily_rates' },
              (payload) => {
                const row = payload.new as any
                if (row && typeof row.rate_paise !== 'undefined') {
                  setDailyRate({
                    ratePerKg: Math.round(Number(row.rate_paise)) / 100,
                    updatedAt: row.updated_at || new Date().toISOString(),
                    updatedByName: row.updated_by_name || 'Shop Owner',
                  })
                }
                fetchAllData({ silent: true })
              }
            )
            .on(
              'postgres_changes',
              { event: '*', schema: 'public', table: 'bills' },
              () => {
                fetchAllData({ silent: true })
              }
            )
            .on(
              'postgres_changes',
              { event: '*', schema: 'public', table: 'payments' },
              () => {
                fetchAllData({ silent: true })
              }
            )
            .on(
              'postgres_changes',
              { event: '*', schema: 'public', table: 'hotels' },
              () => {
                fetchAllData({ silent: true })
              }
            )
            .on(
              'postgres_changes',
              { event: '*', schema: 'public', table: 'hotel_opening_balance_history' },
              () => {
                fetchAllData({ silent: true })
              }
            )
            .on(
              'postgres_changes',
              { event: '*', schema: 'public', table: 'order_requests' },
              () => {
                fetchAllData({ silent: true })
              }
            )
            .subscribe()
        } catch (err) {
          console.warn('Supabase Realtime subscription error:', err)
        }
      })()
    }

    const es = new EventSource('/api/rate/stream')
    const onRateUpdate = (ev: MessageEvent) => {
      try {
        const nextRate = JSON.parse(ev.data) as DailyRateInfo
        if (nextRate && typeof nextRate.ratePerKg === 'number') {
          setDailyRate(nextRate)
        }
      } catch {}
    }
    const onPaymentOrBillUpdate = () => {
      fetchAllData({ silent: true })
    }
    es.addEventListener('rate', onRateUpdate)
    es.addEventListener('payment', onPaymentOrBillUpdate)

    // Fallback sync every 20s
    const interval = setInterval(() => {
      fetchAllData({ silent: true })
    }, 20000)

    return () => {
      cancelled = true
      if (sbClient && sbChannel) {
        sbClient.removeChannel(sbChannel).catch(() => {})
      }
      es.removeEventListener('rate', onRateUpdate)
      es.removeEventListener('payment', onPaymentOrBillUpdate)
      es.close()
      clearInterval(interval)
    }
  }, [user, fetchAllData])

  const handleReviewPayment = async (
    paymentId: string,
    decision: 'Approved' | 'Rejected',
    rejectionReason?: string
  ) => {
    const res = await fetch(`/api/payments/${paymentId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision, rejectionReason }),
    })
    const data = await res.json()
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to update payment status')
    }
    await fetchAllData({ silent: true })
  }

  const handleUpdateDailyRate = async (ratePerKg: number) => {
    const res = await fetch('/api/rate', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ratePerKg }),
    })
    const data = await res.json()
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Failed to update daily chicken rate')
    }
    setDailyRate(data.rate)
    if (Array.isArray(data.history)) {
      setRateHistory(data.history)
    }
  }

  const handleLoginSuccess = (loggedInUser: User) => {
    setUser(loggedInUser)
    setCurrentTab(loggedInUser.role === 'hotel' ? 'hotel-dashboard' : 'dashboard')
  }

  const handleLogout = async () => {
    if (!confirm('Are you sure you want to log out?')) return
    await fetch('/api/auth/logout', { method: 'POST' })
    try {
      await getSafeBrowserClient()?.auth.signOut()
    } catch {}
    resetBrowserClient()
    setUser(null)
    setSummary(null)
    setHotelSummary(null)
    setDailyRate(null)
    setRateHistory([])
    setHotels([])
    setBills([])
    setPayments([])
    setActiveInvoiceBill(null)
    setCurrentTab('dashboard')
  }

  const handleCreateBillForHotel = (hotel: Hotel) => {
    openCreateBillScreen(hotel)
  }

  const handleBillCreated = (newBill: Bill, autoPrint?: boolean) => {
    setBills((prev) => [newBill, ...prev.filter((b) => b.id !== newBill.id)])
    fetchAllData()
    setPreSelectedHotel(null)
    setBillCreatedNotice(newBill)
    setCurrentTab('bills')
    if (autoPrint) {
      setAutoPrintInvoice(true)
      setActiveInvoiceBill(newBill)
    }
  }

  const openShopSettings = () => {
    if (!user || user.role !== 'owner') return
    setShopName(user.shopName || DEFAULT_SHOP_NAME)
    setShopContact(user.shopContact || DEFAULT_SHOP_CONTACT)
    setShopAddress(user.shopAddress || DEFAULT_SHOP_ADDRESS)
    setShopError('')
    setShopModalOpen(true)
  }

  const saveShopProfile = async (payload: {
    shopName: string
    shopContact: string
    shopAddress: string
  }) => {
    const res = await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const data = await res.json()
    if (!res.ok || !data.success) throw new Error(data.error || 'Could not save business details')
    setUser(data.user)
  }

  const handleSaveShopSettings = async (e: React.FormEvent) => {
    e.preventDefault()
    setShopError('')
    setSavingShop(true)
    try {
      await saveShopProfile({ shopName, shopContact, shopAddress })
      setShopModalOpen(false)
    } catch (err: any) {
      setShopError(err.message || 'Update failed')
    } finally {
      setSavingShop(false)
    }
  }

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-[#021126] flex items-center justify-center text-white">
        <div className="flex items-center gap-3">
          <div className="w-5 h-5 border-2 border-red-500 border-t-transparent rounded-full animate-spin" />
          <span className="text-xs font-bold uppercase tracking-widest text-slate-300">
            Checking Session...
          </span>
        </div>
      </div>
    )
  }

  // Strictly display ONLY ONE common role-free Login Page when unauthenticated
  if (!user) {
    return <LoginPage onLoginSuccess={handleLoginSuccess} />
  }

  const pendingApprovalsCount = payments.filter((p) => p.approvalStatus === 'Pending').length
  const pendingBillsCount = pendingApprovalsCount
  const effectiveDailyRatePerKg = dailyRate?.ratePerKg ?? summary?.dailyRate?.ratePerKg ?? 0

  return (
    <div className="print-root min-h-screen bg-[#f4f7fb] flex flex-col">
      <div className={`flex-1 flex flex-col ${activeInvoiceBill ? 'no-print' : ''}`}>
        <Header
          user={user}
          onLogout={handleLogout}
          onQuickNewBill={() => openCreateBillScreen(null)}
          onOpenShopSettings={openShopSettings}
          onToggleMobileMenu={() => setMobileMenuOpen((v) => !v)}
        />

        <div className="flex-1 flex flex-col md:flex-row">
        <Sidebar
          role={user.role}
          currentTab={currentTab}
          onSelectTab={(tab) => {
            if (tab === 'create-bill') {
              openCreateBillScreen(null)
              return
            }
            setBillCreatedNotice(null)
            setCurrentTab(tab)
          }}
          pendingBillsCount={pendingBillsCount}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
        />

        <main className="flex-1 flex flex-col overflow-x-hidden">
          <div className="flex-1 pb-10">
          {user.role === 'owner' ? (
            <>
              {currentTab === 'dashboard' && (
                <DashboardView
                  user={user}
                  summary={summary}
                  dailyRate={dailyRate}
                  rateHistory={rateHistory}
                  orders={orders}
                  loading={loading}
                  onRefresh={() => fetchAllData({ silent: true })}
                  onUpdateDailyRate={handleUpdateDailyRate}
                  onSaveShopInfo={saveShopProfile}
                  onReviewPayment={handleReviewPayment}
                  onCreateBill={() => openCreateBillScreen(null)}
                  onViewBill={(b) => setActiveInvoiceBill(b)}
                  onViewAllBills={() => {
                    setBillCreatedNotice(null)
                    setCurrentTab('bills')
                  }}
                  onViewHotels={() => {
                    setBillCreatedNotice(null)
                    setCurrentTab('hotels')
                  }}
                />
              )}

              {currentTab === 'create-bill' && (
                <CreateBillView
                  key={billFormKey}
                  hotels={hotels}
                  itemSuggestions={itemSuggestions}
                  dailyRatePerKg={effectiveDailyRatePerKg}
                  preSelectedHotel={preSelectedHotel}
                  onBillCreated={handleBillCreated}
                  onCancel={() => setCurrentTab('dashboard')}
                />
              )}

              {currentTab === 'hotels' && (
                <HotelsView
                  hotels={hotels}
                  bills={bills}
                  payments={payments}
                  onRefresh={() => fetchAllData({ silent: true })}
                  onCreateBillForHotel={handleCreateBillForHotel}
                  onViewInvoice={(b) => setActiveInvoiceBill(b)}
                />
              )}

              {currentTab === 'payments' && (
                <PaymentsView
                  hotels={hotels}
                  bills={bills}
                  payments={payments}
                  onRefresh={() => fetchAllData({ silent: true })}
                  onViewInvoice={(b) => setActiveInvoiceBill(b)}
                  onReviewPayment={handleReviewPayment}
                />
              )}

              {currentTab === 'bills' && (
                <>
                  {billCreatedNotice && (
                    <div className="px-4 sm:px-6 lg:px-8 pt-6 max-w-7xl mx-auto">
                      <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex flex-wrap items-center justify-between gap-3 shadow-xs">
                        <div className="flex items-center gap-2.5 text-xs sm:text-sm font-semibold">
                          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                          <span>
                            Bill <strong className="font-mono text-[#0b192c]">{billCreatedNotice.billNo}</strong> generated for{' '}
                            <strong>{billCreatedNotice.hotelName}</strong> ({billCreatedNotice.totalQuantityKg.toFixed(2)} KG)!
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setAutoPrintInvoice(false)
                              setActiveInvoiceBill(billCreatedNotice)
                            }}
                            className="px-3 py-1.5 rounded-xl bg-[#0b192c] hover:bg-[#132f57] text-white text-xs font-bold inline-flex items-center gap-1.5"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>View / Print Invoice</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setBillCreatedNotice(null)}
                            className="p-1 text-emerald-700 hover:text-emerald-950 rounded-lg"
                            aria-label="Dismiss notification"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                  <BillHistoryView
                    bills={bills}
                    onViewInvoice={(b) => {
                      setAutoPrintInvoice(false)
                      setActiveInvoiceBill(b)
                    }}
                    onRefresh={() => fetchAllData({ silent: true })}
                    onOpenCreateBill={() => openCreateBillScreen(null)}
                  />
                </>
              )}

              {currentTab === 'reports' && <ReportsView user={user} />}
            </>
          ) : (
            <HotelPortalView
              user={user}
              activeTab={
                (['hotel-dashboard', 'hotel-bills', 'hotel-payments'].includes(currentTab)
                  ? currentTab
                  : 'hotel-dashboard') as HotelNavTab
              }
              hotelSummary={hotelSummary}
              dailyRate={dailyRate}
              bills={bills}
              payments={payments}
              orders={orders}
              serverClockOffsetMs={serverClockOffsetMs}
              loading={loading}
              onRefresh={() => fetchAllData({ silent: true })}
              onSelectTab={(tab) => setCurrentTab(tab)}
              onViewInvoice={(b) => setActiveInvoiceBill(b)}
            />
          )}
          </div>

          <BrandFooter
            shopName={user.shopName}
            shopAddress={user.shopAddress}
            shopContact={user.shopContact}
          />
        </main>
        </div>
      </div>

      {activeInvoiceBill && (
        <InvoiceModal
          bill={activeInvoiceBill}
          user={user}
          hotel={hotels.find((h) => h.id === activeInvoiceBill.hotelId)}
          autoPrint={autoPrintInvoice}
          onClose={() => {
            setAutoPrintInvoice(false)
            setActiveInvoiceBill(null)
          }}
        />
      )}

      {shopModalOpen && user.role === 'owner' && (
        <div className="no-print fixed inset-0 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4 my-auto max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-black text-[#0b192c] text-lg flex items-center gap-2">
                <Settings className="w-5 h-5 text-red-600" />
                CluckLedger — Business Profile &amp; Invoice Header
              </h3>
              <button
                type="button"
                onClick={() => setShopModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {shopError && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{shopError}</span>
              </div>
            )}

            <form onSubmit={handleSaveShopSettings} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Shop Name *
                </label>
                <input
                  type="text"
                  required
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-bold text-[#0b192c]"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Shop Contact Number *
                </label>
                <input
                  type="text"
                  required
                  value={shopContact}
                  onChange={(e) => setShopContact(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono font-semibold text-[#0b192c]"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Complete Shop Address *
                </label>
                <input
                  type="text"
                  required
                  value={shopAddress}
                  onChange={(e) => setShopAddress(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-medium text-slate-900"
                />
              </div>
              <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShopModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingShop}
                  className="px-5 py-2 rounded-xl bg-[#0b192c] text-white font-bold disabled:opacity-50"
                >
                  {savingShop ? 'Saving...' : 'Save Shop Info'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
