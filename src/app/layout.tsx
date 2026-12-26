import type { Metadata, Viewport } from 'next'
import './globals.css'
import { APP_CHECKOUT_TAGLINE, APP_NAME, APP_TAGLINE, DEFAULT_SHOP_NAME } from '@/lib/branding'
import { ThemeProvider } from '@/components/theme/ThemeProvider'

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

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('cluckledger:theme:active');var d=document.documentElement;if(t==='dark'){d.classList.add('dark');d.setAttribute('data-theme','dark');d.style.colorScheme='dark';d.style.backgroundColor='#081220';}else{d.classList.remove('dark');d.setAttribute('data-theme','light');d.style.colorScheme='light';d.style.backgroundColor='#f4f7fb';}}catch(e){}})();`

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="bg-slate-50 text-slate-900 dark:bg-[#081220] dark:text-slate-100 antialiased min-h-screen transition-colors duration-150">
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  )
}
