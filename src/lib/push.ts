import * as webpush from 'web-push'
import {
  deactivatePushSubscription,
  listActivePushSubscriptions,
  markPushSubscriptionsNotified,
} from './db'
import { logServerError } from './security'

export interface PushDispatchResult {
  configured: boolean
  skippedDuplicate: boolean
  targeted: number
  sent: number
  removedExpired: number
  failed: number
}

function getVapidConfig(): {
  publicKey: string
  privateKey: string
  subject: string
} | null {
  const publicKey = (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || '').trim()
  const privateKey = (process.env.VAPID_PRIVATE_KEY || '').trim()
  const subject = (process.env.VAPID_SUBJECT || 'mailto:admin@chickenshop.in').trim()

  if (
    !publicKey ||
    !privateKey ||
    publicKey.includes('your-vapid-') ||
    privateKey.includes('your-vapid-')
  ) {
    return null
  }
  return { publicKey, privateKey, subject }
}

export function isWebPushConfigured(): boolean {
  return Boolean(getVapidConfig())
}

export function formatPaperRateAlertMessage(ratePerKg: number): string {
  const rounded = Math.round(ratePerKg * 100) / 100
  const formattedRate = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2)
  return `Paper rate updated: ₹${formattedRate} per kg, effective today.`
}

/**
 * Fans out Android / Web Push notifications to every registered hotel device.
 * Guarantees no duplicate notifications for the same rateHistoryId or unchanged rate,
 * and cleans up expired (404 / 410) device subscriptions automatically.
 */
export async function dispatchPaperRatePushNotifications(params: {
  ratePerKg: number
  rateHistoryId: string
  rateChanged: boolean
}): Promise<PushDispatchResult> {
  if (!params.rateChanged) {
    return {
      configured: isWebPushConfigured(),
      skippedDuplicate: true,
      targeted: 0,
      sent: 0,
      removedExpired: 0,
      failed: 0,
    }
  }

  const vapid = getVapidConfig()
  if (!vapid) {
    return {
      configured: false,
      skippedDuplicate: false,
      targeted: 0,
      sent: 0,
      removedExpired: 0,
      failed: 0,
    }
  }

  webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey)

  const activeSubs = await listActivePushSubscriptions('hotel')
  // Deduplicate by endpoint and skip any subscription already notified for this rateHistoryId
  const seenEndpoints = new Set<string>()
  const targets = activeSubs.filter((sub) => {
    if (!sub.endpoint || seenEndpoints.has(sub.endpoint)) return false
    seenEndpoints.add(sub.endpoint)
    if (sub.lastNotifiedRateId && sub.lastNotifiedRateId === params.rateHistoryId) {
      return false
    }
    return true
  })

  if (targets.length === 0) {
    return {
      configured: true,
      skippedDuplicate: false,
      targeted: 0,
      sent: 0,
      removedExpired: 0,
      failed: 0,
    }
  }

  const body = formatPaperRateAlertMessage(params.ratePerKg)
  const payload = JSON.stringify({
    title: "CluckLedger — Today's Paper Rate",
    body,
    tag: `cluckledger-rate-${params.rateHistoryId}`,
    ratePerKg: params.ratePerKg,
    url: '/',
  })

  let sent = 0
  let removedExpired = 0
  let failed = 0
  const notifiedIds: string[] = []

  await Promise.all(
    targets.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: {
              p256dh: sub.p256dh,
              auth: sub.auth,
            },
          },
          payload,
          { TTL: 60 * 60 * 12 } // 12 hours TTL
        )
        sent += 1
        notifiedIds.push(sub.id)
      } catch (err: any) {
        const statusCode = Number(err?.statusCode || 0)
        if (statusCode === 404 || statusCode === 410) {
          removedExpired += 1
          await deactivatePushSubscription(sub.endpoint)
        } else {
          failed += 1
          logServerError('push.sendNotification', err, {
            subscriptionId: sub.id,
            statusCode,
          })
        }
      }
    })
  )

  if (notifiedIds.length > 0) {
    await markPushSubscriptionsNotified(notifiedIds, params.rateHistoryId)
  }

  return {
    configured: true,
    skippedDuplicate: false,
    targeted: targets.length,
    sent,
    removedExpired,
    failed,
  }
}

/**
 * Notifies Shop Owner's registered devices immediately when a hotel submits an order request.
 */
export async function dispatchOrderSubmittedPushNotifications(params: {
  hotelName: string
  orderNo: string
  itemCount: number
}): Promise<void> {
  const vapid = getVapidConfig()
  if (!vapid) return

  webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey)
  const ownerSubs = await listActivePushSubscriptions('owner')
  if (ownerSubs.length === 0) return

  const payload = JSON.stringify({
    title: 'CluckLedger — New Hotel Order Request',
    body: `${params.hotelName} submitted ${params.orderNo} (${params.itemCount} item${params.itemCount === 1 ? '' : 's'}) for review.`,
    tag: `cluckledger-order-${params.orderNo}`,
    url: '/',
  })

  await Promise.all(
    ownerSubs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          payload,
          { TTL: 60 * 60 }
        )
      } catch (err: any) {
        const statusCode = Number(err?.statusCode || 0)
        if (statusCode === 404 || statusCode === 410) {
          await deactivatePushSubscription(sub.endpoint)
        }
      }
    })
  )
}
