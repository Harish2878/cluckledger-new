'use client'

import React, { useCallback, useEffect, useState } from 'react'
import { Bell, BellOff, BellRing } from 'lucide-react'

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const outputArray = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i)
  }
  return outputArray
}

export default function PushNotificationToggle() {
  const [supported, setSupported] = useState(false)
  const [enabled, setEnabled] = useState(false)
  const [deviceCount, setDeviceCount] = useState(0)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [vapidPublicKey, setVapidPublicKey] = useState<string>(
    () => (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || '').trim()
  )

  const syncStatus = useCallback(async () => {
    if (
      typeof window === 'undefined' ||
      !('serviceWorker' in navigator) ||
      !('PushManager' in window) ||
      !('Notification' in window)
    ) {
      setSupported(false)
      return
    }

    try {
      const reg = await navigator.serviceWorker.getRegistration('/')
      const existingSub = reg ? await reg.pushManager.getSubscription() : null
      const endpointParam = existingSub?.endpoint
        ? `?endpoint=${encodeURIComponent(existingSub.endpoint)}`
        : ''
      const res = await fetch(`/api/push/status${endpointParam}`, { cache: 'no-store' })
      if (!res.ok) return
      const data = await res.json()
      if (!data.supported) {
        setSupported(false)
        return
      }
      setSupported(true)
      if (data.vapidPublicKey) setVapidPublicKey(data.vapidPublicKey)
      setDeviceCount(Number(data.activeDeviceCount || 0))
      setEnabled(Boolean(existingSub && data.subscribedThisDevice && Notification.permission === 'granted'))
    } catch {
      // Non-fatal on unsupported or restricted environments
    }
  }, [])

  useEffect(() => {
    syncStatus()
  }, [syncStatus])

  const handleToggle = async () => {
    if (!supported || busy) return
    setMsg('')
    setBusy(true)
    try {
      if (enabled) {
        const reg = await navigator.serviceWorker.getRegistration('/')
        const sub = reg ? await reg.pushManager.getSubscription() : null
        if (sub) {
          await fetch('/api/push/subscribe', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ endpoint: sub.endpoint }),
          })
          await sub.unsubscribe().catch(() => {})
        }
        setEnabled(false)
        await syncStatus()
        setMsg('Rate alerts turned off on this device.')
        return
      }

      if (!vapidPublicKey) {
        setMsg('Push notifications are not configured on the server yet.')
        return
      }

      const permission = await Notification.requestPermission()
      if (permission !== 'granted') {
        setMsg('Notification permission denied in browser settings.')
        return
      }

      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      await navigator.serviceWorker.ready

      let sub = await reg.pushManager.getSubscription()
      if (!sub) {
        const appServerKey = urlBase64ToUint8Array(vapidPublicKey)
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: appServerKey.buffer as ArrayBuffer,
        })
      }

      const subJson = sub.toJSON()
      const res = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription: subJson }),
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Could not register device')
      }

      setEnabled(true)
      await syncStatus()
      setMsg('Android / device alerts active for Paper Rate updates.')
    } catch (err: any) {
      setMsg(err.message || 'Could not update notification settings')
    } finally {
      setBusy(false)
    }
  }

  if (!supported) return null

  return (
    <div className="flex flex-col items-start lg:items-end gap-1">
      <button
        type="button"
        id="btn-hotel-push-toggle"
        onClick={handleToggle}
        disabled={busy}
        title={
          enabled
            ? `Rate alerts enabled (${deviceCount} device${deviceCount === 1 ? '' : 's'} registered). Click to turn off on this device.`
            : 'Enable instant Android / browser push alerts when Today Paper Rate updates'
        }
        className={`px-3.5 py-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border transition disabled:opacity-50 ${
          enabled
            ? 'bg-emerald-500/20 hover:bg-emerald-500/30 border-emerald-400/40 text-emerald-200'
            : 'bg-white/10 hover:bg-white/20 border-white/15 text-white'
        }`}
      >
        {enabled ? (
          <>
            <BellRing className="w-3.5 h-3.5 text-emerald-300" />
            <span>Rate Alerts On{deviceCount > 1 ? ` (${deviceCount})` : ''}</span>
          </>
        ) : busy ? (
          <>
            <Bell className="w-3.5 h-3.5 animate-pulse" />
            <span>Enabling...</span>
          </>
        ) : (
          <>
            <Bell className="w-3.5 h-3.5 text-amber-300" />
            <span>Enable Rate Alerts</span>
          </>
        )}
      </button>
      {msg && (
        <span className="text-[10px] text-slate-300 flex items-center gap-1">
          {!enabled && <BellOff className="w-3 h-3 text-amber-300 shrink-0" />}
          <span>{msg}</span>
        </span>
      )}
    </div>
  )
}
