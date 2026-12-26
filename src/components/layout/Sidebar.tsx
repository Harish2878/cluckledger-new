'use client'

import React from 'react'
import {
  LayoutDashboard,
  FilePlus,
  Building2,
  WalletCards,
  FileText,
  BarChart3,
  ChevronRight,
  X,
} from 'lucide-react'
import { UserRole } from '@/types'
import { APP_CHECKOUT_TAGLINE, APP_NAME, APP_TAGLINE, DEFAULT_SHOP_NAME } from '@/lib/branding'
import CluckLedgerLogo from '@/components/branding/CluckLedgerLogo'

export type OwnerNavTab = 'dashboard' | 'create-bill' | 'hotels' | 'payments' | 'bills' | 'reports'
export type HotelNavTab = 'hotel-dashboard' | 'hotel-bills' | 'hotel-payments'
export type NavTab = OwnerNavTab | HotelNavTab

interface SidebarProps {
  role: UserRole
  currentTab: NavTab
  onSelectTab: (tab: NavTab) => void
  pendingBillsCount: number
  mobileOpen: boolean
  onCloseMobile: () => void
}

export default function Sidebar({
  role,
  currentTab,
  onSelectTab,
  pendingBillsCount,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  type NavEntry = {
    id: NavTab
    label: string
    mobileLabel: string
    icon: React.ComponentType<{ className?: string }>
    accent?: boolean
    badge?: number
  }

  const ownerNav: NavEntry[] = [
    { id: 'dashboard', label: 'Dashboard', mobileLabel: 'Home', icon: LayoutDashboard },
    { id: 'create-bill', label: 'Create Hotel Order', mobileLabel: 'Order', icon: FilePlus, accent: true },
    { id: 'hotels', label: 'Hotel Management', mobileLabel: 'Hotels', icon: Building2 },
    { id: 'payments', label: 'Payment Management', mobileLabel: 'Payments', icon: WalletCards, badge: pendingBillsCount },
    { id: 'bills', label: 'Bill History', mobileLabel: 'Bills', icon: FileText },
    { id: 'reports', label: 'Reports & Export', mobileLabel: 'Reports', icon: BarChart3 },
  ]

  const hotelNav: NavEntry[] = [
    { id: 'hotel-dashboard', label: 'Hotel Dashboard', mobileLabel: 'Home', icon: LayoutDashboard },
    { id: 'hotel-bills', label: 'My Bills & Invoices', mobileLabel: 'Bills', icon: FileText },
    { id: 'hotel-payments', label: 'Payment History', mobileLabel: 'Payments', icon: WalletCards, badge: pendingBillsCount },
  ]

  const navItems = role === 'owner' ? ownerNav : hotelNav

  const content = (
    <div className="h-full flex flex-col justify-between p-4 bg-[#0b192c] text-white">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between px-2.5 py-2 mb-2 rounded-2xl bg-white/[0.04] border border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <CluckLedgerLogo size={34} className="shrink-0 shadow-xs" showRing={false} />
            <div className="min-w-0">
              <div className="text-xs font-black tracking-tight text-white truncate">{APP_NAME}</div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 truncate">
                {role === 'owner' ? 'Owner Navigation' : 'Hotel Portal'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            className="md:hidden p-1 text-slate-400 hover:text-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {navItems.map((item) => {
          const Icon = item.icon
          const active = currentTab === item.id
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectTab(item.id)
                onCloseMobile()
              }}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold transition ${
                active
                  ? 'bg-white text-[#0b192c] shadow-md font-bold'
                  : 'text-slate-300 hover:text-white hover:bg-white/10'
              }`}
            >
              <div className="flex items-center gap-3">
                <Icon
                  className={`w-4 h-4 ${
                    active ? 'text-red-600' : item.accent ? 'text-red-400' : 'text-slate-400'
                  }`}
                />
                <span>{item.label}</span>
              </div>

              {item.badge && item.badge > 0 ? (
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                    active ? 'bg-red-600 text-white' : 'bg-red-600/25 text-red-300 border border-red-500/40'
                  }`}
                >
                  {item.badge}
                </span>
              ) : active ? (
                <ChevronRight className="w-3.5 h-3.5 text-red-600" />
              ) : null}
            </button>
          )
        })}
      </div>

      <div className="mt-6 p-3.5 rounded-2xl bg-[#102440] border border-white/10 text-xs space-y-1.5">
        <div className="font-bold text-white flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
          {APP_NAME} • {APP_TAGLINE}
        </div>
        <p className="text-[11px] text-slate-300 leading-relaxed">
          {role === 'owner'
            ? APP_CHECKOUT_TAGLINE
            : `${APP_CHECKOUT_TAGLINE} — synced with ${DEFAULT_SHOP_NAME}.`}
        </p>
      </div>
    </div>
  )

  return (
    <>
      <aside className="no-print hidden md:block md:w-56 lg:w-64 shrink-0 border-r border-slate-200 bg-[#0b192c]">
        {content}
      </aside>

      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 md:hidden flex">
          <div className="fixed inset-0 bg-slate-950/60" onClick={onCloseMobile} />
          <div className="relative w-72 max-w-[82vw] h-full z-10 shadow-2xl">{content}</div>
        </div>
      )}

      {/* Thumb-friendly Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile Navigation"
        className="no-print md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 px-1.5 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] flex items-center justify-around shadow-[0_-6px_24px_rgba(11,25,44,0.08)]"
      >
        {navItems.map((item) => {
          const Icon = item.icon
          const active = currentTab === item.id
          return (
            <button
              key={`mob-${item.id}`}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`relative flex flex-col items-center justify-center min-w-[48px] px-2 py-1 rounded-xl text-[10px] font-bold transition ${
                active
                  ? 'text-red-600 bg-red-50/90'
                  : 'text-slate-500 hover:text-[#0b192c]'
              }`}
            >
              <div className="relative">
                <Icon className="w-4 h-4 mb-0.5" />
                {item.badge && item.badge > 0 ? (
                  <span className="absolute -top-1.5 -right-2 px-1 min-w-[14px] h-[14px] rounded-full bg-red-600 text-white text-[9px] font-black flex items-center justify-center">
                    {item.badge}
                  </span>
                ) : null}
              </div>
              <span className="leading-none truncate max-w-[54px]">{item.mobileLabel}</span>
            </button>
          )
        })}
      </nav>
    </>
  )
}
