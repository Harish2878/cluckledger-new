import { BRAND_LOGO_PATH } from '@/lib/branding'

/**
 * Loads the official CluckLedger logo image and converts it to a high-DPI PNG data URL
 * so jsPDF invoices and reports embed the exact same brand logo with original proportions.
 */
export async function getBrandLogoPngDataUrl(pixelSize = 240): Promise<string | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null
  return new Promise((resolve) => {
    try {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas')
          canvas.width = pixelSize
          canvas.height = pixelSize
          const ctx = canvas.getContext('2d')
          if (!ctx) {
            resolve(null)
            return
          }
          ctx.drawImage(img, 0, 0, pixelSize, pixelSize)
          resolve(canvas.toDataURL('image/png'))
        } catch {
          resolve(null)
        }
      }
      img.onerror = () => resolve(null)
      img.src = BRAND_LOGO_PATH
    } catch {
      resolve(null)
    }
  })
}
