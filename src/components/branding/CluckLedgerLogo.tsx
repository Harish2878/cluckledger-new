'use client'

import React from 'react'

interface CluckLedgerLogoProps {
  size?: number
  className?: string
  showRing?: boolean
}

/**
 * CluckLedger modern minimalist chicken silhouette emblem.
 * Strictly Navy (#0b192c), Crisp White (#ffffff), and Elegant Crimson Red (#dc2626).
 */
export default function CluckLedgerLogo({
  size = 44,
  className = '',
  showRing = true,
}: CluckLedgerLogoProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 120 120"
      width={size}
      height={size}
      className={className}
      fill="none"
      role="img"
      aria-label="CluckLedger Logo"
    >
      <rect width="120" height="120" rx="28" fill="#0B192C" />
      {showRing && (
        <circle cx="60" cy="60" r="48" stroke="#FFFFFF" strokeOpacity="0.2" strokeWidth="2" />
      )}
      <path
        d="M22 86 C35 100 54 106 74 102 C86 99 96 92 102 82"
        stroke="#DC2626"
        strokeWidth="4.5"
        strokeLinecap="round"
      />
      {/* Minimalist Crimson Comb & Wattle Accent */}
      <path
        d="M62 24 C65 18 71 19 72 25 C76 20 82 22 81 28 C86 26 89 31 85 35 L66 36 C63 32 61 28 62 24 Z"
        fill="#DC2626"
      />
      <path
        d="M84 44 C88 47 89 53 84 56 C80 54 80 48 84 44 Z"
        fill="#DC2626"
      />
      {/* Modern Chicken Silhouette */}
      <path
        d="M63 33 C71 31 80 33 85 39 L94 42 L85 46 C86 55 83 66 76 74 C70 81 61 85 50 85 C39 85 28 79 23 68 C20 61 21 52 25 46 C27 51 32 54 36 53 C31 47 31 39 36 33 C39 40 44 45 51 47 C54 40 58 35 63 33 Z"
        fill="#FFFFFF"
      />
      {/* Clean Ledger Base */}
      <path
        d="M48 85 L44 95 M62 84 L62 95 M38 95 L74 95"
        stroke="#FFFFFF"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  )
}
