'use client'

import React from 'react'
import { MapPin, Phone, Building2 } from 'lucide-react'
import CluckLedgerLogo from '@/components/branding/CluckLedgerLogo'
import {
  APP_CHECKOUT_TAGLINE,
  APP_NAME,
  APP_TAGLINE,
  DEFAULT_SHOP_ADDRESS,
  DEFAULT_SHOP_CONTACT,
  DEFAULT_SHOP_NAME,
} from '@/lib/branding'

interface BrandFooterProps {
  shopName?: string
  shopAddress?: string
  shopContact?: string
}

/**
 * Consistent business identity footer displayed in the same bottom position across
 * both Shop Owner and Hotel portals.
 */
export default function BrandFooter({
  shopName,
  shopAddress,
  shopContact,
}: BrandFooterProps) {
  const businessName = shopName || DEFAULT_SHOP_NAME
  const address = shopAddress || DEFAULT_SHOP_ADDRESS
  const contact = shopContact || DEFAULT_SHOP_CONTACT

  return (
    <footer className="no-print mt-auto border-t border-slate-200 bg-white px-4 sm:px-6 lg:px-8 pt-4 pb-20 md:py-4 text-xs text-slate-600">
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <CluckLedgerLogo size={36} className="shrink-0 shadow-xs" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-black text-[#0b192c] text-sm tracking-tight">{APP_NAME}</span>
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-red-50 text-red-700 border border-red-200">
                {APP_TAGLINE}
              </span>
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {APP_CHECKOUT_TAGLINE}
            </div>
            <div className="font-bold text-[#0b192c] text-xs mt-0.5 flex items-center gap-1.5 truncate">
              <Building2 className="w-3.5 h-3.5 text-red-600 shrink-0" />
              <span className="truncate">{businessName}</span>
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-5 text-[11px] text-slate-600">
          <div className="flex items-start sm:items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5 sm:mt-0" />
            <span>{address}</span>
          </div>
          <div className="flex items-center gap-1.5 font-mono font-bold text-[#0b192c] shrink-0">
            <Phone className="w-3.5 h-3.5 text-red-600 shrink-0" />
            <span>{contact}</span>
          </div>
        </div>
      </div>
    </footer>
  )
}
