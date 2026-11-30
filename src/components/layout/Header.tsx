'use client'

import React from 'react'
import { Plus, LogOut, Calendar, Phone, Settings, Menu, MapPin, Database } from 'lucide-react'
import { User } from '@/types'
import CluckLedgerLogo from '@/components/branding/CluckLedgerLogo'
import {
  APP_NAME,
  APP_TAGLINE,
  DEFAULT_SHOP_ADDRESS,
  DEFAULT_SHOP_CONTACT,
  DEFAULT_SHOP_NAME,
} from '@/lib/branding'

interface HeaderProps {
  user: User
  databaseInfo?: { provider: string; isSupabase: boolean }
  onLogout: () => void
  onQuickNewBill: () => void
  onOpenShopSettings: () => void
  onToggleMobileMenu: () => void
}

export default function Header({
  user,
  databaseInfo,
  onLogout,
  onQuickNewBill,
  onOpenShopSettings,
  onToggleMobileMenu,
}: HeaderProps) {
  const todayStr = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date())

  const isOwner = user.role === 'owner'
  const shopName = user.shopName || DEFAULT_SHOP_NAME
  const shopContact = user.shopContact || DEFAULT_SHOP_CONTACT
  const shopAddress = user.shopAddress || DEFAULT_SHOP_ADDRESS

  return (
    <header className="no-print bg-white/95 backdrop-blur-md border-b border-slate-200/80 px-3 sm:px-6 py-2.5 flex items-center justify-between sticky top-0 z-30 shadow-xs gap-2 sm:gap-3">
      <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1 overflow-hidden">
        <button
          type="button"
          onClick={onToggleMobileMenu}
          className="md:hidden p-2 rounded-xl text-slate-600 hover:bg-slate-100 shrink-0"
          aria-label="Toggle Menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        <CluckLedgerLogo size={38} className="shrink-0 shadow-sm" />

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <span className="text-sm sm:text-base font-black tracking-tight text-[#0b192c] leading-none truncate">
              {APP_NAME}
            </span>
            <span className="hidden sm:inline-block px-2 py-0.5 rounded-md bg-red-50 text-red-700 border border-red-200 text-[10px] font-extrabold uppercase tracking-wider whitespace-nowrap shrink-0">
              {APP_TAGLINE}
            </span>
            <span className="hidden lg:inline text-slate-300 shrink-0">•</span>
            <span className="hidden sm:inline text-xs sm:text-sm font-extrabold text-[#0b192c] truncate leading-none">
              {shopName}
            </span>
          </div>

          <div className="flex items-center gap-x-3 text-[11px] text-slate-500 mt-0.5 sm:mt-1 min-w-0">
            <span className="sm:hidden text-[10px] font-bold text-red-700 truncate">
              {APP_TAGLINE} • {shopContact}
            </span>
            <span className="hidden xl:inline-flex items-center gap-1 truncate max-w-md">
              <MapPin className="w-3 h-3 text-red-600 shrink-0" />
              <span className="truncate">{shopAddress}</span>
            </span>
            <span className="hidden sm:inline-flex items-center gap-1 font-mono font-bold text-slate-700 shrink-0">
              <Phone className="w-3 h-3 text-red-600" />
              {shopContact}
            </span>
            {isOwner && (
              <button
                type="button"
                onClick={onOpenShopSettings}
                className="hidden sm:inline-flex text-blue-700 hover:text-[#0b192c] font-bold items-center gap-0.5 underline underline-offset-2 shrink-0"
                title="Edit Business Name, Shop Address & Contact Number"
              >
                <Settings className="w-3 h-3" />
                <span>Edit Business Info</span>
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
        <div className="hidden xl:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-100/90 border border-slate-200/70 text-slate-700 text-xs font-semibold">
          <Database className={`w-3.5 h-3.5 ${databaseInfo?.isSupabase ? 'text-emerald-600' : 'text-blue-600'}`} />
          <span className="text-[11px] font-bold">{databaseInfo?.provider || 'Supabase PostgreSQL'}</span>
          <span className={`w-2 h-2 rounded-full ${databaseInfo?.isSupabase ? 'bg-emerald-500 animate-pulse' : 'bg-blue-500'}`} />
        </div>

        <div className="hidden lg:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold">
          <Calendar className="w-3.5 h-3.5 text-red-600" />
          <span>{todayStr}</span>
        </div>

        {isOwner && (
          <button
            type="button"
            onClick={onQuickNewBill}
            className="px-3.5 py-2 bg-red-600 hover:bg-red-700 active:scale-[0.98] text-white rounded-xl text-xs sm:text-sm font-bold shadow-sm shadow-red-600/20 flex items-center gap-1.5 transition"
          >
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">Create New Bill</span>
            <span className="sm:hidden">New Bill</span>
          </button>
        )}

        <div className="flex items-center gap-2 pl-2 border-l border-slate-200">
          <div className="hidden md:block text-right">
            <div className="text-xs font-bold text-[#0b192c] leading-none">
              {isOwner ? user.fullName : user.hotelName || user.fullName}
            </div>
            <div className="text-[10px] text-slate-400 uppercase font-semibold mt-0.5">
              {isOwner ? 'Shop Owner' : 'Hotel Client'}
            </div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            title="Logout"
            className="p-2 rounded-xl text-slate-500 hover:text-red-600 hover:bg-red-50 transition"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </header>
  )
}
