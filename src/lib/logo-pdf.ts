import { BRAND_LOGO_SVG } from '@/lib/branding'

/**
 * Converts our vector CluckLedger chicken silhouette SVG into a high-DPI PNG data URL
 * so jsPDF invoices and reports embed the exact same brand logo cleanly offline.
 */
export async function getBrandLogoPngDataUrl(pixelSize = 240): Promise<string | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null
  return new Promise((resolve) => {
    try {
      const svgBlob = new Blob([BRAND_LOGO_SVG], { type: 'image/svg+xml;charset=utf-8' })
      const url = URL.createObjectURL(svgBlob)
      const img = new Image()
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas')
          canvas.width = pixelSize
          canvas.height = pixelSize
          const ctx = canvas.getContext('2d')
          if (!ctx) {
            URL.revokeObjectURL(url)
            resolve(null)
            return
          }
          ctx.drawImage(img, 0, 0, pixelSize, pixelSize)
          const dataUrl = canvas.toDataURL('image/png')
          URL.revokeObjectURL(url)
          resolve(dataUrl)
        } catch {
          URL.revokeObjectURL(url)
          resolve(null)
        }
      }
      img.onerror = () => {
        URL.revokeObjectURL(url)
        resolve(null)
      }
      img.src = url
    } catch {
      resolve(null)
    }
  })
}
