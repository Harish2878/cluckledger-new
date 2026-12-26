import type { Metadata, Viewport } from 'next'
import './globals.css'
import { APP_CHECKOUT_TAGLINE, APP_NAME, APP_TAGLINE, DEFAULT_SHOP_NAME } from '@/lib/branding'

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#0b192c',
}

export const metadata: Metadata = {
  title: `${APP_NAME} — ${APP_TAGLINE}`,
  description: `${APP_NAME} · ${APP_TAGLINE} — ${APP_CHECKOUT_TAGLINE} (${DEFAULT_SHOP_NAME})`,
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [
      { url: '/images/favicon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/images/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: [{ url: '/images/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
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
