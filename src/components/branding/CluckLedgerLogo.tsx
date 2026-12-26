'use client'

import React from 'react'

interface CluckLedgerLogoProps {
  size?: number
  className?: string
  showRing?: boolean
}

/**
 * CluckLedger official brand logo rendering the exact uploaded square chicken emblem
 * with original 1:1 proportions (no stretching, cropping, or distortion).
 */
export default function CluckLedgerLogo({
  size = 44,
  className = '',
  showRing = true,
}: CluckLedgerLogoProps) {
  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 overflow-hidden rounded-2xl bg-white ${
        showRing ? 'ring-1 ring-slate-200/80' : ''
      } ${className}`}
      style={{ width: size, height: size }}
    >
      <img
        src="/images/cluckledger-logo.jpg"
        alt="CluckLedger Logo"
        width={size}
        height={size}
        className="w-full h-full object-contain block select-none"
        draggable={false}
      />
    </span>
  )
}
