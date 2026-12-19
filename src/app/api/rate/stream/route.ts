import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/route-guard'
import { getDailyRate } from '@/lib/db'
import { getRateBus, PaymentStreamEvent } from '@/lib/rate-bus'
import { DailyRateInfo } from '@/types'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const user = await requireAuth(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const encoder = new TextEncoder()
  const bus = getRateBus()
  let cleanup: (() => void) | null = null

  const stream = new ReadableStream({
    async start(controller) {
      const sendRate = (rate: DailyRateInfo) => {
        try {
          controller.enqueue(encoder.encode(`event: rate\ndata: ${JSON.stringify(rate)}\n\n`))
        } catch {
          // Stream closed
        }
      }

      const sendPaymentUpdate = (ev: PaymentStreamEvent) => {
        try {
          if (user.role === 'hotel' && ev.hotelId !== '*' && ev.hotelId !== user.hotelId) return
          controller.enqueue(encoder.encode(`event: payment\ndata: ${JSON.stringify(ev)}\n\n`))
        } catch {
          // Stream closed
        }
      }

      try {
        const initialRate = await getDailyRate()
        sendRate(initialRate)
      } catch {
        // Initial fetch failure will be recovered by next update or poll
      }

      const onRateUpdate = (updated: DailyRateInfo) => {
        sendRate(updated)
      }
      const onPaymentUpdate = (ev: PaymentStreamEvent) => {
        sendPaymentUpdate(ev)
      }

      bus.on('rate_updated', onRateUpdate)
      bus.on('payment_updated', onPaymentUpdate)

      const heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(': keepalive\n\n'))
        } catch {
          // Stream closed
        }
      }, 15000)

      cleanup = () => {
        clearInterval(heartbeat)
        bus.off('rate_updated', onRateUpdate)
        bus.off('payment_updated', onPaymentUpdate)
        cleanup = null
      }

      req.signal.addEventListener('abort', () => {
        cleanup?.()
        try {
          controller.close()
        } catch {}
      })
    },
    cancel() {
      cleanup?.()
    },
  })

  return new NextResponse(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  })
}
