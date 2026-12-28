#!/usr/bin/env node
/**
 * Isolated Automated Security & Integration Test Suite for CluckLedger
 *
 * Runs against a temporary SQLite DATA_DIR and a dedicated local Next.js
 * production server (port 3199). NEVER touches data/chicken_shop.db or
 * live Supabase production infrastructure.
 *
 * Usage:
 *   npm run build && npm test
 */

import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import * as webpush from 'web-push'

const __filename = fileURLToPath(import.meta.url)
const PROJECT_ROOT = path.resolve(path.dirname(__filename), '..')
const TEST_PORT = 3199
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cluckledger-test-'))
const adminPass = `Adm_${crypto.randomBytes(12).toString('hex')}`
const sessionSecret = crypto.randomBytes(48).toString('hex')
const hotelAPass = `HtlA_${crypto.randomBytes(8).toString('hex')}`
const hotelBPass = `HtlB_${crypto.randomBytes(8).toString('hex')}`
const testVapidKeys = webpush.generateVAPIDKeys()

// Minimal valid 1x1 PNG binary
const VALID_PNG_BUFFER = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex'
)

let passed = 0
let failed = 0
const results = []

async function test(name, fn) {
  try {
    await fn()
    passed += 1
    results.push({ name, status: 'PASS' })
    console.log(`  PASS  ${name}`)
  } catch (err) {
    failed += 1
    results.push({ name, status: 'FAIL', error: err.message })
    console.error(`  FAIL  ${name}: ${err.message}`)
  }
}

function extractCookie(res) {
  const raw = res.headers.get('set-cookie') || ''
  return raw.split(';')[0] || ''
}

function startServer() {
  const nextBin = path.join(PROJECT_ROOT, 'node_modules', 'next', 'dist', 'bin', 'next')
  const child = spawn(process.execPath, [nextBin, 'start', '-H', '127.0.0.1', '-p', String(TEST_PORT)], {
    cwd: PROJECT_ROOT,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      NEXT_PUBLIC_SUPABASE_URL: '',
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: '',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: '',
      SUPABASE_SERVICE_ROLE_KEY: '',
      SUPABASE_SECRET_KEY: '',
      DATA_DIR: tmpDir,
      DATABASE_PATH: path.join(tmpDir, 'test.db'),
      SESSION_SECRET: sessionSecret,
      INITIAL_ADMIN_PASSWORD: adminPass,
      ALLOW_DEV_RESET_CODE: 'false',
      NEXT_PUBLIC_VAPID_PUBLIC_KEY: testVapidKeys.publicKey,
      VAPID_PRIVATE_KEY: testVapidKeys.privateKey,
      VAPID_SUBJECT: 'mailto:test@chickenshop.in',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  return child
}

async function waitForServer(timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`)
      if (res.ok) return
    } catch {}
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error('Test server failed to start in time')
}

async function stopServer(child) {
  if (!child || child.exitCode !== null) return
  child.kill('SIGTERM')
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (child.exitCode === null) child.kill('SIGKILL')
      resolve()
    }, 4000)
    child.once('exit', () => {
      clearTimeout(timer)
      resolve()
    })
  })
}

async function run() {
  let server = startServer()
  try {
    console.log('\nStarting isolated CluckLedger test server (temp SQLite)...')
    await waitForServer()
    console.log('Test server ready.\n')

    // A. Health & Security Headers
    await test('Health endpoint returns ok in isolated sqlite mode without secrets', async () => {
      const res = await fetch(`${BASE_URL}/api/health`)
      assert.equal(res.status, 200)
      const body = await res.json()
      assert.equal(body.status, 'ok')
      assert.equal(body.provider, 'sqlite')
      assert.equal(JSON.stringify(body).includes(sessionSecret), false)
      assert.equal(JSON.stringify(body).includes(adminPass), false)
    })

    await test('HTTP security headers are present and X-Powered-By is disabled', async () => {
      const res = await fetch(`${BASE_URL}/`)
      assert.equal(res.status, 200)
      assert.ok(res.headers.get('content-security-policy'), 'CSP header missing')
      assert.ok(res.headers.get('strict-transport-security'), 'HSTS header missing')
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
      assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN')
      assert.ok(res.headers.get('referrer-policy'), 'Referrer-Policy missing')
      assert.ok(res.headers.get('permissions-policy'), 'Permissions-Policy missing')
      assert.equal(res.headers.get('x-powered-by'), null)
    })

    await test('Sensitive API endpoints return Cache-Control: private, no-store', async () => {
      const res = await fetch(`${BASE_URL}/api/auth/session`)
      assert.equal(res.status, 200)
      const cc = res.headers.get('cache-control') || ''
      assert.ok(cc.includes('no-store'), `Expected no-store, got: ${cc}`)
    })

    // B. Unauthenticated Access Denial
    await test('Unauthenticated requests to private APIs are rejected with 401', async () => {
      const paths = [
        '/api/dashboard',
        '/api/hotels',
        '/api/bills',
        '/api/payments',
        '/api/rate',
        '/api/reports',
        '/api/settings',
        '/api/audit-logs',
        '/api/payments/receipts/rcpt_missing.png',
      ]
      for (const p of paths) {
        const res = await fetch(`${BASE_URL}${p}`)
        assert.equal(res.status, 401, `Expected 401 for ${p}, got ${res.status}`)
      }
    })

    // C. Auth, CSRF, Anti-Enumeration, Password Policy
    await test('Cross-origin state-changing login request is rejected with 403 (CSRF)', async () => {
      const res = await fetch(`${BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://evil-attacker.example',
        },
        body: JSON.stringify({ username: 'admin', password: adminPass }),
      })
      assert.equal(res.status, 403)
    })

    await test('Invalid login returns generic 401 message', async () => {
      const res = await fetch(`${BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: 'wrong-password' }),
      })
      assert.equal(res.status, 401)
      const body = await res.json()
      assert.equal(body.error, 'Invalid username or password.')
    })

    await test('Forgot password prevents account enumeration and never leaks reset code in production', async () => {
      const r1 = await fetch(`${BASE_URL}/api/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ usernameOrEmail: 'nonexistent@example.com' }),
      })
      const b1 = await r1.json()
      assert.equal(r1.status, 200)
      assert.equal(b1.resetCode, undefined)

      const r2 = await fetch(`${BASE_URL}/api/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ usernameOrEmail: 'admin' }),
      })
      const b2 = await r2.json()
      assert.equal(r2.status, 200)
      assert.equal(b2.resetCode, undefined)
      assert.equal(b1.message, b2.message)
    })

    await test('Password reset rejects weak passwords (< 8 characters)', async () => {
      const res = await fetch(`${BASE_URL}/api/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ usernameOrEmail: 'admin', code: '123456', newPassword: 'short' }),
      })
      assert.equal(res.status, 400)
    })

    let ownerCookie = ''
    await test('Owner login succeeds with HttpOnly SameSite=Lax cookie and no secret leak', async () => {
      const res = await fetch(`${BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: adminPass }),
      })
      assert.equal(res.status, 200)
      const rawCookie = res.headers.get('set-cookie') || ''
      assert.ok(/httponly/i.test(rawCookie), 'Cookie must be HttpOnly')
      assert.ok(/samesite=lax/i.test(rawCookie), 'Cookie must be SameSite=Lax')
      ownerCookie = extractCookie(res)
      const body = await res.json()
      assert.equal(body.user.role, 'owner')
      assert.equal(body.user.passwordHash, undefined)
      assert.equal(body.user.password_hash, undefined)
    })

    await test('Tampered session cookie is rejected with 401', async () => {
      const res = await fetch(`${BASE_URL}/api/dashboard`, {
        headers: { Cookie: `${ownerCookie}x` },
      })
      assert.equal(res.status, 401)
    })

    // D. Owner Business Flows, Validation, Server-Side Math & Audit Logs
    const ownerHeaders = { 'Content-Type': 'application/json', Cookie: ownerCookie }

    await test('Daily paper rate rejects invalid values and accepts valid positive rate', async () => {
      const badNeg = await fetch(`${BASE_URL}/api/rate`, {
        method: 'PUT',
        headers: ownerHeaders,
        body: JSON.stringify({ ratePerKg: -50 }),
      })
      assert.equal(badNeg.status, 400)

      const badHigh = await fetch(`${BASE_URL}/api/rate`, {
        method: 'PUT',
        headers: ownerHeaders,
        body: JSON.stringify({ ratePerKg: 999999 }),
      })
      assert.equal(badHigh.status, 400)

      const ok = await fetch(`${BASE_URL}/api/rate`, {
        method: 'PUT',
        headers: ownerHeaders,
        body: JSON.stringify({ ratePerKg: 310 }),
      })
      assert.equal(ok.status, 200)
      const data = await ok.json()
      assert.equal(data.rate.ratePerKg, 310)
    })

    let hotelAId = ''
    let hotelBId = ''
    await test('Dynamic hotel registration supports opening balance and defaults to 0', async () => {
      const resA = await fetch(`${BASE_URL}/api/hotels`, {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({
          name: '=HYPERLINK("https://evil.example","Hotel A")',
          ownerName: 'Owner A',
          mobile: '9876543210',
          defaultDiscountPerKg: 40,
          openingBalance: 1500,
          portalUsername: 'hotel_a',
          portalPassword: hotelAPass,
        }),
      })
      assert.equal(resA.status, 201)
      const dataA = await resA.json()
      hotelAId = dataA.hotel.id
      assert.equal(dataA.hotel.openingBalance, 1500)
      assert.equal(dataA.hotel.outstandingBalance, 1500)
      assert.equal(dataA.hotel.totalBills, 0)

      const resB = await fetch(`${BASE_URL}/api/hotels`, {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({
          name: 'Hotel B',
          ownerName: 'Owner B',
          mobile: '9876543211',
          defaultDiscountPerKg: 20,
          portalUsername: 'hotel_b',
          portalPassword: hotelBPass,
        }),
      })
      assert.equal(resB.status, 201)
      const dataB = await resB.json()
      hotelBId = dataB.hotel.id
      assert.equal(dataB.hotel.openingBalance, 0)
      assert.equal(dataB.hotel.outstandingBalance, 0)
    })

    await test('Opening balance update creates audit trail and updates outstanding balance', async () => {
      const res = await fetch(`${BASE_URL}/api/hotels/${hotelAId}/opening-balance`, {
        method: 'PUT',
        headers: ownerHeaders,
        body: JSON.stringify({ openingBalance: 2000, note: 'Verified ledger opening balance' }),
      })
      assert.equal(res.status, 200)
      const data = await res.json()
      assert.equal(data.hotel.openingBalance, 2000)
      assert.equal(data.hotel.outstandingBalance, 2000)
      assert.equal(data.history.length, 2)
    })

    await test('Hotel PUT ignores unexpected mass-assignment fields', async () => {
      const res = await fetch(`${BASE_URL}/api/hotels/${hotelAId}`, {
        method: 'PUT',
        headers: ownerHeaders,
        body: JSON.stringify({
          name: '=Hotel A Safe',
          id: 'hacked_id',
          role: 'owner',
          totalPaid: 999999,
        }),
      })
      assert.equal(res.status, 200)
      const data = await res.json()
      assert.equal(data.hotel.id, hotelAId)
      assert.equal(data.hotel.totalPaid, 0)
      assert.equal(data.hotel.name, '=Hotel A Safe')
    })

    let billId = ''
    await test('Bill creation recalculates totals strictly on the server in integer paise', async () => {
      const res = await fetch(`${BASE_URL}/api/bills`, {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({
          date: '2026-12-19',
          hotelId: hotelAId,
          items: [
            {
              itemName: 'Skinless Chicken',
              quantityKg: 10,
              originalRatePerKg: 300,
              discountPerKg: 40,
              finalAmount: 1, // spoofed frontend value must be ignored
            },
          ],
          finalPayableAmount: 1, // spoofed frontend value must be ignored
          advancePaid: 600,
          paymentMode: 'UPI',
        }),
      })
      assert.equal(res.status, 201)
      const data = await res.json()
      billId = data.bill.id
      assert.equal(data.bill.totalOriginalAmount, 3000)
      assert.equal(data.bill.totalDiscountAmount, 400)
      assert.equal(data.bill.finalPayableAmount, 2600)
      assert.equal(data.bill.amountPaid, 600)
      assert.equal(data.bill.remainingBalance, 2000)

      // Check Hotel A balance: Opening 2000 + Bill 2600 - Approved Paid 600 = 4000
      const hRes = await fetch(`${BASE_URL}/api/hotels/${hotelAId}`, {
        headers: { Cookie: ownerCookie },
      })
      const hData = await hRes.json()
      assert.equal(hData.hotel.outstandingBalance, 4000)
    })

    await test('Excel report export works and sets nosniff/no-store headers', async () => {
      const res = await fetch(`${BASE_URL}/api/reports?period=daily&from=2026-12-19&to=2026-12-19&export=excel`, {
        headers: { Cookie: ownerCookie },
      })
      assert.equal(res.status, 200)
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
      assert.ok((res.headers.get('content-type') || '').includes('spreadsheetml'))
      const buf = Buffer.from(await res.arrayBuffer())
      assert.ok(buf.length > 1000, 'Expected valid xlsx buffer')
    })

    await test('Owner audit logs contain recorded events without secrets', async () => {
      const res = await fetch(`${BASE_URL}/api/audit-logs?limit=20`, {
        headers: { Cookie: ownerCookie },
      })
      assert.equal(res.status, 200)
      const data = await res.json()
      assert.ok(Array.isArray(data.logs) && data.logs.length >= 4)
      const serialized = JSON.stringify(data.logs)
      assert.equal(serialized.includes(adminPass), false)
      assert.equal(serialized.includes(hotelAPass), false)
    })

    await test('WhatsApp summary endpoint calculates single-hotel bills & outstanding without double-counting', async () => {
      // Unauthenticated -> 401
      const unauth = await fetch(`${BASE_URL}/api/hotels/${hotelAId}/whatsapp-summary`)
      assert.equal(unauth.status, 401)

      // Hotel A on 2026-12-19: Opening 2000 + Bill 2600 - Advance 600 = 4000 (no double count)
      const resA = await fetch(
        `${BASE_URL}/api/hotels/${hotelAId}/whatsapp-summary?date=2026-12-19`,
        { headers: { Cookie: ownerCookie } }
      )
      assert.equal(resA.status, 200)
      const dA = await resA.json()
      assert.equal(dA.summary.hotelId, hotelAId)
      assert.equal(dA.summary.todayBillCount, 1)
      assert.equal(dA.summary.todayBillTotal, 2600)
      assert.equal(dA.summary.approvedPaymentsTotal, 600)
      assert.equal(dA.summary.outstandingBalance, 4000)
      assert.equal(JSON.stringify(dA).includes('Hotel B'), false)

      // Hotel B has 0 bills today -> todayBillTotal = 0
      const resB = await fetch(
        `${BASE_URL}/api/hotels/${hotelBId}/whatsapp-summary?date=2026-12-19`,
        { headers: { Cookie: ownerCookie } }
      )
      assert.equal(resB.status, 200)
      const dB = await resB.json()
      assert.equal(dB.summary.todayBillCount, 0)
      assert.equal(dB.summary.todayBillTotal, 0)
      assert.equal(dB.summary.outstandingBalance, 0)
    })

    // E. RBAC, Cross-Tenant Isolation, File Signature Validation & Duplicate Protection
    const loginARes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'hotel_a', password: hotelAPass }),
    })
    assert.equal(loginARes.status, 200)
    const hotelACookie = extractCookie(loginARes)

    const loginBRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'hotel_b', password: hotelBPass }),
    })
    assert.equal(loginBRes.status, 200)
    const hotelBCookie = extractCookie(loginBRes)

    await test('Hotel A cannot access owner-only routes (403 RBAC)', async () => {
      const checks = [
        fetch(`${BASE_URL}/api/rate`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Cookie: hotelACookie },
          body: JSON.stringify({ ratePerKg: 100 }),
        }),
        fetch(`${BASE_URL}/api/hotels`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: hotelACookie },
          body: JSON.stringify({ name: 'Evil Hotel', mobile: '9999999999' }),
        }),
        fetch(`${BASE_URL}/api/bills`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: hotelACookie },
          body: JSON.stringify({ hotelId: hotelAId, items: [] }),
        }),
        fetch(`${BASE_URL}/api/reports`, { headers: { Cookie: hotelACookie } }),
        fetch(`${BASE_URL}/api/audit-logs`, { headers: { Cookie: hotelACookie } }),
        fetch(`${BASE_URL}/api/hotels/${hotelAId}/whatsapp-summary`, { headers: { Cookie: hotelACookie } }),
        fetch(`${BASE_URL}/api/settings`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Cookie: hotelACookie },
          body: JSON.stringify({ shopName: 'X', shopContact: '1', shopAddress: 'Y' }),
        }),
      ]
      for (const p of checks) {
        const res = await p
        assert.equal(res.status, 403, `Expected 403 for owner-only route, got ${res.status}`)
      }
    })

    await test('Spoofed receipt file (<script> disguised as .png) is rejected by magic-byte check', async () => {
      const form = new FormData()
      form.append('amount', '500')
      form.append('paymentMode', 'UPI')
      form.append('paymentDate', '2026-12-19')
      form.append(
        'receipt',
        new File([Buffer.from('<script>alert(1)</script>')], 'fake.png', { type: 'image/png' })
      )
      const res = await fetch(`${BASE_URL}/api/payments`, {
        method: 'POST',
        headers: { Cookie: hotelACookie },
        body: form,
      })
      assert.equal(res.status, 400)
    })

    let hotelAPaymentId = ''
    let receiptUrl = ''
    await test('Valid PNG receipt upload succeeds and duplicate submissions are rejected', async () => {
      const form1 = new FormData()
      form1.append('amount', '500')
      form1.append('paymentMode', 'UPI')
      form1.append('paymentDate', '2026-12-19')
      form1.append('transactionRef', 'UTR-TEST-001')
      form1.append('receipt', new File([VALID_PNG_BUFFER], 'proof.png', { type: 'image/png' }))
      const res1 = await fetch(`${BASE_URL}/api/payments`, {
        method: 'POST',
        headers: { Cookie: hotelACookie },
        body: form1,
      })
      assert.equal(res1.status, 201)
      const d1 = await res1.json()
      hotelAPaymentId = d1.payment.id
      receiptUrl = d1.payment.receiptUrl
      assert.equal(d1.payment.approvalStatus, 'Pending')
      assert.ok(receiptUrl.startsWith('/api/payments/receipts/'))

      // Duplicate transaction ref / rapid resubmit must be rejected
      const dupRes = await fetch(`${BASE_URL}/api/payments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: hotelACookie },
        body: JSON.stringify({
          amount: 500,
          paymentMode: 'UPI',
          paymentDate: '2026-12-19',
          transactionRef: 'UTR-TEST-001',
        }),
      })
      assert.equal(dupRes.status, 400)
    })

    await test('Hotel A cannot self-approve or delete its submitted payment', async () => {
      const patchRes = await fetch(`${BASE_URL}/api/payments/${hotelAPaymentId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: hotelACookie },
        body: JSON.stringify({ decision: 'Approved' }),
      })
      assert.equal(patchRes.status, 403)

      const delRes = await fetch(`${BASE_URL}/api/payments/${hotelAPaymentId}`, {
        method: 'DELETE',
        headers: { Cookie: hotelACookie },
      })
      assert.equal(delRes.status, 405)
    })

    await test('Hotel A can download its own receipt with private/nosniff headers', async () => {
      const res = await fetch(`${BASE_URL}${receiptUrl}`, {
        headers: { Cookie: hotelACookie },
      })
      assert.equal(res.status, 200)
      assert.equal(res.headers.get('content-type'), 'image/png')
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
      assert.ok((res.headers.get('cache-control') || '').includes('no-store'))
    })

    await test('Hotel B cannot access Hotel A hotel, bill, payment, opening history, or receipt', async () => {
      const hList = await fetch(`${BASE_URL}/api/hotels`, { headers: { Cookie: hotelBCookie } })
      const hListData = await hList.json()
      assert.equal(hListData.hotels.length, 1)
      assert.equal(hListData.hotels[0].id, hotelBId)

      assert.equal(
        (await fetch(`${BASE_URL}/api/hotels/${hotelAId}`, { headers: { Cookie: hotelBCookie } })).status,
        403
      )
      assert.equal(
        (
          await fetch(`${BASE_URL}/api/hotels/${hotelAId}/opening-balance`, {
            headers: { Cookie: hotelBCookie },
          })
        ).status,
        403
      )
      assert.equal(
        (await fetch(`${BASE_URL}/api/bills/${billId}`, { headers: { Cookie: hotelBCookie } })).status,
        403
      )
      assert.equal(
        (
          await fetch(`${BASE_URL}/api/payments/${hotelAPaymentId}`, {
            headers: { Cookie: hotelBCookie },
          })
        ).status,
        403
      )
      assert.equal(
        (await fetch(`${BASE_URL}${receiptUrl}`, { headers: { Cookie: hotelBCookie } })).status,
        403
      )
    })

    await test('Android/Web Push device registration supports multi-device per hotel, deduplicates, dispatches on rate change only, and isolates tenants', async () => {
      assert.equal((await fetch(`${BASE_URL}/api/push/status`)).status, 401)

      const fakeP256dh = Buffer.from(crypto.randomBytes(65)).toString('base64url')
      const fakeAuth = Buffer.from(crypto.randomBytes(16)).toString('base64url')
      const epA1 = 'https://fcm.googleapis.com/fcm/send/test-hotel-a-device-1'
      const epA2 = 'https://fcm.googleapis.com/fcm/send/test-hotel-a-device-2'
      const epB1 = 'https://fcm.googleapis.com/fcm/send/test-hotel-b-device-1'

      // Reject non-HTTPS endpoint
      const badEp = await fetch(`${BASE_URL}/api/push/subscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: hotelACookie },
        body: JSON.stringify({
          endpoint: 'http://insecure.example/push',
          keys: { p256dh: fakeP256dh, auth: fakeAuth },
        }),
      })
      assert.equal(badEp.status, 400)

      // Owner can register an owner push device (isolated from hotel rate alerts)
      const epOwner = 'https://fcm.googleapis.com/fcm/send/test-owner-device-1'
      const ownerSub = await fetch(`${BASE_URL}/api/push/subscribe`, {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({
          endpoint: epOwner,
          keys: { p256dh: fakeP256dh, auth: fakeAuth },
          deviceLabel: 'Owner Android',
        }),
      })
      assert.equal(ownerSub.status, 201)

      // Register 2 Android devices for Hotel A + duplicate re-register of device 1
      for (const ep of [epA1, epA2, epA1]) {
        const res = await fetch(`${BASE_URL}/api/push/subscribe`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: hotelACookie },
          body: JSON.stringify({
            endpoint: ep,
            keys: { p256dh: fakeP256dh, auth: fakeAuth },
            deviceLabel: 'Android Phone',
          }),
        })
        assert.equal(res.status, 201)
      }

      // Register 1 device for Hotel B
      const resB = await fetch(`${BASE_URL}/api/push/subscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: hotelBCookie },
        body: JSON.stringify({
          endpoint: epB1,
          keys: { p256dh: fakeP256dh, auth: fakeAuth },
        }),
      })
      assert.equal(resB.status, 201)

      const statusA = await (
        await fetch(`${BASE_URL}/api/push/status?endpoint=${encodeURIComponent(epA1)}`, {
          headers: { Cookie: hotelACookie },
        })
      ).json()
      assert.equal(statusA.subscribedThisDevice, true)
      assert.equal(statusA.activeDeviceCount, 2)

      // Shop Owner updates rate -> targets all 3 active devices
      const rateChange = await fetch(`${BASE_URL}/api/rate`, {
        method: 'PUT',
        headers: ownerHeaders,
        body: JSON.stringify({ ratePerKg: 325 }),
      })
      assert.equal(rateChange.status, 200)
      const rcData = await rateChange.json()
      assert.equal(rcData.pushDelivery.configured, true)
      assert.equal(rcData.pushDelivery.skippedDuplicate, false)
      assert.equal(rcData.pushDelivery.targeted, 3)

      // Submitting the exact same rate again skips duplicate push notifications
      const sameRate = await fetch(`${BASE_URL}/api/rate`, {
        method: 'PUT',
        headers: ownerHeaders,
        body: JSON.stringify({ ratePerKg: 325 }),
      })
      assert.equal(sameRate.status, 200)
      const srData = await sameRate.json()
      assert.equal(srData.pushDelivery.skippedDuplicate, true)
      assert.equal(srData.pushDelivery.targeted, 0)

      // Hotel B cannot delete Hotel A's subscription
      const crossDel = await (
        await fetch(`${BASE_URL}/api/push/subscribe`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json', Cookie: hotelBCookie },
          body: JSON.stringify({ endpoint: epA1 }),
        })
      ).json()
      assert.equal(crossDel.removed, false)

      // Hotel A can unregister its own device
      const ownDel = await (
        await fetch(`${BASE_URL}/api/push/subscribe`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json', Cookie: hotelACookie },
          body: JSON.stringify({ endpoint: epA1 }),
        })
      ).json()
      assert.equal(ownDel.removed, true)
    })

    await test('Hotel order requests allow 30-min edits, enforce lock after review/expiry, and let Owner adjust final qty', async () => {
      // Create order as Hotel A
      const createRes = await fetch(`${BASE_URL}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: hotelACookie },
        body: JSON.stringify({
          orderDate: '2026-12-21',
          items: [{ itemName: 'Skinless Chicken', requestedQuantityKg: 15 }],
          notes: 'Morning delivery',
        }),
      })
      assert.equal(createRes.status, 201)
      const created = (await createRes.json()).order
      assert.equal(created.status, 'Submitted')
      assert.equal(created.isLocked, false)
      assert.ok(created.remainingEditSeconds > 1700 && created.remainingEditSeconds <= 1800)

      // Hotel A edits within 30-minute window — original 30-min deadline must NOT restart
      const editRes = await fetch(`${BASE_URL}/api/orders/${created.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: hotelACookie },
        body: JSON.stringify({
          items: [{ itemName: 'Skinless Chicken', requestedQuantityKg: 18 }],
          notes: 'Updated before 30m',
        }),
      })
      assert.equal(editRes.status, 200)
      const edited = (await editRes.json()).order
      assert.equal(edited.items[0].requestedQuantityKg, 18)
      assert.equal(edited.submittedAt, created.submittedAt)
      assert.equal(edited.editDeadlineAt, created.editDeadlineAt)

      // GET /api/orders includes serverNow for server-clock countdown
      const listRes = await (await fetch(`${BASE_URL}/api/orders`, { headers: { Cookie: hotelACookie } })).json()
      assert.ok(listRes.serverNow, 'serverNow must be returned')

      // Hotel B cannot read or edit Hotel A's order
      assert.equal(
        (await fetch(`${BASE_URL}/api/orders/${created.id}`, { headers: { Cookie: hotelBCookie } })).status,
        403
      )

      // Hotel A cannot self-adjust final qty via PATCH
      assert.equal(
        (
          await fetch(`${BASE_URL}/api/orders/${created.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', Cookie: hotelACookie },
            body: JSON.stringify({ items: [{ id: edited.items[0].id, finalQuantityKg: 99 }] }),
          })
        ).status,
        403
      )

      // Owner adjusts final quantity and locks order
      const revRes = await fetch(`${BASE_URL}/api/orders/${created.id}`, {
        method: 'PATCH',
        headers: ownerHeaders,
        body: JSON.stringify({
          items: [{ id: edited.items[0].id, finalQuantityKg: 17.5 }],
          status: 'Locked',
        }),
      })
      assert.equal(revRes.status, 200)
      const reviewed = (await revRes.json()).order
      assert.equal(reviewed.status, 'Locked')
      assert.equal(reviewed.isLocked, true)
      assert.equal(reviewed.items[0].requestedQuantityKg, 18)
      assert.equal(reviewed.items[0].finalQuantityKg, 17.5)

      // Hotel A cannot edit or cancel after lock
      const lockedEdit = await fetch(`${BASE_URL}/api/orders/${created.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: hotelACookie },
        body: JSON.stringify({
          items: [{ itemName: 'Skinless Chicken', requestedQuantityKg: 25 }],
        }),
      })
      assert.equal(lockedEdit.status, 403)

      const lockedCancel = await fetch(`${BASE_URL}/api/orders/${created.id}`, {
        method: 'DELETE',
        headers: { Cookie: hotelACookie },
      })
      assert.equal(lockedCancel.status, 403)

      // Hotel A can cancel an open order within the 30-minute window
      const open2 = (
        await (
          await fetch(`${BASE_URL}/api/orders`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: hotelACookie },
            body: JSON.stringify({ items: [{ itemName: 'Boneless', requestedQuantityKg: 5 }] }),
          })
        ).json()
      ).order
      const cancelOk = await fetch(`${BASE_URL}/api/orders/${open2.id}`, {
        method: 'DELETE',
        headers: { Cookie: hotelACookie },
      })
      assert.equal(cancelOk.status, 200)
      assert.equal((await cancelOk.json()).order.status, 'Cancelled')
    })

    await test('Path traversal attempt on receipt download endpoint is rejected', async () => {
      const res = await fetch(`${BASE_URL}/api/payments/receipts/..%2F..%2F.env.local`, {
        headers: { Cookie: ownerCookie },
      })
      assert.ok(res.status === 400 || res.status === 404, `Expected 400/404, got ${res.status}`)
    })

    // F. Approval, Balance Recalculation & Logout Session Revocation
    await test('Owner approves Hotel A payment and balance recalculates to 3500', async () => {
      const appRes = await fetch(`${BASE_URL}/api/payments/${hotelAPaymentId}`, {
        method: 'PATCH',
        headers: ownerHeaders,
        body: JSON.stringify({ decision: 'Approved' }),
      })
      assert.equal(appRes.status, 200)

      const hRes = await fetch(`${BASE_URL}/api/hotels/${hotelAId}`, {
        headers: { Cookie: ownerCookie },
      })
      const hData = await hRes.json()
      assert.equal(hData.hotel.totalPaid, 1100) // 600 bill advance + 500 approved payment
      assert.equal(hData.hotel.outstandingBalance, 3500) // 2000 opening + 2600 bill - 1100 paid
    })

    await test('Logout revokes local session token immediately', async () => {
      const logoutRes = await fetch(`${BASE_URL}/api/auth/logout`, {
        method: 'POST',
        headers: { Cookie: hotelBCookie },
      })
      assert.equal(logoutRes.status, 200)
      const afterLogout = await fetch(`${BASE_URL}/api/dashboard`, {
        headers: { Cookie: hotelBCookie },
      })
      assert.equal(afterLogout.status, 401)
    })

    // G. Rate Limiting & Restart Persistence
    await test('Login rate limiter triggers 429 Too Many Requests with Retry-After', async () => {
      let saw429 = false
      for (let i = 0; i < 25; i++) {
        const res = await fetch(`${BASE_URL}/api/auth/login`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Forwarded-For': '198.51.100.77',
          },
          body: JSON.stringify({ username: 'ratelimit_user', password: 'wrong' }),
        })
        if (res.status === 429) {
          assert.ok(res.headers.get('retry-after'), 'Retry-After header required')
          saw429 = true
          break
        }
      }
      assert.equal(saw429, true, 'Expected 429 response from login rate limiter')
    })

    // Restart server to verify persistence across process restarts
    await stopServer(server)
    server = startServer()
    await waitForServer()

    await test('All hotels, opening balances, bills, and approved payments persist after server restart', async () => {
      const reLogin = await fetch(`${BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': '203.0.113.10',
        },
        body: JSON.stringify({ username: 'admin', password: adminPass }),
      })
      assert.equal(reLogin.status, 200)
      const freshCookie = extractCookie(reLogin)
      const hRes = await fetch(`${BASE_URL}/api/hotels/${hotelAId}`, {
        headers: { Cookie: freshCookie },
      })
      assert.equal(hRes.status, 200)
      const hData = await hRes.json()
      assert.equal(hData.hotel.openingBalance, 2000)
      assert.equal(hData.hotel.totalBills, 1)
      assert.equal(hData.hotel.totalPaid, 1100)
      assert.equal(hData.hotel.outstandingBalance, 3500)
    })

    await test('Invoice historical outstanding balance snapshot remains immutable after payments and new bills', async () => {
      const reLogin = await fetch(`${BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': '203.0.113.11',
        },
        body: JSON.stringify({ username: 'admin', password: adminPass }),
      })
      assert.equal(reLogin.status, 200)
      const freshCookie = extractCookie(reLogin)
      const headers = { 'Content-Type': 'application/json', Cookie: freshCookie }

      // 1. Register a fresh hotel with ₹5,000 opening balance
      const snapHotelRes = await fetch(`${BASE_URL}/api/hotels`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'Snapshot Test Hotel',
          ownerName: 'Snap Owner',
          mobile: '9876501234',
          openingBalance: 5000,
        }),
      })
      assert.equal(snapHotelRes.status, 201)
      const snapHotelData = await snapHotelRes.json()
      const snapHotelId = snapHotelData.hotel.id

      // 2. Create first invoice for ₹10,000 -> total outstanding at creation = ₹15,000
      const bill1Res = await fetch(`${BASE_URL}/api/bills`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          hotelId: snapHotelId,
          date: '2026-12-28',
          items: [{ itemName: 'Boneless Chicken', quantityKg: 50, originalRatePerKg: 200, discountPerKg: 0 }],
          advancePaid: 0,
          paymentMode: 'Credit',
        }),
      })
      assert.equal(bill1Res.status, 201)
      const bill1Data = await bill1Res.json()
      const bill1Id = bill1Data.bill.id
      assert.equal(bill1Data.bill.previousOutstandingBalance, 5000)
      assert.equal(bill1Data.bill.finalPayableAmount, 10000)
      assert.equal(bill1Data.bill.outstandingBalanceSnapshot, 15000)

      // 3. Make a payment of ₹5,000 -> live outstanding becomes ₹10,000
      const payRes = await fetch(`${BASE_URL}/api/payments`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          hotelId: snapHotelId,
          amount: 5000,
          paymentDate: '2026-12-28',
          paymentMode: 'Cash',
          notes: 'Partial settlement',
        }),
      })
      assert.equal(payRes.status, 201)

      const liveHotelRes = await fetch(`${BASE_URL}/api/hotels/${snapHotelId}`, {
        headers: { Cookie: freshCookie },
      })
      const liveHotelData = await liveHotelRes.json()
      assert.equal(liveHotelData.hotel.outstandingBalance, 10000)

      // 4. Reopen original invoice -> must still display ₹15,000 snapshot
      const reopenRes = await fetch(`${BASE_URL}/api/bills/${bill1Id}`, {
        headers: { Cookie: freshCookie },
      })
      assert.equal(reopenRes.status, 200)
      const reopenData = await reopenRes.json()
      assert.equal(reopenData.bill.previousOutstandingBalance, 5000)
      assert.equal(reopenData.bill.outstandingBalanceSnapshot, 15000)

      // 5. Create second invoice for ₹4,000 -> captures ₹10,000 prev outstanding & ₹14,000 total due
      const bill2Res = await fetch(`${BASE_URL}/api/bills`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          hotelId: snapHotelId,
          date: '2026-12-28',
          items: [{ itemName: 'Curry Chicken', quantityKg: 20, originalRatePerKg: 200, discountPerKg: 0 }],
          advancePaid: 0,
          paymentMode: 'Credit',
        }),
      })
      assert.equal(bill2Res.status, 201)
      const bill2Data = await bill2Res.json()
      assert.equal(bill2Data.bill.previousOutstandingBalance, 10000)
      assert.equal(bill2Data.bill.finalPayableAmount, 4000)
      assert.equal(bill2Data.bill.outstandingBalanceSnapshot, 14000)

      // 6. Verify original invoice snapshot is still ₹15,000
      const reopenAgainRes = await fetch(`${BASE_URL}/api/bills/${bill1Id}`, {
        headers: { Cookie: freshCookie },
      })
      const reopenAgainData = await reopenAgainRes.json()
      assert.equal(reopenAgainData.bill.outstandingBalanceSnapshot, 15000)
    })
  } finally {
    await stopServer(server)
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed (total ${passed + failed})\n`)
  if (failed > 0) {
    process.exit(1)
  }
}

run().catch((err) => {
  console.error('Fatal test runner error:', err)
  process.exit(1)
})
