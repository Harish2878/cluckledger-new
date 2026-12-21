import { EventEmitter } from 'node:events'
import { DailyRateInfo, PaymentRecord } from '@/types'

export interface PaymentStreamEvent {
  type: 'payment_submitted' | 'payment_reviewed' | 'payment_recorded' | 'bill_created' | 'shop_updated' | 'opening_balance_updated' | 'order_submitted' | 'order_updated'
  hotelId: string
  payment?: PaymentRecord
  billId?: string
  updatedAt: string
}

const globalForBus = globalThis as unknown as {
  __CHICKEN_SHOP_RATE_BUS__?: EventEmitter
}

export function getRateBus(): EventEmitter {
  if (!globalForBus.__CHICKEN_SHOP_RATE_BUS__) {
    const bus = new EventEmitter()
    bus.setMaxListeners(200)
    globalForBus.__CHICKEN_SHOP_RATE_BUS__ = bus
  }
  return globalForBus.__CHICKEN_SHOP_RATE_BUS__
}

export function broadcastDailyRate(rate: DailyRateInfo) {
  getRateBus().emit('rate_updated', rate)
}

export function broadcastPaymentUpdate(event: PaymentStreamEvent) {
  getRateBus().emit('payment_updated', event)
}
