'use client'

import React from 'react'

interface CluckLedgerLogoProps {
  size?: number
  className?: string
  showRing?: boolean
}

/**
 * CluckLedger official brand logo rendering the transparent-background rounded-square
 * chicken emblem with original 1:1 proportions (no white box, no stretching, no cropping).
 */
export default function CluckLedgerLogo({
  size = 44,
  className = '',
}: CluckLedgerLogoProps) {
  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 bg-transparent ${className}`}
      style={{ width: size, height: size }}
    >
      <img
        src="/images/cluckledger-logo.png"
        alt="CluckLedger Logo"
        width={size}
        height={size}
        className="w-full h-full object-contain block select-none bg-transparent"
        draggable={false}
      />
    </span>
  )
}
