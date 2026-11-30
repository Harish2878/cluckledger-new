import type { Metadata, Viewport } from 'next'
import './globals.css'
import { APP_CHECKOUT_TAGLINE, APP_NAME, APP_TAGLINE, DEFAULT_SHOP_NAME } from '@/lib/branding'

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
}

export const metadata: Metadata = {
  title: `${APP_NAME} — ${APP_TAGLINE}`,
  description: `${APP_NAME} · ${APP_TAGLINE} — ${APP_CHECKOUT_TAGLINE} (${DEFAULT_SHOP_NAME})`,
  icons: {
    icon: '/images/cluckledger-logo.svg',
  },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en">
      <body className="bg-slate-50 text-slate-900 antialiased min-h-screen">
        {children}
      </body>
    </html>
  )
}
