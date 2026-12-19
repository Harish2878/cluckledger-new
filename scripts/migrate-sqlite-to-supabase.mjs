#!/usr/bin/env node
/**
 * Read-only SQLite -> Supabase PostgreSQL + Supabase Auth + Storage Migrator
 *
 * Safely preserves all existing hotels, hotel discounts, owner & hotel logins,
 * daily paper rates & history, bill sequence, historical bills & items,
 * payment records, approval statuses, and uploaded receipt proofs.
 *
 * Usage:
 *   node scripts/migrate-sqlite-to-supabase.mjs --dry-run
 *   node scripts/migrate-sqlite-to-supabase.mjs --db=./data/chicken_shop.db
 */

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { createClient } from '@supabase/supabase-js'

const __filename = fileURLToPath(import.meta.url)
const PROJECT_ROOT = path.resolve(path.dirname(__filename), '..')

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return
  const lines = fs.readFileSync(filePath, 'utf-8').split(/\r?\n/)
  for (const raw of lines) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const eqIdx = line.indexOf('=')
    if (eqIdx === -1) continue
    const key = line.slice(0, eqIdx).trim()
    let val = line.slice(eqIdx + 1).trim()
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1)
    }
    if (!process.env[key]) {
      process.env[key] = val
    }
  }
}

loadEnvFile(path.join(PROJECT_ROOT, '.env.local'))
loadEnvFile(path.join(PROJECT_ROOT, '.env'))
loadEnvFile(path.join(process.cwd(), '.env.local'))

const args = process.argv.slice(2)
const isDryRun = args.includes('--dry-run')
const dbArg = args.find((a) => a.startsWith('--db='))
const sqlitePath = dbArg
  ? path.resolve(process.cwd(), dbArg.slice('--db='.length))
  : path.join(PROJECT_ROOT, 'data', 'chicken_shop.db')
const receiptsDir = path.join(path.dirname(sqlitePath), 'receipts')

if (!fs.existsSync(sqlitePath)) {
  console.error(`SQLite database not found at: ${sqlitePath}`)
  process.exit(1)
}

// Open strictly read-only so existing SQLite data is NEVER altered or overwritten
const sqlite = new DatabaseSync(sqlitePath, { readOnly: true })

function safeAll(sql) {
  try {
    return sqlite.prepare(sql).all()
  } catch {
    return []
  }
}

const hotels = safeAll('SELECT * FROM hotels ORDER BY created_at ASC')
// Read profile columns only — never migrate legacy password_hash or reset_code
const users = safeAll(
  'SELECT id, username, email, full_name, role, hotel_id, shop_name, shop_contact, shop_address, created_at FROM users ORDER BY created_at ASC'
)
const dailyRates = safeAll('SELECT * FROM daily_rate ORDER BY id ASC')
const rateHistory = safeAll('SELECT * FROM daily_rate_history ORDER BY updated_at ASC')
const billSeqRows = safeAll('SELECT * FROM bill_sequence ORDER BY id ASC')
const bills = safeAll('SELECT * FROM bills ORDER BY created_at ASC')
const billItems = safeAll('SELECT * FROM bill_items ORDER BY bill_id ASC, item_no ASC')
const payments = safeAll('SELECT * FROM payments ORDER BY created_at ASC')
const appMeta = safeAll('SELECT * FROM app_meta')

const receiptFiles = fs.existsSync(receiptsDir)
  ? fs.readdirSync(receiptsDir).filter((f) => fs.statSync(path.join(receiptsDir, f)).isFile())
  : []

console.log('=== CluckLedger SQLite Read-Only Snapshot ===')
console.log(`Source DB          : ${sqlitePath}`)
console.log(`Hotels             : ${hotels.length}`)
console.log(`Users              : ${users.length}`)
console.log(`Daily Rate rows    : ${dailyRates.length}`)
console.log(`Rate History rows  : ${rateHistory.length}`)
console.log(`Bill Sequence rows : ${billSeqRows.length}`)
console.log(`Bills              : ${bills.length}`)
console.log(`Bill Items         : ${billItems.length}`)
console.log(`Payments           : ${payments.length}`)
console.log(`App Meta           : ${appMeta.length}`)
console.log(`Receipt Files      : ${receiptFiles.length}`)

if (isDryRun) {
  console.log('\n[DRY-RUN COMPLETE] No changes were made to SQLite or Supabase.')
  sqlite.close()
  process.exit(0)
}

const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '').trim()
const serviceKey = (
  process.env.SUPABASE_SECRET_KEY ||
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  ''
).trim()

if (!supabaseUrl || !serviceKey) {
  console.error(
    '\nMissing NEXT_PUBLIC_SUPABASE_URL or server-side SUPABASE_SERVICE_ROLE_KEY / SUPABASE_SECRET_KEY in environment (.env.local).'
  )
  sqlite.close()
  process.exit(1)
}

const sb = createClient(supabaseUrl, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
})

function mustOk(res, step) {
  if (res.error) {
    throw new Error(`[${step}] ${res.error.message}`)
  }
  return res.data
}

async function ensureAuthUserForProfile(userRow) {
  if (userRow.auth_user_id) return userRow.auth_user_id

  // Check if auth user already exists by email
  let page = 1
  while (true) {
    const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 200 })
    if (error) throw new Error(`[listUsers] ${error.message}`)
    const match = data.users.find(
      (u) => (u.email || '').toLowerCase() === String(userRow.email).toLowerCase()
    )
    if (match) {
      return match.id
    }
    if (data.users.length < 200) break
    page += 1
  }

  // Provision genuine Supabase Auth account (legacy password hashes are NOT migrated).
  // Owner gets INITIAL_ADMIN_PASSWORD (default: admin123); hotel accounts get
  // INITIAL_HOTEL_PASSWORD or a fresh random password (owner can reset anytime in Hotels).
  const initialPassword =
    userRow.role === 'owner'
      ? (process.env.INITIAL_ADMIN_PASSWORD || 'admin123')
      : (process.env.INITIAL_HOTEL_PASSWORD || `Cluck#${crypto.randomBytes(8).toString('hex')}`)

  const { data: created, error: createErr } = await sb.auth.admin.createUser({
    email: userRow.email,
    password: initialPassword,
    email_confirm: true,
    user_metadata: {
      app_user_id: userRow.id,
      username: userRow.username,
      role: userRow.role,
      hotel_id: userRow.hotel_id || null,
    },
  })

  if (createErr) {
    throw new Error(`[createUser ${userRow.username}] ${createErr.message}`)
  }
  if (userRow.role === 'hotel' && !process.env.INITIAL_HOTEL_PASSWORD) {
    console.log(
      `Provisioned Supabase Auth user for hotel "${userRow.username}" — set their login password in Hotels -> Edit.`
    )
  }
  return created.user.id
}

async function runMigration() {
  // 1. Hotels
  if (hotels.length > 0) {
    const payload = hotels.map((h) => ({
      id: h.id,
      name: h.name,
      owner_name: h.owner_name || '',
      mobile: h.mobile,
      address: h.address || '',
      default_discount_paise: Number(h.default_discount_paise || 0),
      notes: h.notes || null,
      created_at: h.created_at,
      updated_at: h.updated_at || h.created_at,
    }))
    mustOk(await sb.from('hotels').upsert(payload, { onConflict: 'id' }), 'hotels.upsert')
    console.log(`Migrated ${payload.length} hotels.`)
  }

  // 2. Users + Supabase Auth linking (no password_hash or reset_code stored in public.users)
  for (const u of users) {
    const { data: existingProfile } = await sb
      .from('users')
      .select('auth_user_id')
      .eq('id', u.id)
      .maybeSingle()

    const authUid = existingProfile?.auth_user_id || (await ensureAuthUserForProfile(u))

    mustOk(
      await sb.from('users').upsert(
        {
          id: u.id,
          auth_user_id: authUid,
          username: u.username,
          email: u.email,
          full_name: u.full_name,
          role: u.role === 'hotel' ? 'hotel' : 'owner',
          hotel_id: u.hotel_id || null,
          shop_name: u.shop_name,
          shop_contact: u.shop_contact,
          shop_address: u.shop_address,
          created_at: u.created_at,
          updated_at: u.created_at,
        },
        { onConflict: 'id' }
      ),
      `users.upsert(${u.username})`
    )
  }
  console.log(`Migrated ${users.length} users and linked genuine Supabase Auth accounts.`)

  // 3. Daily Paper Rate & History
  if (dailyRates.length > 0) {
    const r = dailyRates[0]
    mustOk(
      await sb.from('daily_rates').upsert(
        {
          id: 1,
          rate_paise: Number(r.rate_paise),
          updated_by_id: r.updated_by_id || 'user_owner_1',
          updated_by_name: r.updated_by_name || 'Shop Owner',
          updated_at: r.updated_at,
        },
        { onConflict: 'id' }
      ),
      'daily_rates.upsert'
    )
    console.log(`Migrated active daily paper rate: ₹${(Number(r.rate_paise) / 100).toFixed(2)} / KG.`)
  }

  if (rateHistory.length > 0) {
    const payload = rateHistory.map((r) => ({
      id: r.id,
      rate_paise: Number(r.rate_paise),
      previous_rate_paise:
        r.previous_rate_paise !== null && r.previous_rate_paise !== undefined
          ? Number(r.previous_rate_paise)
          : null,
      updated_by_id: r.updated_by_id || 'user_owner_1',
      updated_by_name: r.updated_by_name || 'Shop Owner',
      updated_at: r.updated_at,
    }))
    mustOk(await sb.from('daily_rate_history').upsert(payload, { onConflict: 'id' }), 'daily_rate_history.upsert')
    console.log(`Migrated ${payload.length} daily rate history records.`)
  }

  // 4. Bills & Line Items
  if (bills.length > 0) {
    const payload = bills.map((b) => ({
      id: b.id,
      bill_no: b.bill_no,
      bill_date: b.bill_date,
      hotel_id: b.hotel_id,
      hotel_name: b.hotel_name,
      hotel_owner_name: b.hotel_owner_name || '',
      hotel_mobile: b.hotel_mobile || '',
      hotel_address: b.hotel_address || '',
      hotel_default_discount_paise: Number(b.hotel_default_discount_paise || 0),
      bill_discount_override_paise:
        b.bill_discount_override_paise !== null && b.bill_discount_override_paise !== undefined
          ? Number(b.bill_discount_override_paise)
          : null,
      total_quantity_grams: Number(b.total_quantity_grams),
      total_original_paise: Number(b.total_original_paise),
      total_discount_paise: Number(b.total_discount_paise),
      final_payable_paise: Number(b.final_payable_paise),
      amount_paid_paise: Number(b.amount_paid_paise || 0),
      remaining_balance_paise: Number(b.remaining_balance_paise || 0),
      payment_status: b.payment_status,
      payment_mode: b.payment_mode || 'Cash',
      notes: b.notes || null,
      created_at: b.created_at,
      updated_at: b.updated_at || b.created_at,
    }))
    mustOk(await sb.from('bills').upsert(payload, { onConflict: 'id' }), 'bills.upsert')
    console.log(`Migrated ${payload.length} bills.`)
  }

  if (billItems.length > 0) {
    const payload = billItems.map((it) => ({
      id: it.id,
      bill_id: it.bill_id,
      item_no: Number(it.item_no),
      item_name: it.item_name,
      quantity_grams: Number(it.quantity_grams),
      original_rate_paise: Number(it.original_rate_paise),
      discount_paise: Number(it.discount_paise),
      final_rate_paise: Number(it.final_rate_paise),
      original_amount_paise: Number(it.original_amount_paise),
      total_discount_paise: Number(it.total_discount_paise),
      final_amount_paise: Number(it.final_amount_paise),
    }))
    mustOk(await sb.from('bill_items').upsert(payload, { onConflict: 'id' }), 'bill_items.upsert')
    console.log(`Migrated ${payload.length} bill items.`)
  }

  // 5. Payments
  if (payments.length > 0) {
    const payload = payments.map((p) => ({
      id: p.id,
      bill_id: p.bill_id || null,
      bill_no: p.bill_no || null,
      hotel_id: p.hotel_id,
      hotel_name: p.hotel_name,
      amount_paise: Number(p.amount_paise),
      payment_date: p.payment_date,
      payment_mode: p.payment_mode || 'Cash',
      transaction_ref: p.transaction_ref || null,
      notes: p.notes || null,
      approval_status: p.approval_status || 'Approved',
      submitted_by_role: p.submitted_by_role || 'owner',
      submitted_by_name: p.submitted_by_name || 'Shop Owner',
      receipt_url: p.receipt_url || null,
      receipt_name: p.receipt_name || null,
      approved_at: p.approved_at || null,
      approved_by_name: p.approved_by_name || null,
      rejection_reason: p.rejection_reason || null,
      created_at: p.created_at,
    }))
    mustOk(await sb.from('payments').upsert(payload, { onConflict: 'id' }), 'payments.upsert')
    console.log(`Migrated ${payload.length} payment records.`)
  }

  // 6. Preserve monotonic bill_sequence
  const localSeq = billSeqRows.length > 0 ? Number(billSeqRows[0].last_seq || 1000) : 1000
  const maxBillSeq = bills.reduce((acc, b) => {
    const m = String(b.bill_no || '').match(/-(\d+)$/)
    return m ? Math.max(acc, Number(m[1])) : acc
  }, 1000)
  const { data: remoteSeqRow } = await sb.from('bill_sequence').select('last_seq').eq('id', 1).maybeSingle()
  const remoteSeq = remoteSeqRow ? Number(remoteSeqRow.last_seq || 1000) : 1000
  const nextSafeSeq = Math.max(localSeq, maxBillSeq, remoteSeq)
  mustOk(
    await sb.from('bill_sequence').upsert({ id: 1, last_seq: nextSafeSeq }, { onConflict: 'id' }),
    'bill_sequence.upsert'
  )
  console.log(`Synchronized bill_sequence to ${nextSafeSeq}.`)

  // 7. App Meta
  if (appMeta.length > 0) {
    mustOk(await sb.from('app_meta').upsert(appMeta, { onConflict: 'key' }), 'app_meta.upsert')
  }

  // 8. Receipt Files -> Private Supabase Storage Bucket
  for (const filename of receiptFiles) {
    const fileBuf = fs.readFileSync(path.join(receiptsDir, filename))
    const ext = path.extname(filename).toLowerCase()
    const contentType =
      ext === '.png'
        ? 'image/png'
        : ext === '.webp'
          ? 'image/webp'
          : ext === '.pdf'
            ? 'application/pdf'
            : 'image/jpeg'

    const { error: uploadErr } = await sb.storage
      .from('payment-receipts')
      .upload(filename, fileBuf, { contentType, upsert: true })
    if (uploadErr) {
      throw new Error(`[storage.upload ${filename}] ${uploadErr.message}`)
    }
  }
  if (receiptFiles.length > 0) {
    console.log(`Uploaded ${receiptFiles.length} receipt proofs to Supabase Storage.`)
  }

  console.log('\nMigration completed successfully! Original SQLite database was left untouched.')
}

runMigration()
  .catch((err) => {
    console.error('Migration failed:', err)
    process.exitCode = 1
  })
  .finally(() => {
    sqlite.close()
  })
