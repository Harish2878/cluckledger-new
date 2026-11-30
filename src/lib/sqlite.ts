import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import {
  Bill,
  BillItem,
  DailyRateHistoryItem,
  DailyRateInfo,
  DashboardSummary,
  Hotel,
  HotelBalanceSummary,
  HotelPortalSummary,
  HotelReportRow,
  PaymentApprovalStatus,
  PaymentMode,
  PaymentRecord,
  PaymentStatus,
  ReportData,
  User,
  UserRole,
} from '@/types'
import {
  calculateBillItem,
  derivePaymentStatus,
  getISTDate,
  gramsToKg,
  kgToGrams,
  paiseToRupees,
  rupeesToPaise,
} from './calculations'
import { hashPassword, verifyPassword } from './auth'
import { broadcastDailyRate, broadcastPaymentUpdate } from './rate-bus'
import {
  DEFAULT_SHOP_ADDRESS,
  DEFAULT_SHOP_CONTACT,
  DEFAULT_SHOP_NAME,
} from './branding'

function resolveDataDir(): string {
  if (process.env.DATA_DIR) {
    return process.env.DATA_DIR
  }

  // Detect serverless hosting environments (Vercel, AWS Lambda, Netlify, etc.)
  const isServerless = Boolean(
    process.env.VERCEL ||
    process.env.AWS_LAMBDA_FUNCTION_NAME ||
    process.env.NETLIFY ||
    process.env.NOW_REGION
  )

  if (isServerless) {
    return path.join(os.tmpdir(), 'chicken-shop-data')
  }

  // Local development or persistent server environment
  const localDir = path.join(process.cwd(), 'data')
  try {
    if (!fs.existsSync(localDir)) {
      fs.mkdirSync(localDir, { recursive: true })
    }
    return localDir
  } catch {
    // Fallback if localDir is read-only
    return path.join(os.tmpdir(), 'chicken-shop-data')
  }
}

function getDbPath(): string {
  if (process.env.DATABASE_PATH) {
    return process.env.DATABASE_PATH
  }
  const dir = resolveDataDir()
  if (!fs.existsSync(dir)) {
    try {
      fs.mkdirSync(dir, { recursive: true })
    } catch {
      return path.join(os.tmpdir(), 'chicken_shop.db')
    }
  }
  return path.join(dir, 'chicken_shop.db')
}

const globalForSqlite = globalThis as unknown as {
  __CHICKEN_SHOP_SQLITE__?: DatabaseSync
}

function getConnection(): DatabaseSync {
  if (globalForSqlite.__CHICKEN_SHOP_SQLITE__) {
    return globalForSqlite.__CHICKEN_SHOP_SQLITE__
  }

  const dbPath = getDbPath()
  const db = new DatabaseSync(dbPath)
  db.exec('PRAGMA foreign_keys = ON;')
  try {
    db.exec('PRAGMA journal_mode = WAL;')
  } catch {
    db.exec('PRAGMA journal_mode = DELETE;')
  }

  initSchema(db)
  seedInitialData(db)

  globalForSqlite.__CHICKEN_SHOP_SQLITE__ = db
  return db
}

function initSchema(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'owner',
      password_hash TEXT NOT NULL,
      reset_code TEXT,
      shop_name TEXT NOT NULL DEFAULT 'Sri Kanakadurga Chicken Center',
      shop_contact TEXT NOT NULL DEFAULT '99489 26828',
      shop_address TEXT NOT NULL DEFAULT 'Bandlamudi Complex, Near Narayana college Amaravathi Road, Guntur, Andhra Pradesh, India.',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS hotels (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      owner_name TEXT NOT NULL DEFAULT '',
      mobile TEXT NOT NULL,
      address TEXT NOT NULL DEFAULT '',
      default_discount_paise INTEGER NOT NULL DEFAULT 0,
      notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bill_sequence (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      last_seq INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bills (
      id TEXT PRIMARY KEY,
      bill_no TEXT UNIQUE NOT NULL,
      bill_date TEXT NOT NULL,
      hotel_id TEXT NOT NULL,
      hotel_name TEXT NOT NULL,
      hotel_owner_name TEXT NOT NULL DEFAULT '',
      hotel_mobile TEXT NOT NULL DEFAULT '',
      hotel_address TEXT NOT NULL DEFAULT '',
      hotel_default_discount_paise INTEGER NOT NULL DEFAULT 0,
      bill_discount_override_paise INTEGER,
      total_quantity_grams INTEGER NOT NULL,
      total_original_paise INTEGER NOT NULL,
      total_discount_paise INTEGER NOT NULL,
      final_payable_paise INTEGER NOT NULL,
      amount_paid_paise INTEGER NOT NULL,
      remaining_balance_paise INTEGER NOT NULL,
      payment_status TEXT NOT NULL,
      payment_mode TEXT NOT NULL,
      notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bill_items (
      id TEXT PRIMARY KEY,
      bill_id TEXT NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
      item_no INTEGER NOT NULL,
      item_name TEXT NOT NULL,
      quantity_grams INTEGER NOT NULL,
      original_rate_paise INTEGER NOT NULL,
      discount_paise INTEGER NOT NULL,
      final_rate_paise INTEGER NOT NULL,
      original_amount_paise INTEGER NOT NULL,
      total_discount_paise INTEGER NOT NULL,
      final_amount_paise INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY,
      bill_id TEXT REFERENCES bills(id) ON DELETE SET NULL,
      bill_no TEXT,
      hotel_id TEXT NOT NULL,
      hotel_name TEXT NOT NULL,
      amount_paise INTEGER NOT NULL,
      payment_date TEXT NOT NULL,
      payment_mode TEXT NOT NULL,
      transaction_ref TEXT,
      notes TEXT,
      approval_status TEXT NOT NULL DEFAULT 'Approved',
      submitted_by_role TEXT NOT NULL DEFAULT 'owner',
      submitted_by_name TEXT NOT NULL DEFAULT 'Shop Owner',
      receipt_url TEXT,
      receipt_name TEXT,
      approved_at TEXT,
      approved_by_name TEXT,
      rejection_reason TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS daily_rate (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      rate_paise INTEGER NOT NULL,
      updated_by_id TEXT NOT NULL,
      updated_by_name TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS daily_rate_history (
      id TEXT PRIMARY KEY,
      rate_paise INTEGER NOT NULL,
      previous_rate_paise INTEGER,
      updated_by_id TEXT NOT NULL,
      updated_by_name TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_bills_date ON bills(bill_date);
    CREATE INDEX IF NOT EXISTS idx_bills_hotel ON bills(hotel_id);
    CREATE INDEX IF NOT EXISTS idx_bills_status ON bills(payment_status);
    CREATE INDEX IF NOT EXISTS idx_bill_items_bill ON bill_items(bill_id);
    CREATE INDEX IF NOT EXISTS idx_payments_hotel ON payments(hotel_id);
    CREATE INDEX IF NOT EXISTS idx_payments_bill ON payments(bill_id);
    CREATE INDEX IF NOT EXISTS idx_rate_history_at ON daily_rate_history(updated_at);
  `)

  // Safe migration for hotel_id on users table
  const userCols = db.prepare('PRAGMA table_info(users)').all() as { name: string }[]
  if (!userCols.some((c) => c.name === 'hotel_id')) {
    db.exec('ALTER TABLE users ADD COLUMN hotel_id TEXT;')
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_users_hotel ON users(hotel_id);')

  // Safe migration for two-way payment approval & receipt columns on payments table
  const payCols = db.prepare('PRAGMA table_info(payments)').all() as { name: string }[]
  const ensurePayCol = (col: string, defSql: string) => {
    if (!payCols.some((c) => c.name === col)) {
      db.exec(`ALTER TABLE payments ADD COLUMN ${col} ${defSql};`)
    }
  }
  ensurePayCol('approval_status', "TEXT NOT NULL DEFAULT 'Approved'")
  ensurePayCol('submitted_by_role', "TEXT NOT NULL DEFAULT 'owner'")
  ensurePayCol('submitted_by_name', "TEXT NOT NULL DEFAULT 'Shop Owner'")
  ensurePayCol('receipt_url', 'TEXT')
  ensurePayCol('receipt_name', 'TEXT')
  ensurePayCol('approved_at', 'TEXT')
  ensurePayCol('approved_by_name', 'TEXT')
  ensurePayCol('rejection_reason', 'TEXT')
  db.exec('CREATE INDEX IF NOT EXISTS idx_payments_approval ON payments(approval_status);')
}

function seedInitialData(db: DatabaseSync) {
  const now = new Date().toISOString()
  // Clean up legacy non-owner/non-hotel test staff row if present
  db.prepare("DELETE FROM users WHERE id = 'user_staff_1' AND role = 'staff'").run()
  // Clean up orphaned payments left over from previously deleted hotels
  db.prepare('DELETE FROM payments WHERE hotel_id NOT IN (SELECT id FROM hotels) AND (SELECT COUNT(*) FROM hotels) > 0').run()

  const ownerRow = db.prepare("SELECT id FROM users WHERE username = 'admin'").get()
  if (!ownerRow) {
    db.prepare(`
      INSERT INTO users (id, username, email, full_name, role, hotel_id, password_hash, shop_name, shop_contact, shop_address, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'user_owner_1',
      'admin',
      'admin@chickenshop.in',
      'Shop Owner',
      'owner',
      null,
      hashPassword('admin123'),
      DEFAULT_SHOP_NAME,
      DEFAULT_SHOP_CONTACT,
      DEFAULT_SHOP_ADDRESS,
      now
    )
  }

  // Upgrade legacy generic placeholder branding in existing rows cleanly while preserving custom edits
  db.prepare(`
    UPDATE users
    SET shop_name = ?
    WHERE UPPER(TRIM(shop_name)) = 'CHICKEN SHOP'
  `).run(DEFAULT_SHOP_NAME)
  db.prepare(`
    UPDATE users
    SET shop_contact = ?
    WHERE TRIM(shop_contact) IN ('+91 98765 43210', '9876543210')
  `).run(DEFAULT_SHOP_CONTACT)
  db.prepare(`
    UPDATE users
    SET shop_address = ?
    WHERE TRIM(shop_address) = 'Main Market Road, Hyderabad, Telangana'
  `).run(DEFAULT_SHOP_ADDRESS)

  // Ensure common Daily Chicken Rate is initialized (₹280.00 / KG)
  const rateRow = db.prepare('SELECT id FROM daily_rate WHERE id = 1').get()
  if (!rateRow) {
    db.prepare(`
      INSERT INTO daily_rate (id, rate_paise, updated_by_id, updated_by_name, updated_at)
      VALUES (1, 28000, 'user_owner_1', 'Shop Owner', ?)
    `).run(now)
    db.prepare(`
      INSERT INTO daily_rate_history (id, rate_paise, previous_rate_paise, updated_by_id, updated_by_name, updated_at)
      VALUES ('rate_seed_1', 28000, NULL, 'user_owner_1', 'Shop Owner', ?)
    `).run(now)
  }

  const seqRow = db.prepare('SELECT last_seq FROM bill_sequence WHERE id = 1').get() as { last_seq: number } | undefined
  if (!seqRow) {
    db.prepare('INSERT INTO bill_sequence (id, last_seq) VALUES (1, 1000)').run()
  }

  const disableDemoRow = db
    .prepare("SELECT value FROM app_meta WHERE key = 'disable_demo_seed'")
    .get() as { value: string } | undefined
  if (disableDemoRow?.value === '1') {
    return
  }

  const hotelCount = (db.prepare('SELECT COUNT(*) as c FROM hotels').get() as { c: number }).c
  if (hotelCount === 0) {
    const today = getISTDate(0)
    const yesterday = getISTDate(-1)
    const twoDaysAgo = getISTDate(-2)
    const fiveDaysAgo = getISTDate(-5)
    const now = new Date().toISOString()

    db.exec('BEGIN IMMEDIATE;')
    try {
      const insertHotel = db.prepare(`
        INSERT INTO hotels (id, name, owner_name, mobile, address, default_discount_paise, notes, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      insertHotel.run(
        'hotel_novotel',
        'Novotel Hotel & Convention',
        'Mr. Ravi Verma',
        '9848012345',
        'Hitec City, Madhapur, Hyderabad 500081',
        4000, // ₹40/KG
        'Morning 6:30 AM kitchen receiving. Customized ₹40/KG discount.',
        now,
        now
      )
      insertHotel.run(
        'hotel_taj',
        'Grand Taj Heritage',
        'Chef Suresh Rao',
        '9849123456',
        'Road No 1, Banjara Hills, Hyderabad 500034',
        6000, // ₹60/KG
        'Bulk full-body and boneless contract. ₹60/KG discount.',
        now,
        now
      )
      insertHotel.run(
        'hotel_palace',
        'Royal Palace Residency',
        'Mr. Mohammed Iqbal',
        '9822334455',
        'Lakdikapul Main Road, Hyderabad 500004',
        5000, // ₹50/KG
        'Biryani & dum cut specialist client. ₹50/KG discount.',
        now,
        now
      )
      insertHotel.run(
        'hotel_annapurna',
        'Annapurna Dining Hotel',
        'Mr. K. Srinivas',
        '9700112233',
        'KPHP Colony, Kukatpally, Hyderabad 500072',
        3000, // ₹30/KG
        'Regular curry cut account. ₹30/KG discount.',
        now,
        now
      )

      // Seed 4 sample bills illustrating customized per-hotel discounts
      const seedBill = (
        id: string,
        billNo: string,
        billDate: string,
        hotel: { id: string; name: string; owner: string; mobile: string; address: string; discPaise: number },
        items: { name: string; kg: number; origRate: number; disc: number }[],
        paidRupees: number,
        mode: PaymentMode,
        notes: string
      ) => {
        const calcItems = items.map((it, idx) =>
          calculateBillItem({
            id: `${id}_it_${idx + 1}`,
            itemName: it.name,
            quantityKg: it.kg,
            originalRatePerKg: it.origRate,
            discountPerKg: it.disc,
          })
        )
        const totalGrams = calcItems.reduce((s, it) => s + kgToGrams(it.quantityKg), 0)
        const totalOrigPaise = calcItems.reduce((s, it) => s + rupeesToPaise(it.originalAmount), 0)
        const totalDiscPaise = calcItems.reduce((s, it) => s + rupeesToPaise(it.totalDiscount), 0)
        const finalPayablePaise = totalOrigPaise - totalDiscPaise
        const paidPaise = Math.min(rupeesToPaise(paidRupees), finalPayablePaise)
        const remPaise = Math.max(0, finalPayablePaise - paidPaise)
        const status = derivePaymentStatus(finalPayablePaise, paidPaise)

        db.prepare(`
          INSERT INTO bills (
            id, bill_no, bill_date, hotel_id, hotel_name, hotel_owner_name, hotel_mobile, hotel_address,
            hotel_default_discount_paise, bill_discount_override_paise,
            total_quantity_grams, total_original_paise, total_discount_paise, final_payable_paise,
            amount_paid_paise, remaining_balance_paise, payment_status, payment_mode, notes, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          id,
          billNo,
          billDate,
          hotel.id,
          hotel.name,
          hotel.owner,
          hotel.mobile,
          hotel.address,
          hotel.discPaise,
          null,
          totalGrams,
          totalOrigPaise,
          totalDiscPaise,
          finalPayablePaise,
          paidPaise,
          remPaise,
          status,
          mode,
          notes,
          `${billDate}T08:30:00.000Z`,
          `${billDate}T08:30:00.000Z`
        )

        const insertItem = db.prepare(`
          INSERT INTO bill_items (
            id, bill_id, item_no, item_name, quantity_grams,
            original_rate_paise, discount_paise, final_rate_paise,
            original_amount_paise, total_discount_paise, final_amount_paise
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        calcItems.forEach((it, idx) => {
          insertItem.run(
            it.id,
            id,
            idx + 1,
            it.itemName,
            kgToGrams(it.quantityKg),
            rupeesToPaise(it.originalRatePerKg),
            rupeesToPaise(it.discountPerKg),
            rupeesToPaise(it.finalRatePerKg),
            rupeesToPaise(it.originalAmount),
            rupeesToPaise(it.totalDiscount),
            rupeesToPaise(it.finalAmount)
          )
        })

        if (paidPaise > 0) {
          db.prepare(`
            INSERT INTO payments (id, bill_id, bill_no, hotel_id, hotel_name, amount_paise, payment_date, payment_mode, transaction_ref, notes, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            `pay_seed_${id}`,
            id,
            billNo,
            hotel.id,
            hotel.name,
            paidPaise,
            billDate,
            mode,
            `${mode.toUpperCase().replace(/\s+/g, '')}-${billNo.slice(-4)}`,
            `Received against ${billNo}`,
            `${billDate}T09:00:00.000Z`
          )
        }
      }

      seedBill(
        'bill_seed_1',
        'CS-2026-1001',
        today,
        {
          id: 'hotel_novotel',
          name: 'Novotel Hotel & Convention',
          owner: 'Mr. Ravi Verma',
          mobile: '9848012345',
          address: 'Hitec City, Madhapur, Hyderabad 500081',
          discPaise: 4000,
        },
        [
          { name: 'Boneless Chicken', kg: 10, origRate: 280, disc: 40 },
          { name: 'Wings Chicken', kg: 15, origRate: 200, disc: 40 },
        ],
        2500,
        'UPI',
        'Morning shift kitchen dispatch'
      )

      seedBill(
        'bill_seed_2',
        'CS-2026-1002',
        today,
        {
          id: 'hotel_taj',
          name: 'Grand Taj Heritage',
          owner: 'Chef Suresh Rao',
          mobile: '9849123456',
          address: 'Road No 1, Banjara Hills, Hyderabad 500034',
          discPaise: 6000,
        },
        [{ name: 'Skinless Chicken Full Body', kg: 25, origRate: 260, disc: 60 }],
        0,
        'Credit',
        'Weekly credit supply order'
      )

      seedBill(
        'bill_seed_3',
        'CS-2026-1003',
        yesterday,
        {
          id: 'hotel_palace',
          name: 'Royal Palace Residency',
          owner: 'Mr. Mohammed Iqbal',
          mobile: '9822334455',
          address: 'Lakdikapul Main Road, Hyderabad 500004',
          discPaise: 5000,
        },
        [{ name: 'Dum Chicken', kg: 20, origRate: 270, disc: 50 }],
        4400,
        'Bank Transfer',
        'Settled in full via NEFT'
      )

      seedBill(
        'bill_seed_4',
        'CS-2026-1004',
        twoDaysAgo,
        {
          id: 'hotel_annapurna',
          name: 'Annapurna Dining Hotel',
          owner: 'Mr. K. Srinivas',
          mobile: '9700112233',
          address: 'KPHP Colony, Kukatpally, Hyderabad 500072',
          discPaise: 3000,
        },
        [
          { name: 'Curry Chicken', kg: 15, origRate: 250, disc: 30 },
          { name: 'Liver', kg: 5, origRate: 170, disc: 30 },
        ],
        1500,
        'Cash',
        `Order originally dated ${fiveDaysAgo.slice(0, 4)}`
      )

      db.exec('COMMIT;')
    } catch (e) {
      db.exec('ROLLBACK;')
      throw e
    }
  }

  // Ensure each seeded hotel has a corresponding isolated Hotel login account
  const hotelLogins = [
    { id: 'user_hotel_novotel', hotelId: 'hotel_novotel', username: 'novotel', email: 'novotel@chickenshop.in', fullName: 'Novotel Hotel & Convention', pass: 'novotel123' },
    { id: 'user_hotel_taj', hotelId: 'hotel_taj', username: 'grandtaj', email: 'grandtaj@chickenshop.in', fullName: 'Grand Taj Heritage', pass: 'taj123' },
    { id: 'user_hotel_palace', hotelId: 'hotel_palace', username: 'royalpalace', email: 'royalpalace@chickenshop.in', fullName: 'Royal Palace Residency', pass: 'palace123' },
    { id: 'user_hotel_annapurna', hotelId: 'hotel_annapurna', username: 'annapurna', email: 'annapurna@chickenshop.in', fullName: 'Annapurna Dining Hotel', pass: 'annapurna123' },
  ]
  const hotelExistsStmt = db.prepare('SELECT id FROM hotels WHERE id = ?')
  const userForHotelStmt = db.prepare("SELECT id FROM users WHERE hotel_id = ? AND role = 'hotel'")
  const insertHotelUser = db.prepare(`
    INSERT INTO users (id, username, email, full_name, role, hotel_id, password_hash, shop_name, shop_contact, shop_address, created_at)
    VALUES (?, ?, ?, ?, 'hotel', ?, ?, ?, ?, ?, ?)
  `)
  for (const hl of hotelLogins) {
    if (hotelExistsStmt.get(hl.hotelId) && !userForHotelStmt.get(hl.hotelId)) {
      const clash = db.prepare('SELECT id FROM users WHERE LOWER(username) = ? OR LOWER(email) = ?').get(hl.username, hl.email)
      if (!clash) {
        insertHotelUser.run(
          hl.id,
          hl.username,
          hl.email,
          hl.fullName,
          hl.hotelId,
          hashPassword(hl.pass),
          DEFAULT_SHOP_NAME,
          DEFAULT_SHOP_CONTACT,
          DEFAULT_SHOP_ADDRESS,
          now
        )
      }
    }
  }
}

function mapUserRow(db: DatabaseSync, row: any): User {
  let hotelName: string | null = null
  if (row.hotel_id) {
    const h = db.prepare('SELECT name FROM hotels WHERE id = ?').get(row.hotel_id) as { name: string } | undefined
    hotelName = h?.name || row.full_name
  }
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    fullName: row.full_name,
    role: row.role === 'hotel' ? 'hotel' : 'owner',
    hotelId: row.hotel_id || null,
    hotelName,
    shopName: row.shop_name,
    shopContact: row.shop_contact,
    shopAddress: row.shop_address,
  }
}

export function authenticateUser(usernameOrEmail: string, password: string): User | null {
  const db = getConnection()
  const key = usernameOrEmail.trim().toLowerCase()
  const row = db
    .prepare('SELECT * FROM users WHERE LOWER(username) = ? OR LOWER(email) = ?')
    .get(key, key) as any

  if (!row) return null
  if (!verifyPassword(password, row.password_hash)) return null
  return mapUserRow(db, row)
}

export function getUserById(userId: string): User | null {
  const db = getConnection()
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as any
  return row ? mapUserRow(db, row) : null
}

export function initiatePasswordReset(usernameOrEmail: string): {
  found: boolean
  code?: string
  maskedEmail?: string
} {
  const db = getConnection()
  const key = usernameOrEmail.trim().toLowerCase()
  const row = db
    .prepare('SELECT id, email FROM users WHERE LOWER(username) = ? OR LOWER(email) = ?')
    .get(key, key) as { id: string; email: string } | undefined

  if (!row) return { found: false }

  const code = String(crypto.randomInt(100000, 999999))
  db.prepare('UPDATE users SET reset_code = ? WHERE id = ?').run(code, row.id)

  const [local, domain] = row.email.split('@')
  const maskedEmail = `${local.slice(0, 2)}***@${domain}`
  return { found: true, code, maskedEmail }
}

export function completePasswordReset(
  usernameOrEmail: string,
  code: string,
  newPassword: string
): { success: boolean; error?: string } {
  const db = getConnection()
  const key = usernameOrEmail.trim().toLowerCase()
  const row = db
    .prepare('SELECT id, reset_code FROM users WHERE LOWER(username) = ? OR LOWER(email) = ?')
    .get(key, key) as { id: string; reset_code: string | null } | undefined

  if (!row) return { success: false, error: 'Account not found' }
  if (!row.reset_code || row.reset_code !== code.trim()) {
    return { success: false, error: 'Invalid or expired verification code' }
  }
  if (newPassword.length < 4) {
    return { success: false, error: 'New password must be at least 4 characters' }
  }

  db.prepare('UPDATE users SET password_hash = ?, reset_code = NULL WHERE id = ?').run(
    hashPassword(newPassword),
    row.id
  )
  return { success: true }
}

export function getShopProfile(): {
  shopName: string
  shopContact: string
  shopAddress: string
} {
  const db = getConnection()
  const owner = db
    .prepare("SELECT shop_name, shop_contact, shop_address FROM users WHERE role = 'owner' LIMIT 1")
    .get() as { shop_name?: string; shop_contact?: string; shop_address?: string } | undefined
  return {
    shopName: owner?.shop_name || DEFAULT_SHOP_NAME,
    shopContact: owner?.shop_contact || DEFAULT_SHOP_CONTACT,
    shopAddress: owner?.shop_address || DEFAULT_SHOP_ADDRESS,
  }
}

export function updateShopSettings(
  userId: string,
  data: { shopName: string; shopContact: string; shopAddress: string }
): User | null {
  const db = getConnection()
  const nextName = data.shopName.trim() || DEFAULT_SHOP_NAME
  const nextContact = data.shopContact.trim() || DEFAULT_SHOP_CONTACT
  const nextAddress = data.shopAddress.trim() || DEFAULT_SHOP_ADDRESS

  // Keep a single unified business identity across Shop Owner and all Hotel portals
  db.prepare('UPDATE users SET shop_name = ?, shop_contact = ?, shop_address = ?').run(
    nextName,
    nextContact,
    nextAddress
  )

  broadcastPaymentUpdate({
    type: 'shop_updated',
    hotelId: '*',
    updatedAt: new Date().toISOString(),
  })

  return getUserById(userId)
}

// ==========================================
// HOTELS CRUD
// ==========================================
export function listHotels(search?: string): Hotel[] {
  const db = getConnection()
  let rows: any[]
  if (search && search.trim()) {
    const pattern = `%${search.trim().toLowerCase()}%`
    rows = db
      .prepare(
        `SELECT * FROM hotels
         WHERE LOWER(name) LIKE ? OR LOWER(owner_name) LIKE ? OR mobile LIKE ?
         ORDER BY created_at DESC`
      )
      .all(pattern, pattern, pattern)
  } else {
    rows = db.prepare('SELECT * FROM hotels ORDER BY created_at DESC').all()
  }

  const billAggStmt = db.prepare(`
    SELECT
      COUNT(*) as total_bills,
      COALESCE(SUM(final_payable_paise), 0) as total_sales_paise,
      COALESCE(SUM(total_discount_paise), 0) as total_discount_paise
    FROM bills
    WHERE hotel_id = ?
  `)

  const payAggStmt = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN approval_status = 'Approved' THEN amount_paise ELSE 0 END), 0) as confirmed_paid_paise,
      COALESCE(SUM(CASE WHEN approval_status = 'Approved' AND (submitted_by_role = 'hotel' OR bill_id IS NULL OR LOWER(COALESCE(notes, '')) LIKE '%advance%') THEN amount_paise ELSE 0 END), 0) as advance_payment_paise,
      COALESCE(SUM(CASE WHEN approval_status = 'Pending' THEN amount_paise ELSE 0 END), 0) as pending_approval_paise,
      COALESCE(SUM(CASE WHEN approval_status = 'Pending' THEN 1 ELSE 0 END), 0) as pending_approval_count
    FROM payments
    WHERE hotel_id = ?
  `)

  const portalUserStmt = db.prepare("SELECT username FROM users WHERE hotel_id = ? AND role = 'hotel' LIMIT 1")

  return rows.map((r) => {
    const billAgg = billAggStmt.get(r.id) as any
    const payAgg = payAggStmt.get(r.id) as any
    const pu = portalUserStmt.get(r.id) as { username: string } | undefined

    const totalSalesPaise = Number(billAgg?.total_sales_paise || 0)
    const confirmedPaidPaise = Number(payAgg?.confirmed_paid_paise || 0)
    const outstandingPaise = Math.max(0, totalSalesPaise - confirmedPaidPaise)
    const advanceCreditPaise = Math.max(0, confirmedPaidPaise - totalSalesPaise)

    return {
      id: r.id,
      name: r.name,
      ownerName: r.owner_name,
      mobile: r.mobile,
      address: r.address,
      defaultDiscountPerKg: paiseToRupees(r.default_discount_paise),
      portalUsername: pu?.username || null,
      notes: r.notes || undefined,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      totalBills: Number(billAgg?.total_bills || 0),
      totalSales: paiseToRupees(totalSalesPaise),
      totalDiscountGiven: paiseToRupees(Number(billAgg?.total_discount_paise || 0)),
      totalPaid: paiseToRupees(confirmedPaidPaise),
      advancePaymentTotal: paiseToRupees(Number(payAgg?.advance_payment_paise || 0)),
      outstandingBalance: paiseToRupees(outstandingPaise),
      advanceCredit: paiseToRupees(advanceCreditPaise),
      pendingApprovalAmount: paiseToRupees(Number(payAgg?.pending_approval_paise || 0)),
      pendingApprovalCount: Number(payAgg?.pending_approval_count || 0),
    }
  })
}

export function getHotelById(id: string): Hotel | null {
  const all = listHotels()
  return all.find((h) => h.id === id) || null
}

function upsertHotelLoginAccount(
  db: DatabaseSync,
  hotelId: string,
  hotelName: string,
  portalUsername: string,
  portalPassword?: string
) {
  const cleanUser = portalUsername.trim().toLowerCase()
  if (!cleanUser) return
  if (!/^[a-z0-9._@-]{3,40}$/.test(cleanUser)) {
    throw new Error('Hotel username must be 3-40 characters (letters, numbers, . _ @ - only).')
  }

  const existingHotelUser = db
    .prepare("SELECT id, username FROM users WHERE hotel_id = ? AND role = 'hotel' LIMIT 1")
    .get(hotelId) as { id: string; username: string } | undefined

  const clash = db
    .prepare('SELECT id, hotel_id FROM users WHERE LOWER(username) = ? OR LOWER(email) = ?')
    .get(cleanUser, `${cleanUser}@hotel.chickenshop.in`) as { id: string; hotel_id: string | null } | undefined

  if (clash && (!existingHotelUser || clash.id !== existingHotelUser.id)) {
    throw new Error(`Username "${cleanUser}" is already in use by another account.`)
  }

  const now = new Date().toISOString()
  const email = cleanUser.includes('@') ? cleanUser : `${cleanUser}@hotel.chickenshop.in`

  if (existingHotelUser) {
    if (portalPassword && portalPassword.trim()) {
      if (portalPassword.trim().length < 4) {
        throw new Error('Hotel login password must be at least 4 characters.')
      }
      db.prepare('UPDATE users SET username = ?, email = ?, full_name = ?, password_hash = ? WHERE id = ?').run(
        cleanUser,
        email,
        hotelName,
        hashPassword(portalPassword.trim()),
        existingHotelUser.id
      )
    } else {
      db.prepare('UPDATE users SET username = ?, email = ?, full_name = ? WHERE id = ?').run(
        cleanUser,
        email,
        hotelName,
        existingHotelUser.id
      )
    }
  } else {
    const pass = portalPassword?.trim() || ''
    if (pass.length < 4) {
      throw new Error('Please enter a password (at least 4 characters) to activate hotel login.')
    }
    const ownerProfile = getShopProfile()
    const uid = `user_hotel_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`
    db.prepare(`
      INSERT INTO users (id, username, email, full_name, role, hotel_id, password_hash, shop_name, shop_contact, shop_address, created_at)
      VALUES (?, ?, ?, ?, 'hotel', ?, ?, ?, ?, ?, ?)
    `).run(
      uid,
      cleanUser,
      email,
      hotelName,
      hotelId,
      hashPassword(pass),
      ownerProfile.shopName,
      ownerProfile.shopContact,
      ownerProfile.shopAddress,
      now
    )
  }
}

export function createHotel(input: {
  name: string
  ownerName: string
  mobile: string
  address: string
  defaultDiscountPerKg: number
  portalUsername?: string
  portalPassword?: string
  notes?: string
}): Hotel {
  const db = getConnection()
  const id = `hotel_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`
  const now = new Date().toISOString()
  const discPaise = Math.max(0, rupeesToPaise(Number(input.defaultDiscountPerKg) || 0))

  db.exec('BEGIN IMMEDIATE;')
  try {
    db.prepare(`
      INSERT INTO hotels (id, name, owner_name, mobile, address, default_discount_paise, notes, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      input.name.trim(),
      (input.ownerName || '').trim(),
      input.mobile.trim(),
      (input.address || '').trim(),
      discPaise,
      input.notes?.trim() || null,
      now,
      now
    )

    if (input.portalUsername && input.portalUsername.trim()) {
      upsertHotelLoginAccount(db, id, input.name.trim(), input.portalUsername, input.portalPassword)
    }

    db.exec('COMMIT;')
    return getHotelById(id)!
  } catch (err) {
    db.exec('ROLLBACK;')
    throw err
  }
}

export function updateHotel(
  id: string,
  updates: Partial<{
    name: string
    ownerName: string
    mobile: string
    address: string
    defaultDiscountPerKg: number
    portalUsername: string
    portalPassword: string
    notes: string
  }>
): Hotel | null {
  const db = getConnection()
  const existing = db.prepare('SELECT * FROM hotels WHERE id = ?').get(id) as any
  if (!existing) return null

  const now = new Date().toISOString()
  const nextName = updates.name !== undefined ? updates.name.trim() : existing.name
  const discPaise =
    updates.defaultDiscountPerKg !== undefined
      ? Math.max(0, rupeesToPaise(Number(updates.defaultDiscountPerKg) || 0))
      : existing.default_discount_paise

  db.exec('BEGIN IMMEDIATE;')
  try {
    db.prepare(`
      UPDATE hotels
      SET name = ?, owner_name = ?, mobile = ?, address = ?, default_discount_paise = ?, notes = ?, updated_at = ?
      WHERE id = ?
    `).run(
      nextName,
      updates.ownerName !== undefined ? updates.ownerName.trim() : existing.owner_name,
      updates.mobile !== undefined ? updates.mobile.trim() : existing.mobile,
      updates.address !== undefined ? updates.address.trim() : existing.address,
      discPaise,
      updates.notes !== undefined ? updates.notes.trim() || null : existing.notes,
      now,
      id
    )

    if (updates.portalUsername !== undefined && updates.portalUsername.trim()) {
      upsertHotelLoginAccount(db, id, nextName, updates.portalUsername, updates.portalPassword)
    } else if (updates.portalPassword && updates.portalPassword.trim()) {
      const hu = db.prepare("SELECT id, username FROM users WHERE hotel_id = ? AND role = 'hotel' LIMIT 1").get(id) as any
      if (!hu) {
        throw new Error('Please set a Login Username first before setting a password.')
      }
      upsertHotelLoginAccount(db, id, nextName, hu.username, updates.portalPassword)
    }

    db.exec('COMMIT;')
    return getHotelById(id)
  } catch (err) {
    db.exec('ROLLBACK;')
    throw err
  }
}

export function deleteHotel(id: string): { deleted: boolean; error?: string } {
  const db = getConnection()
  const existing = db.prepare('SELECT id FROM hotels WHERE id = ?').get(id)
  if (!existing) return { deleted: false, error: 'Hotel not found' }

  db.exec('BEGIN IMMEDIATE;')
  try {
    db.prepare('DELETE FROM users WHERE hotel_id = ?').run(id)
    db.prepare('DELETE FROM payments WHERE hotel_id = ?').run(id)
    db.prepare('DELETE FROM hotels WHERE id = ?').run(id)
    db.exec('COMMIT;')
    return { deleted: true }
  } catch (err) {
    db.exec('ROLLBACK;')
    throw err
  }
}

// ==========================================
// BILLS & MANUAL ORDER BILLING
// ==========================================
function mapPaymentRow(r: any): PaymentRecord {
  return {
    id: r.id,
    billId: r.bill_id,
    billNo: r.bill_no,
    hotelId: r.hotel_id,
    hotelName: r.hotel_name,
    amount: paiseToRupees(r.amount_paise),
    paymentDate: r.payment_date,
    paymentMode: r.payment_mode as PaymentMode,
    transactionRef: r.transaction_ref || undefined,
    notes: r.notes || undefined,
    approvalStatus: (r.approval_status || 'Approved') as PaymentApprovalStatus,
    submittedByRole: (r.submitted_by_role || 'owner') as UserRole,
    submittedByName: r.submitted_by_name || undefined,
    receiptUrl: r.receipt_url || null,
    receiptName: r.receipt_name || null,
    approvedAt: r.approved_at || null,
    approvedByName: r.approved_by_name || null,
    rejectionReason: r.rejection_reason || null,
    createdAt: r.created_at,
  }
}

function hydrateBills(db: DatabaseSync, billRows: any[]): Bill[] {
  if (billRows.length === 0) return []
  const itemStmt = db.prepare('SELECT * FROM bill_items WHERE bill_id = ? ORDER BY item_no ASC')
  const payStmt = db.prepare('SELECT * FROM payments WHERE bill_id = ? ORDER BY created_at DESC')

  return billRows.map((r) => {
    const itemRows = itemStmt.all(r.id) as any[]
    const payRows = payStmt.all(r.id) as any[]

    const items: BillItem[] = itemRows.map((it) => ({
      id: it.id,
      billId: it.bill_id,
      itemName: it.item_name,
      quantityKg: gramsToKg(it.quantity_grams),
      originalRatePerKg: paiseToRupees(it.original_rate_paise),
      discountPerKg: paiseToRupees(it.discount_paise),
      finalRatePerKg: paiseToRupees(it.final_rate_paise),
      originalAmount: paiseToRupees(it.original_amount_paise),
      totalDiscount: paiseToRupees(it.total_discount_paise),
      finalAmount: paiseToRupees(it.final_amount_paise),
    }))

    return {
      id: r.id,
      billNo: r.bill_no,
      date: r.bill_date,
      hotelId: r.hotel_id,
      hotelName: r.hotel_name,
      hotelOwnerName: r.hotel_owner_name,
      hotelMobile: r.hotel_mobile,
      hotelAddress: r.hotel_address,
      hotelDefaultDiscountSnapshot: paiseToRupees(r.hotel_default_discount_paise),
      billDiscountOverridePerKg:
        r.bill_discount_override_paise !== null && r.bill_discount_override_paise !== undefined
          ? paiseToRupees(r.bill_discount_override_paise)
          : null,
      items,
      totalQuantityKg: gramsToKg(r.total_quantity_grams),
      totalOriginalAmount: paiseToRupees(r.total_original_paise),
      totalDiscountAmount: paiseToRupees(r.total_discount_paise),
      finalPayableAmount: paiseToRupees(r.final_payable_paise),
      amountPaid: paiseToRupees(r.amount_paid_paise),
      remainingBalance: paiseToRupees(r.remaining_balance_paise),
      paymentStatus: r.payment_status as PaymentStatus,
      paymentMode: r.payment_mode as PaymentMode,
      notes: r.notes || undefined,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      payments: payRows.map(mapPaymentRow),
    }
  })
}

export function listBills(filters?: {
  hotelId?: string
  date?: string
  fromDate?: string
  toDate?: string
  paymentStatus?: string
  search?: string
}): Bill[] {
  const db = getConnection()
  const conditions: string[] = []
  const params: any[] = []

  if (filters?.hotelId) {
    conditions.push('hotel_id = ?')
    params.push(filters.hotelId)
  }
  if (filters?.date) {
    conditions.push('bill_date = ?')
    params.push(filters.date)
  }
  if (filters?.fromDate) {
    conditions.push('bill_date >= ?')
    params.push(filters.fromDate)
  }
  if (filters?.toDate) {
    conditions.push('bill_date <= ?')
    params.push(filters.toDate)
  }
  if (filters?.paymentStatus && filters.paymentStatus !== 'All') {
    conditions.push('payment_status = ?')
    params.push(filters.paymentStatus)
  }
  if (filters?.search && filters.search.trim()) {
    const s = `%${filters.search.trim().toLowerCase()}%`
    conditions.push('(LOWER(bill_no) LIKE ? OR LOWER(hotel_name) LIKE ? OR hotel_mobile LIKE ?)')
    params.push(s, s, s)
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
  const sql = `SELECT * FROM bills ${where} ORDER BY bill_date DESC, created_at DESC`
  const rows = db.prepare(sql).all(...params)
  return hydrateBills(db, rows)
}

export function getBillById(id: string): Bill | null {
  const db = getConnection()
  const row = db.prepare('SELECT * FROM bills WHERE id = ?').get(id)
  if (!row) return null
  return hydrateBills(db, [row])[0] || null
}

export function createBill(input: {
  date: string
  hotelId: string
  billDiscountOverridePerKg?: number | null
  items: {
    itemName: string
    quantityKg: number
    originalRatePerKg: number
    discountPerKg: number
  }[]
  advancePaid: number
  paymentMode: PaymentMode
  notes?: string
}): Bill {
  const db = getConnection()
  const hotel = db.prepare('SELECT * FROM hotels WHERE id = ?').get(input.hotelId) as any
  if (!hotel) throw new Error('Selected hotel not found')
  if (!input.items || input.items.length === 0) {
    throw new Error('At least one chicken item is required')
  }

  const calcItems = input.items.map((it, idx) => {
    if (!it.itemName || !it.itemName.trim()) {
      throw new Error(`Item #${idx + 1} name cannot be empty`)
    }
    if (!Number.isFinite(Number(it.quantityKg)) || Number(it.quantityKg) <= 0) {
      throw new Error(`Item #${idx + 1} quantity must be greater than 0`)
    }
    if (!Number.isFinite(Number(it.originalRatePerKg)) || Number(it.originalRatePerKg) <= 0) {
      throw new Error(`Item #${idx + 1} original rate must be greater than 0`)
    }
    if (Number(it.discountPerKg) < 0) {
      throw new Error(`Item #${idx + 1} discount cannot be negative`)
    }
    if (Number(it.discountPerKg) > Number(it.originalRatePerKg)) {
      throw new Error(`Item #${idx + 1} discount cannot exceed original rate`)
    }
    return calculateBillItem(it)
  })

  const totalGrams = calcItems.reduce((s, it) => s + kgToGrams(it.quantityKg), 0)
  const totalOrigPaise = calcItems.reduce((s, it) => s + rupeesToPaise(it.originalAmount), 0)
  const totalDiscPaise = calcItems.reduce((s, it) => s + rupeesToPaise(it.totalDiscount), 0)
  const finalPayablePaise = totalOrigPaise - totalDiscPaise

  const requestedAdvance = Math.max(0, rupeesToPaise(Number(input.advancePaid) || 0))
  const paidPaise = Math.min(requestedAdvance, finalPayablePaise)
  const remPaise = Math.max(0, finalPayablePaise - paidPaise)
  const status = derivePaymentStatus(finalPayablePaise, paidPaise)

  const now = new Date().toISOString()
  const billDate = input.date || getISTDate(0)
  const billId = `bill_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`

  db.exec('BEGIN IMMEDIATE;')
  try {
    const seqRow = db.prepare('SELECT last_seq FROM bill_sequence WHERE id = 1').get() as { last_seq: number }
    const nextSeq = (seqRow?.last_seq || 1000) + 1
    db.prepare('UPDATE bill_sequence SET last_seq = ? WHERE id = 1').run(nextSeq)

    const year = billDate.slice(0, 4) || new Date().getFullYear()
    const billNo = `CS-${year}-${nextSeq}`

    db.prepare(`
      INSERT INTO bills (
        id, bill_no, bill_date, hotel_id, hotel_name, hotel_owner_name, hotel_mobile, hotel_address,
        hotel_default_discount_paise, bill_discount_override_paise,
        total_quantity_grams, total_original_paise, total_discount_paise, final_payable_paise,
        amount_paid_paise, remaining_balance_paise, payment_status, payment_mode, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      billId,
      billNo,
      billDate,
      hotel.id,
      hotel.name,
      hotel.owner_name,
      hotel.mobile,
      hotel.address,
      hotel.default_discount_paise,
      input.billDiscountOverridePerKg !== null && input.billDiscountOverridePerKg !== undefined
        ? rupeesToPaise(Number(input.billDiscountOverridePerKg))
        : null,
      totalGrams,
      totalOrigPaise,
      totalDiscPaise,
      finalPayablePaise,
      paidPaise,
      remPaise,
      status,
      input.paymentMode || 'Cash',
      input.notes?.trim() || null,
      now,
      now
    )

    const insertItem = db.prepare(`
      INSERT INTO bill_items (
        id, bill_id, item_no, item_name, quantity_grams,
        original_rate_paise, discount_paise, final_rate_paise,
        original_amount_paise, total_discount_paise, final_amount_paise
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)

    calcItems.forEach((it, idx) => {
      insertItem.run(
        `${billId}_it_${idx + 1}`,
        billId,
        idx + 1,
        it.itemName,
        kgToGrams(it.quantityKg),
        rupeesToPaise(it.originalRatePerKg),
        rupeesToPaise(it.discountPerKg),
        rupeesToPaise(it.finalRatePerKg),
        rupeesToPaise(it.originalAmount),
        rupeesToPaise(it.totalDiscount),
        rupeesToPaise(it.finalAmount)
      )
    })

    if (paidPaise > 0) {
      db.prepare(`
        INSERT INTO payments (
          id, bill_id, bill_no, hotel_id, hotel_name, amount_paise, payment_date, payment_mode,
          transaction_ref, notes, approval_status, submitted_by_role, submitted_by_name, approved_at, approved_by_name, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Approved', 'owner', 'Shop Owner', ?, 'Shop Owner', ?)
      `).run(
        `pay_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
        billId,
        billNo,
        hotel.id,
        hotel.name,
        paidPaise,
        billDate,
        input.paymentMode || 'Cash',
        `ADV-${billNo}`,
        `Advance payment received on bill ${billNo}`,
        now,
        now
      )
    }

    db.exec('COMMIT;')
    const createdBill = getBillById(billId)!
    broadcastPaymentUpdate({
      type: 'bill_created',
      hotelId: hotel.id,
      billId: createdBill.id,
      updatedAt: now,
    })
    return createdBill
  } catch (err) {
    db.exec('ROLLBACK;')
    throw err
  }
}

export function deleteBill(id: string): boolean {
  const db = getConnection()
  const res = db.prepare('DELETE FROM bills WHERE id = ?').run(id)
  return Number(res.changes) > 0
}

export function getItemNameSuggestions(): string[] {
  const db = getConnection()
  const rows = db
    .prepare('SELECT DISTINCT item_name FROM bill_items ORDER BY item_name ASC LIMIT 30')
    .all() as { item_name: string }[]

  const examples = [
    'Boneless Chicken',
    'Wings Chicken',
    'Liver',
    'Kadanakaya',
    'Dum Chicken',
    'Curry Chicken',
    'Skinless Chicken Full Body',
    'Skin Chicken Full Body',
  ]

  const merged = new Set<string>([...rows.map((r) => r.item_name), ...examples])
  return Array.from(merged)
}

// ==========================================
// PAYMENTS, APPROVALS & REAL-TIME BALANCES
// ==========================================
export function listPayments(filters?: {
  hotelId?: string
  billId?: string
  approvalStatus?: PaymentApprovalStatus
}): PaymentRecord[] {
  const db = getConnection()
  const conditions: string[] = ['hotel_id IN (SELECT id FROM hotels)']
  const params: any[] = []

  if (filters?.hotelId) {
    conditions.push('hotel_id = ?')
    params.push(filters.hotelId)
  }
  if (filters?.billId) {
    conditions.push('bill_id = ?')
    params.push(filters.billId)
  }
  if (filters?.approvalStatus) {
    conditions.push('approval_status = ?')
    params.push(filters.approvalStatus)
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
  const rows = db
    .prepare(`SELECT * FROM payments ${where} ORDER BY created_at DESC, payment_date DESC`)
    .all(...params)
  return rows.map(mapPaymentRow)
}

export function getPaymentById(id: string): PaymentRecord | null {
  const db = getConnection()
  const row = db.prepare('SELECT * FROM payments WHERE id = ?').get(id)
  return row ? mapPaymentRow(row) : null
}

export function getPaymentByReceiptUrl(receiptUrl: string): PaymentRecord | null {
  const db = getConnection()
  const row = db.prepare('SELECT * FROM payments WHERE receipt_url = ? LIMIT 1').get(receiptUrl)
  return row ? mapPaymentRow(row) : null
}

export function submitHotelPayment(input: {
  hotelId: string
  amount: number
  paymentDate: string
  paymentMode: PaymentMode
  transactionRef?: string
  receiptUrl?: string | null
  receiptName?: string | null
  notes?: string
  actor: User
}): PaymentRecord {
  const db = getConnection()
  const hotel = db.prepare('SELECT * FROM hotels WHERE id = ?').get(input.hotelId) as any
  if (!hotel) throw new Error('Hotel account not found')

  const allowedModes: PaymentMode[] = ['Cash', 'UPI', 'Bank Transfer']
  if (!allowedModes.includes(input.paymentMode)) {
    throw new Error('Payment method must be Cash, UPI, or Bank Transfer.')
  }

  const amountPaise = rupeesToPaise(Number(input.amount) || 0)
  if (amountPaise <= 0) {
    throw new Error('Payment amount must be greater than zero.')
  }

  const now = new Date().toISOString()
  const paymentDate = input.paymentDate || getISTDate(0)
  const payId = `pay_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`

  db.prepare(`
    INSERT INTO payments (
      id, bill_id, bill_no, hotel_id, hotel_name, amount_paise, payment_date, payment_mode,
      transaction_ref, notes, approval_status, submitted_by_role, submitted_by_name,
      receipt_url, receipt_name, approved_at, approved_by_name, rejection_reason, created_at
    ) VALUES (?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, 'Pending', 'hotel', ?, ?, ?, NULL, NULL, NULL, ?)
  `).run(
    payId,
    hotel.id,
    hotel.name,
    amountPaise,
    paymentDate,
    input.paymentMode,
    input.transactionRef?.trim() || null,
    input.notes?.trim() || 'Hotel payment submission awaiting Shop Owner verification',
    input.actor.fullName || hotel.name,
    input.receiptUrl || null,
    input.receiptName || null,
    now
  )

  const inserted = db.prepare('SELECT * FROM payments WHERE id = ?').get(payId)
  const mapped = mapPaymentRow(inserted)
  broadcastPaymentUpdate({
    type: 'payment_submitted',
    hotelId: hotel.id,
    payment: mapped,
    updatedAt: now,
  })
  return mapped
}

export function reviewPayment(input: {
  paymentId: string
  decision: 'Approved' | 'Rejected'
  actor: User
  rejectionReason?: string
}): PaymentRecord {
  if (input.actor.role !== 'owner') {
    throw new Error('Only the Shop Owner can approve or reject hotel payments.')
  }

  const db = getConnection()
  const now = new Date().toISOString()

  db.exec('BEGIN IMMEDIATE;')
  let updatedRow: any
  try {
    const existing = db.prepare('SELECT * FROM payments WHERE id = ?').get(input.paymentId) as any
    if (!existing) {
      throw new Error('Payment submission not found.')
    }
    if (existing.approval_status !== 'Pending') {
      throw new Error(`This payment has already been ${String(existing.approval_status).toLowerCase()}.`)
    }

    const reason =
      input.decision === 'Rejected'
        ? input.rejectionReason?.trim() || 'Rejected by Shop Owner'
        : null

    // Never modify existing historical bills rows (Rule 7) and enforce single approval transition (Rule 5).
    db.prepare(`
      UPDATE payments
      SET approval_status = ?, approved_at = ?, approved_by_name = ?, rejection_reason = ?
      WHERE id = ? AND approval_status = 'Pending'
    `).run(input.decision, now, input.actor.fullName || 'Shop Owner', reason, input.paymentId)

    updatedRow = db.prepare('SELECT * FROM payments WHERE id = ?').get(input.paymentId)
    db.exec('COMMIT;')
  } catch (err) {
    db.exec('ROLLBACK;')
    throw err
  }

  const mapped = mapPaymentRow(updatedRow)
  broadcastPaymentUpdate({
    type: 'payment_reviewed',
    hotelId: mapped.hotelId,
    payment: mapped,
    updatedAt: now,
  })
  return mapped
}

export function recordPayment(input: {
  hotelId: string
  billId?: string | null
  amount: number
  paymentDate: string
  paymentMode: PaymentMode
  transactionRef?: string
  notes?: string
  actor?: User
}): PaymentRecord[] {
  const db = getConnection()
  const hotel = db.prepare('SELECT * FROM hotels WHERE id = ?').get(input.hotelId) as any
  if (!hotel) throw new Error('Hotel not found')

  const totalPayPaise = rupeesToPaise(Number(input.amount) || 0)
  if (totalPayPaise <= 0) throw new Error('Payment amount must be greater than zero')

  const now = new Date().toISOString()
  const paymentDate = input.paymentDate || getISTDate(0)

  let billNoRef: string | null = null
  let billIdRef: string | null = null
  if (input.billId) {
    const targetBill = db.prepare('SELECT id, bill_no FROM bills WHERE id = ? AND hotel_id = ?').get(input.billId, hotel.id) as any
    if (!targetBill) throw new Error('Target bill not found for this hotel')
    billIdRef = targetBill.id
    billNoRef = targetBill.bill_no
  }

  // Record ONE immutable Approved payment entry without altering previously generated bills (Rules 5 & 7)
  const payId = `pay_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`
  const actorName = input.actor?.fullName || 'Shop Owner'
  db.prepare(`
    INSERT INTO payments (
      id, bill_id, bill_no, hotel_id, hotel_name, amount_paise, payment_date, payment_mode,
      transaction_ref, notes, approval_status, submitted_by_role, submitted_by_name,
      approved_at, approved_by_name, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Approved', 'owner', ?, ?, ?, ?)
  `).run(
    payId,
    billIdRef,
    billNoRef,
    hotel.id,
    hotel.name,
    totalPayPaise,
    paymentDate,
    input.paymentMode,
    input.transactionRef?.trim() || null,
    input.notes?.trim() || (billNoRef ? `Payment received against ${billNoRef}` : 'Confirmed hotel payment received'),
    actorName,
    now,
    actorName,
    now
  )

  const inserted = db.prepare('SELECT * FROM payments WHERE id = ?').get(payId)
  const mapped = mapPaymentRow(inserted)
  broadcastPaymentUpdate({
    type: 'payment_recorded',
    hotelId: hotel.id,
    payment: mapped,
    updatedAt: now,
  })
  return [mapped]
}

// ==========================================
// DASHBOARD & REPORTS
// ==========================================
export function getDashboardSummary(): DashboardSummary {
  const db = getConnection()
  const today = getISTDate(0)

  const todayRow = db
    .prepare(
      `SELECT
        COALESCE(SUM(final_payable_paise), 0) as sales,
        COUNT(*) as orders,
        COALESCE(SUM(total_discount_paise), 0) as discount
       FROM bills WHERE bill_date = ?`
    )
    .get(today) as any

  const todayPayRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount_paise), 0) as received
       FROM payments
       WHERE payment_date = ? AND approval_status = 'Approved' AND hotel_id IN (SELECT id FROM hotels)`
    )
    .get(today) as any

  const allRow = db
    .prepare(
      `SELECT
        COUNT(*) as bills,
        COALESCE(SUM(final_payable_paise), 0) as sales,
        COALESCE(SUM(total_discount_paise), 0) as discount,
        COALESCE(SUM(total_quantity_grams), 0) as grams
       FROM bills`
    )
    .get() as any

  const recentRows = db.prepare('SELECT * FROM bills ORDER BY bill_date DESC, created_at DESC LIMIT 8').all()
  const hotels = listHotels()
  const pendingPayments = listPayments({ approvalStatus: 'Pending' })

  const totalAmountReceivedPaise = hotels.reduce((s, h) => s + rupeesToPaise(h.totalPaid), 0)
  const totalPendingPaymentsPaise = hotels.reduce((s, h) => s + rupeesToPaise(h.outstandingBalance), 0)
  const totalAdvanceCreditPaise = hotels.reduce((s, h) => s + rupeesToPaise(h.advanceCredit), 0)
  const pendingApprovalAmountPaise = pendingPayments.reduce((s, p) => s + rupeesToPaise(p.amount), 0)

  const hotelBalances: HotelBalanceSummary[] = hotels
    .map((h) => ({
      hotelId: h.id,
      hotelName: h.name,
      ownerName: h.ownerName,
      mobile: h.mobile,
      defaultDiscountPerKg: h.defaultDiscountPerKg,
      totalBills: h.totalBills,
      totalSales: h.totalSales,
      totalPaid: h.totalPaid,
      advancePaymentTotal: h.advancePaymentTotal,
      outstandingBalance: h.outstandingBalance,
      advanceCredit: h.advanceCredit,
      pendingApprovalAmount: h.pendingApprovalAmount,
      pendingApprovalCount: h.pendingApprovalCount,
    }))
    .sort((a, b) => b.outstandingBalance - a.outstandingBalance || b.advanceCredit - a.advanceCredit)

  return {
    todayDate: today,
    todaySales: paiseToRupees(Number(todayRow?.sales || 0)),
    todayOrders: Number(todayRow?.orders || 0),
    todayDiscountGiven: paiseToRupees(Number(todayRow?.discount || 0)),
    todayReceived: paiseToRupees(Number(todayPayRow?.received || 0)),
    totalBills: Number(allRow?.bills || 0),
    totalSales: paiseToRupees(Number(allRow?.sales || 0)),
    totalDiscountGiven: paiseToRupees(Number(allRow?.discount || 0)),
    totalAmountReceived: paiseToRupees(totalAmountReceivedPaise),
    totalPendingPayments: paiseToRupees(totalPendingPaymentsPaise),
    totalAdvanceCredit: paiseToRupees(totalAdvanceCreditPaise),
    pendingApprovalCount: pendingPayments.length,
    pendingApprovalAmount: paiseToRupees(pendingApprovalAmountPaise),
    pendingPayments,
    totalKgSold: gramsToKg(Number(allRow?.grams || 0)),
    dailyRate: getDailyRate(),
    recentOrders: hydrateBills(db, recentRows),
    hotelBalances,
  }
}

export function getReportData(
  period: 'daily' | 'weekly' | 'monthly' | 'custom',
  fromDateParam?: string,
  toDateParam?: string
): ReportData {
  const today = getISTDate(0)
  let fromDate = today
  let toDate = today

  if (period === 'daily') {
    fromDate = fromDateParam || today
    toDate = toDateParam || fromDate
  } else if (period === 'weekly') {
    fromDate = fromDateParam || getISTDate(-6)
    toDate = toDateParam || today
  } else if (period === 'monthly') {
    fromDate = fromDateParam || `${today.slice(0, 7)}-01`
    toDate = toDateParam || today
  } else {
    fromDate = fromDateParam || getISTDate(-29)
    toDate = toDateParam || today
  }

  const bills = listBills({ fromDate, toDate })
  const hotels = listHotels()

  const totalSales = paiseToRupees(bills.reduce((s, b) => s + rupeesToPaise(b.finalPayableAmount), 0))
  const totalOriginalSales = paiseToRupees(bills.reduce((s, b) => s + rupeesToPaise(b.totalOriginalAmount), 0))
  const totalDiscountsGiven = paiseToRupees(bills.reduce((s, b) => s + rupeesToPaise(b.totalDiscountAmount), 0))
  const totalAmountReceived = paiseToRupees(bills.reduce((s, b) => s + rupeesToPaise(b.amountPaid), 0))
  const totalPendingPayments = paiseToRupees(bills.reduce((s, b) => s + rupeesToPaise(b.remainingBalance), 0))
  const totalQuantityKg = gramsToKg(bills.reduce((s, b) => s + kgToGrams(b.totalQuantityKg), 0))

  const hotelMap = new Map<string, HotelReportRow>()
  for (const h of hotels) {
    hotelMap.set(h.id, {
      hotelId: h.id,
      hotelName: h.name,
      mobile: h.mobile,
      defaultDiscountPerKg: h.defaultDiscountPerKg,
      ordersCount: 0,
      totalKg: 0,
      originalAmount: 0,
      totalDiscounts: 0,
      finalSales: 0,
      amountReceived: 0,
      outstandingBalance: 0,
    })
  }

  for (const b of bills) {
    let row = hotelMap.get(b.hotelId)
    if (!row) {
      row = {
        hotelId: b.hotelId,
        hotelName: b.hotelName,
        mobile: b.hotelMobile,
        defaultDiscountPerKg: b.hotelDefaultDiscountSnapshot,
        ordersCount: 0,
        totalKg: 0,
        originalAmount: 0,
        totalDiscounts: 0,
        finalSales: 0,
        amountReceived: 0,
        outstandingBalance: 0,
      }
      hotelMap.set(b.hotelId, row)
    }
    row.ordersCount += 1
    row.totalKg = gramsToKg(kgToGrams(row.totalKg) + kgToGrams(b.totalQuantityKg))
    row.originalAmount = paiseToRupees(rupeesToPaise(row.originalAmount) + rupeesToPaise(b.totalOriginalAmount))
    row.totalDiscounts = paiseToRupees(rupeesToPaise(row.totalDiscounts) + rupeesToPaise(b.totalDiscountAmount))
    row.finalSales = paiseToRupees(rupeesToPaise(row.finalSales) + rupeesToPaise(b.finalPayableAmount))
    row.amountReceived = paiseToRupees(rupeesToPaise(row.amountReceived) + rupeesToPaise(b.amountPaid))
    row.outstandingBalance = paiseToRupees(rupeesToPaise(row.outstandingBalance) + rupeesToPaise(b.remainingBalance))
  }

  const hotelWiseSales = Array.from(hotelMap.values()).sort((a, b) => b.finalSales - a.finalSales)
  const hotelOutstandingBalances: HotelBalanceSummary[] = hotels
    .map((h) => ({
      hotelId: h.id,
      hotelName: h.name,
      ownerName: h.ownerName,
      mobile: h.mobile,
      defaultDiscountPerKg: h.defaultDiscountPerKg,
      totalBills: h.totalBills,
      totalSales: h.totalSales,
      totalPaid: h.totalPaid,
      advancePaymentTotal: h.advancePaymentTotal,
      outstandingBalance: h.outstandingBalance,
      advanceCredit: h.advanceCredit,
      pendingApprovalAmount: h.pendingApprovalAmount,
      pendingApprovalCount: h.pendingApprovalCount,
    }))
    .sort((a, b) => b.outstandingBalance - a.outstandingBalance)

  return {
    period,
    fromDate,
    toDate,
    totalSales,
    totalOriginalSales,
    totalOrders: bills.length,
    totalQuantityKg,
    totalDiscountsGiven,
    totalAmountReceived,
    totalPendingPayments,
    hotelWiseSales,
    hotelOutstandingBalances,
    bills,
  }
}

export function getHotelPortalSummary(hotelId: string): HotelPortalSummary | null {
  const hotel = getHotelById(hotelId)
  if (!hotel) return null

  const bills = listBills({ hotelId })
  const payments = listPayments({ hotelId })

  const totalOriginalAmount = paiseToRupees(
    bills.reduce((s, b) => s + rupeesToPaise(b.totalOriginalAmount), 0)
  )
  const totalDiscountsSaved = paiseToRupees(
    bills.reduce((s, b) => s + rupeesToPaise(b.totalDiscountAmount), 0)
  )
  const totalBilledAmount = hotel.totalSales
  const totalPaidAmount = hotel.totalPaid
  const totalPendingBalance = hotel.outstandingBalance
  const totalKgSupplied = gramsToKg(
    bills.reduce((s, b) => s + kgToGrams(b.totalQuantityKg), 0)
  )

  return {
    hotel,
    dailyRate: getDailyRate(),
    totalBills: bills.length,
    totalOriginalAmount,
    totalDiscountsSaved,
    totalBilledAmount,
    totalPaidAmount,
    advancePaymentTotal: hotel.advancePaymentTotal,
    totalPendingBalance,
    availableAdvanceCredit: hotel.advanceCredit,
    pendingApprovalAmount: hotel.pendingApprovalAmount,
    pendingApprovalCount: hotel.pendingApprovalCount,
    totalKgSupplied,
    recentBills: bills.slice(0, 8),
    recentPayments: payments.slice(0, 8),
  }
}

// ==========================================
// GLOBAL DAILY CHICKEN RATE (REAL-TIME SYNC)
// ==========================================
export function getDailyRate(): DailyRateInfo {
  const db = getConnection()
  const row = db.prepare('SELECT * FROM daily_rate WHERE id = 1').get() as any
  if (!row) {
    return {
      ratePerKg: 280,
      updatedAt: new Date().toISOString(),
      updatedByName: 'Shop Owner',
    }
  }
  return {
    ratePerKg: paiseToRupees(Number(row.rate_paise)),
    updatedAt: row.updated_at,
    updatedByName: row.updated_by_name,
  }
}

export function getDailyRateHistory(limit = 20): DailyRateHistoryItem[] {
  const db = getConnection()
  const rows = db
    .prepare('SELECT * FROM daily_rate_history ORDER BY updated_at DESC LIMIT ?')
    .all(limit) as any[]
  return rows.map((r) => ({
    id: r.id,
    ratePerKg: paiseToRupees(Number(r.rate_paise)),
    previousRatePerKg:
      r.previous_rate_paise !== null && r.previous_rate_paise !== undefined
        ? paiseToRupees(Number(r.previous_rate_paise))
        : null,
    updatedByName: r.updated_by_name,
    updatedAt: r.updated_at,
  }))
}

export function updateDailyRate(ratePerKg: number, actor: User): DailyRateInfo {
  if (!Number.isFinite(ratePerKg) || ratePerKg <= 0) {
    throw new Error('Chicken rate per KG must be a positive number.')
  }

  const db = getConnection()
  const newRatePaise = rupeesToPaise(ratePerKg)
  const now = new Date().toISOString()

  db.exec('BEGIN IMMEDIATE;')
  try {
    const current = db.prepare('SELECT rate_paise FROM daily_rate WHERE id = 1').get() as
      | { rate_paise: number }
      | undefined
    const prevPaise = current ? Number(current.rate_paise) : null

    if (current) {
      db.prepare(`
        UPDATE daily_rate
        SET rate_paise = ?, updated_by_id = ?, updated_by_name = ?, updated_at = ?
        WHERE id = 1
      `).run(newRatePaise, actor.id, actor.fullName, now)
    } else {
      db.prepare(`
        INSERT INTO daily_rate (id, rate_paise, updated_by_id, updated_by_name, updated_at)
        VALUES (1, ?, ?, ?, ?)
      `).run(newRatePaise, actor.id, actor.fullName, now)
    }

    const histId = `rate_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`
    db.prepare(`
      INSERT INTO daily_rate_history (id, rate_paise, previous_rate_paise, updated_by_id, updated_by_name, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(histId, newRatePaise, prevPaise, actor.id, actor.fullName, now)

    db.exec('COMMIT;')

    const updatedInfo: DailyRateInfo = {
      ratePerKg: paiseToRupees(newRatePaise),
      updatedAt: now,
      updatedByName: actor.fullName,
    }
    // Broadcast immediately to all listening Hotel & Owner tabs via SSE
    broadcastDailyRate(updatedInfo)
    return updatedInfo
  } catch (err) {
    db.exec('ROLLBACK;')
    throw err
  }
}
