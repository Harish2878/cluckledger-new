import { NextRequest, NextResponse } from 'next/server'
import { requireAuth } from '@/lib/route-guard'
import { getDailyRate } from '@/lib/sqlite'
import { getRateBus, PaymentStreamEvent } from '@/lib/rate-bus'
import { DailyRateInfo } from '@/types'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const user = requireAuth(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const encoder = new TextEncoder()
  const bus = getRateBus()

  let cleanup: (() => void) | null = null

  const stream = new ReadableStream({
    start(controller) {
      const sendRate = (rate: DailyRateInfo) => {
        try {
          controller.enqueue(encoder.encode(`event: rate\ndata: ${JSON.stringify(rate)}\n\n`))
        } catch {
          // Stream closed
        }
      }

      const sendPaymentUpdate = (ev: PaymentStreamEvent) => {
        try {
          // Strictly isolate hotel SSE notifications so Hotel A never receives Hotel B events (global shop updates '*' go to all)
          if (user.role === 'hotel' && ev.hotelId !== '*' && ev.hotelId !== user.hotelId) return
          controller.enqueue(encoder.encode(`event: payment\ndata: ${JSON.stringify(ev)}\n\n`))
        } catch {
          // Stream closed
        }
      }

      // Send initial rate immediately upon subscription
      sendRate(getDailyRate())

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
