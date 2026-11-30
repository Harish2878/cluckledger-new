import { getSupabaseAdmin } from './supabase'
import {
  Bill,
  BillItem,
  DailyRateHistoryItem,
  DailyRateInfo,
  DashboardSummary,
  Hotel,
  HotelPortalSummary,
  HotelReportRow,
  PaymentApprovalStatus,
  PaymentMode,
  PaymentRecord,
  PaymentStatus,
  ReportData,
  User,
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

function getAdmin() {
  const admin = getAdminSafe()
  if (!admin) {
    throw new Error('Supabase is not configured. Please set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY or anon key.')
  }
  return admin
}

function getAdminSafe() {
  return getSupabaseAdmin()
}

// ----------------------------------------------------------------------------
// Seeding & Schema Helper
// ----------------------------------------------------------------------------
let seedPromise: Promise<void> | null = null

export async function ensureSupabaseSeeded(): Promise<void> {
  if (seedPromise) return seedPromise
  seedPromise = (async () => {
    const sb = getAdminSafe()
    if (!sb) return

    try {
      // Check if owner exists
      const { data: owner } = await sb
        .from('users')
        .select('id')
        .eq('username', 'admin')
        .maybeSingle()

      if (!owner) {
        const now = new Date().toISOString()
        await sb.from('users').insert({
          id: 'user_owner_1',
          username: 'admin',
          email: 'admin@chickenshop.in',
          full_name: 'Shop Owner',
          role: 'owner',
          hotel_id: null,
          password_hash: hashPassword('admin123'),
          shop_name: DEFAULT_SHOP_NAME,
          shop_contact: DEFAULT_SHOP_CONTACT,
          shop_address: DEFAULT_SHOP_ADDRESS,
          created_at: now,
          updated_at: now,
        })
      }

      // Check daily rate
      const { data: rate } = await sb.from('daily_rates').select('id').eq('id', 1).maybeSingle()
      if (!rate) {
        const now = new Date().toISOString()
        await sb.from('daily_rates').insert({
          id: 1,
          rate_paise: 28000,
          updated_by_id: 'user_owner_1',
          updated_by_name: 'Shop Owner',
          updated_at: now,
        })
        await sb.from('daily_rate_history').insert({
          id: `rate_${Date.now()}`,
          rate_paise: 28000,
          previous_rate_paise: null,
          updated_by_id: 'user_owner_1',
          updated_by_name: 'Shop Owner',
          updated_at: now,
        })
      }

      // Check bill sequence
      const { data: seq } = await sb.from('bill_sequence').select('id').eq('id', 1).maybeSingle()
      if (!seq) {
        await sb.from('bill_sequence').insert({ id: 1, last_seq: 1000 })
      }
    } catch (err) {
      console.warn('[Supabase] Initial seed check note:', err)
    }
  })()
  return seedPromise
}

// ----------------------------------------------------------------------------
// Authentication & Users
// ----------------------------------------------------------------------------
export async function supabaseAuthenticateUser(
  usernameOrEmail: string,
  password: string
): Promise<User | null> {
  await ensureSupabaseSeeded()
  const sb = getAdmin()
  const clean = usernameOrEmail.trim().toLowerCase()

  const { data: user, error } = await sb
    .from('users')
    .select('*')
    .or(`username.ilike.${clean},email.ilike.${clean}`)
    .maybeSingle()

  if (error || !user) return null

  const isValid = verifyPassword(password, user.password_hash)
  if (!isValid) return null

  let hotelName: string | null = null
  if (user.hotel_id) {
    const { data: h } = await sb.from('hotels').select('name').eq('id', user.hotel_id).maybeSingle()
    hotelName = h?.name || user.full_name
  }

  return {
    id: user.id,
    username: user.username,
    email: user.email,
    fullName: user.full_name,
    role: user.role === 'hotel' ? 'hotel' : 'owner',
    hotelId: user.hotel_id || null,
    hotelName,
    shopName: user.shop_name,
    shopContact: user.shop_contact,
    shopAddress: user.shop_address,
  }
}

export async function supabaseGetUserById(userId: string): Promise<User | null> {
  const sb = getAdmin()
  const { data: user, error } = await sb.from('users').select('*').eq('id', userId).maybeSingle()
  if (error || !user) return null

  let hotelName: string | null = null
  if (user.hotel_id) {
    const { data: h } = await sb.from('hotels').select('name').eq('id', user.hotel_id).maybeSingle()
    hotelName = h?.name || user.full_name
  }

  return {
    id: user.id,
    username: user.username,
    email: user.email,
    fullName: user.full_name,
    role: user.role === 'hotel' ? 'hotel' : 'owner',
    hotelId: user.hotel_id || null,
    hotelName,
    shopName: user.shop_name,
    shopContact: user.shop_contact,
    shopAddress: user.shop_address,
  }
}

export async function supabaseInitiatePasswordReset(usernameOrEmail: string): Promise<{
  found: boolean
  code?: string
  maskedEmail?: string
}> {
  const sb = getAdmin()
  const clean = usernameOrEmail.trim().toLowerCase()

  const { data: user } = await sb
    .from('users')
    .select('id, email')
    .or(`username.ilike.${clean},email.ilike.${clean}`)
    .maybeSingle()

  if (!user) {
    return { found: false }
  }

  const code = Math.floor(100000 + Math.random() * 900000).toString()
  await sb.from('users').update({ reset_code: code }).eq('id', user.id)

  const [local, domain] = (user.email || 'user@example.com').split('@')
  const maskedEmail = `${local.slice(0, 2)}***@${domain || 'mail.com'}`

  return { found: true, code, maskedEmail }
}

export async function supabaseCompletePasswordReset(
  usernameOrEmail: string,
  resetCode: string,
  newPassword: string
): Promise<{ success: boolean; error?: string }> {
  const sb = getAdmin()
  const clean = usernameOrEmail.trim().toLowerCase()

  const { data: user } = await sb
    .from('users')
    .select('id, reset_code')
    .or(`username.ilike.${clean},email.ilike.${clean}`)
    .maybeSingle()

  if (!user || !user.reset_code) {
    return { success: false, error: 'No pending reset code found. Please request a new code.' }
  }

  if (user.reset_code !== resetCode.trim()) {
    return { success: false, error: 'Invalid 6-digit reset code.' }
  }

  await sb
    .from('users')
    .update({
      password_hash: hashPassword(newPassword),
      reset_code: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', user.id)

  return { success: true }
}

// ----------------------------------------------------------------------------
// Shop Profile & Settings
// ----------------------------------------------------------------------------
export async function supabaseGetShopProfile(): Promise<{
  shopName: string
  shopContact: string
  shopAddress: string
}> {
  const sb = getAdmin()
  const { data: owner } = await sb
    .from('users')
    .select('shop_name, shop_contact, shop_address')
    .eq('role', 'owner')
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()

  return {
    shopName: owner?.shop_name || DEFAULT_SHOP_NAME,
    shopContact: owner?.shop_contact || DEFAULT_SHOP_CONTACT,
    shopAddress: owner?.shop_address || DEFAULT_SHOP_ADDRESS,
  }
}

export async function supabaseUpdateShopSettings(
  userId: string,
  settings: { shopName: string; shopContact: string; shopAddress: string }
): Promise<User> {
  const sb = getAdmin()
  await sb
    .from('users')
    .update({
      shop_name: settings.shopName.trim(),
      shop_contact: settings.shopContact.trim(),
      shop_address: settings.shopAddress.trim(),
      updated_at: new Date().toISOString(),
    })
    .eq('role', 'owner')

  const updated = await supabaseGetUserById(userId)
  if (!updated) throw new Error('User not found')

  broadcastPaymentUpdate({
    type: 'shop_updated',
    hotelId: '*',
    updatedAt: new Date().toISOString(),
  })

  return updated
}

// ----------------------------------------------------------------------------
// Hotels & Hotel Accounts
// ----------------------------------------------------------------------------
export async function supabaseListHotels(search?: string): Promise<Hotel[]> {
  await ensureSupabaseSeeded()
  const sb = getAdmin()

  let q = sb.from('hotels').select('*').order('created_at', { ascending: false })
  if (search && search.trim()) {
    const s = `%${search.trim()}%`
    q = q.or(`name.ilike.${s},owner_name.ilike.${s},mobile.ilike.${s}`)
  }
  const { data: rows, error } = await q
  if (error || !rows) return []

  // Fetch users for portal usernames
  const { data: portalUsers } = await sb.from('users').select('id, username, hotel_id').eq('role', 'hotel')
  const userMap = new Map<string, string>()
  portalUsers?.forEach((u) => {
    if (u.hotel_id) userMap.set(u.hotel_id, u.username)
  })

  // Fetch bills aggregation
  const { data: bills } = await sb.from('bills').select('hotel_id, final_payable_paise, total_discount_paise')
  const billAggMap = new Map<string, { count: number; sales: number; discount: number }>()
  bills?.forEach((b) => {
    const existing = billAggMap.get(b.hotel_id) || { count: 0, sales: 0, discount: 0 }
    existing.count += 1
    existing.sales += Number(b.final_payable_paise || 0)
    existing.discount += Number(b.total_discount_paise || 0)
    billAggMap.set(b.hotel_id, existing)
  })

  // Fetch payments aggregation
  const { data: payments } = await sb
    .from('payments')
    .select('hotel_id, amount_paise, approval_status, submitted_by_role, bill_id, notes')

  const payAggMap = new Map<
    string,
    { confirmedPaid: number; advancePaid: number; pendingAmount: number; pendingCount: number }
  >()
  payments?.forEach((p) => {
    const existing = payAggMap.get(p.hotel_id) || {
      confirmedPaid: 0,
      advancePaid: 0,
      pendingAmount: 0,
      pendingCount: 0,
    }
    const amt = Number(p.amount_paise || 0)
    if (p.approval_status === 'Approved') {
      existing.confirmedPaid += amt
      if (p.submitted_by_role === 'hotel' || !p.bill_id || (p.notes || '').toLowerCase().includes('advance')) {
        existing.advancePaid += amt
      }
    } else if (p.approval_status === 'Pending') {
      existing.pendingAmount += amt
      existing.pendingCount += 1
    }
    payAggMap.set(p.hotel_id, existing)
  })

  return rows.map((r) => {
    const bAgg = billAggMap.get(r.id) || { count: 0, sales: 0, discount: 0 }
    const pAgg = payAggMap.get(r.id) || { confirmedPaid: 0, advancePaid: 0, pendingAmount: 0, pendingCount: 0 }

    const totalSalesPaise = bAgg.sales
    const confirmedPaidPaise = pAgg.confirmedPaid
    const outstandingPaise = Math.max(0, totalSalesPaise - confirmedPaidPaise)
    const advanceCreditPaise = Math.max(0, confirmedPaidPaise - totalSalesPaise)

    return {
      id: r.id,
      name: r.name,
      ownerName: r.owner_name,
      mobile: r.mobile,
      address: r.address,
      defaultDiscountPerKg: paiseToRupees(Number(r.default_discount_paise || 0)),
      portalUsername: userMap.get(r.id) || null,
      notes: r.notes || undefined,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      totalBills: bAgg.count,
      totalSales: paiseToRupees(totalSalesPaise),
      totalDiscountGiven: paiseToRupees(bAgg.discount),
      totalPaid: paiseToRupees(confirmedPaidPaise),
      advancePaymentTotal: paiseToRupees(pAgg.advancePaid),
      outstandingBalance: paiseToRupees(outstandingPaise),
      advanceCredit: paiseToRupees(advanceCreditPaise),
      pendingApprovalAmount: paiseToRupees(pAgg.pendingAmount),
      pendingApprovalCount: pAgg.pendingCount,
    }
  })
}

export async function supabaseGetHotelById(id: string): Promise<Hotel | null> {
  const all = await supabaseListHotels()
  return all.find((h) => h.id === id) || null
}

export async function supabaseCreateHotel(input: {
  name: string
  ownerName?: string
  mobile: string
  address?: string
  defaultDiscountPerKg?: number
  notes?: string
  portalUsername?: string
  portalPassword?: string
}): Promise<Hotel> {
  const sb = getAdmin()
  const id = `hotel_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`
  const now = new Date().toISOString()
  const discPaise = rupeesToPaise(Number(input.defaultDiscountPerKg) || 0)

  const { error } = await sb.from('hotels').insert({
    id,
    name: input.name.trim(),
    owner_name: (input.ownerName || '').trim(),
    mobile: input.mobile.trim(),
    address: (input.address || '').trim(),
    default_discount_paise: discPaise,
    notes: input.notes?.trim() || null,
    created_at: now,
    updated_at: now,
  })

  if (error) throw new Error(error.message)

  if (input.portalUsername?.trim()) {
    const uName = input.portalUsername.trim().toLowerCase()
    const pass = input.portalPassword?.trim() || `${uName}123`
    await sb.from('users').insert({
      id: `user_${id}`,
      username: uName,
      email: `${uName}@cluckledger.local`,
      full_name: input.name.trim(),
      role: 'hotel',
      hotel_id: id,
      password_hash: hashPassword(pass),
      shop_name: DEFAULT_SHOP_NAME,
      shop_contact: DEFAULT_SHOP_CONTACT,
      shop_address: DEFAULT_SHOP_ADDRESS,
      created_at: now,
      updated_at: now,
    })
  }

  const created = await supabaseGetHotelById(id)
  if (!created) throw new Error('Hotel creation failed')
  return created
}

export async function supabaseUpdateHotel(
  id: string,
  input: {
    name?: string
    ownerName?: string
    mobile?: string
    address?: string
    defaultDiscountPerKg?: number
    notes?: string
    portalUsername?: string
    portalPassword?: string
  }
): Promise<Hotel> {
  const sb = getAdmin()
  const now = new Date().toISOString()
  const updates: any = { updated_at: now }

  if (input.name !== undefined) updates.name = input.name.trim()
  if (input.ownerName !== undefined) updates.owner_name = input.ownerName.trim()
  if (input.mobile !== undefined) updates.mobile = input.mobile.trim()
  if (input.address !== undefined) updates.address = input.address.trim()
  if (input.defaultDiscountPerKg !== undefined) {
    updates.default_discount_paise = rupeesToPaise(Number(input.defaultDiscountPerKg) || 0)
  }
  if (input.notes !== undefined) updates.notes = input.notes?.trim() || null

  await sb.from('hotels').update(updates).eq('id', id)

  if (input.portalUsername?.trim()) {
    const uName = input.portalUsername.trim().toLowerCase()
    const { data: existingUser } = await sb.from('users').select('id').eq('hotel_id', id).maybeSingle()

    if (existingUser) {
      const uUpdates: any = { username: uName, updated_at: now }
      if (input.portalPassword?.trim()) {
        uUpdates.password_hash = hashPassword(input.portalPassword.trim())
      }
      await sb.from('users').update(uUpdates).eq('id', existingUser.id)
    } else {
      const pass = input.portalPassword?.trim() || `${uName}123`
      await sb.from('users').insert({
        id: `user_${id}`,
        username: uName,
        email: `${uName}@cluckledger.local`,
        full_name: updates.name || 'Hotel Portal',
        role: 'hotel',
        hotel_id: id,
        password_hash: hashPassword(pass),
        shop_name: DEFAULT_SHOP_NAME,
        shop_contact: DEFAULT_SHOP_CONTACT,
        shop_address: DEFAULT_SHOP_ADDRESS,
        created_at: now,
        updated_at: now,
      })
    }
  }

  const updated = await supabaseGetHotelById(id)
  if (!updated) throw new Error('Hotel update failed')
  return updated
}

export async function supabaseDeleteHotel(id: string): Promise<{ deleted: boolean; error?: string }> {
  const sb = getAdmin()
  const { error } = await sb.from('hotels').delete().eq('id', id)
  if (error) return { deleted: false, error: error.message }
  await sb.from('users').delete().eq('hotel_id', id)
  return { deleted: true }
}

// ----------------------------------------------------------------------------
// Daily Paper Rate
// ----------------------------------------------------------------------------
export async function supabaseGetDailyRate(): Promise<DailyRateInfo> {
  await ensureSupabaseSeeded()
  const sb = getAdmin()
  const { data: rate } = await sb.from('daily_rates').select('*').eq('id', 1).maybeSingle()

  if (!rate) {
    return {
      ratePerKg: 280,
      updatedAt: new Date().toISOString(),
      updatedByName: 'Shop Owner',
    }
  }

  return {
    ratePerKg: paiseToRupees(Number(rate.rate_paise || 28000)),
    updatedAt: rate.updated_at,
    updatedByName: rate.updated_by_name || 'Shop Owner',
  }
}

export async function supabaseGetDailyRateHistory(limit = 20): Promise<DailyRateHistoryItem[]> {
  const sb = getAdmin()
  const { data: rows } = await sb
    .from('daily_rate_history')
    .select('*')
    .order('updated_at', { ascending: false })
    .limit(limit)

  if (!rows) return []

  return rows.map((r) => ({
    id: r.id,
    ratePerKg: paiseToRupees(Number(r.rate_paise)),
    previousRatePerKg: r.previous_rate_paise ? paiseToRupees(Number(r.previous_rate_paise)) : null,
    updatedAt: r.updated_at,
    updatedByName: r.updated_by_name,
  }))
}

export async function supabaseUpdateDailyRate(ratePerKg: number, actor: User): Promise<DailyRateInfo> {
  const sb = getAdmin()
  const now = new Date().toISOString()
  const newRatePaise = rupeesToPaise(ratePerKg)

  const { data: prev } = await sb.from('daily_rates').select('rate_paise').eq('id', 1).maybeSingle()
  const prevPaise = prev ? Number(prev.rate_paise) : null

  await sb.from('daily_rates').upsert({
    id: 1,
    rate_paise: newRatePaise,
    updated_by_id: actor.id,
    updated_by_name: actor.fullName,
    updated_at: now,
  })

  await sb.from('daily_rate_history').insert({
    id: `rate_${Date.now()}`,
    rate_paise: newRatePaise,
    previous_rate_paise: prevPaise,
    updated_by_id: actor.id,
    updated_by_name: actor.fullName,
    updated_at: now,
  })

  const rateInfo: DailyRateInfo = {
    ratePerKg,
    updatedAt: now,
    updatedByName: actor.fullName,
  }

  broadcastDailyRate(rateInfo)
  return rateInfo
}

// ----------------------------------------------------------------------------
// Bills & Billing
// ----------------------------------------------------------------------------
export async function supabaseListBills(filters?: {
  hotelId?: string
  date?: string
  fromDate?: string
  toDate?: string
  paymentStatus?: string
  search?: string
}): Promise<Bill[]> {
  const sb = getAdmin()
  let q = sb.from('bills').select('*').order('created_at', { ascending: false })

  if (filters?.hotelId) q = q.eq('hotel_id', filters.hotelId)
  if (filters?.date) q = q.eq('bill_date', filters.date)
  if (filters?.fromDate) q = q.gte('bill_date', filters.fromDate)
  if (filters?.toDate) q = q.lte('bill_date', filters.toDate)
  if (filters?.paymentStatus) q = q.eq('payment_status', filters.paymentStatus)
  if (filters?.search?.trim()) {
    const s = `%${filters.search.trim()}%`
    q = q.or(`bill_no.ilike.${s},hotel_name.ilike.${s}`)
  }

  const { data: rows, error } = await q
  if (error || !rows) return []

  const billIds = rows.map((r) => r.id)
  let itemsByBill = new Map<string, BillItem[]>()

  if (billIds.length > 0) {
    const { data: items } = await sb
      .from('bill_items')
      .select('*')
      .in('bill_id', billIds)
      .order('item_no', { ascending: true })

    items?.forEach((it) => {
      const arr = itemsByBill.get(it.bill_id) || []
      arr.push({
        id: it.id,
        billId: it.bill_id,
        itemName: it.item_name,
        quantityKg: gramsToKg(Number(it.quantity_grams)),
        originalRatePerKg: paiseToRupees(Number(it.original_rate_paise)),
        discountPerKg: paiseToRupees(Number(it.discount_paise)),
        finalRatePerKg: paiseToRupees(Number(it.final_rate_paise)),
        originalAmount: paiseToRupees(Number(it.original_amount_paise)),
        totalDiscount: paiseToRupees(Number(it.total_discount_paise)),
        finalAmount: paiseToRupees(Number(it.final_amount_paise)),
      })
      itemsByBill.set(it.bill_id, arr)
    })
  }

  return rows.map((r) => ({
    id: r.id,
    billNo: r.bill_no,
    date: r.bill_date,
    hotelId: r.hotel_id,
    hotelName: r.hotel_name,
    hotelOwnerName: r.hotel_owner_name,
    hotelMobile: r.hotel_mobile,
    hotelAddress: r.hotel_address,
    hotelDefaultDiscountSnapshot: paiseToRupees(Number(r.hotel_default_discount_paise || 0)),
    billDiscountOverridePerKg: r.bill_discount_override_paise
      ? paiseToRupees(Number(r.bill_discount_override_paise))
      : null,
    totalQuantityKg: gramsToKg(Number(r.total_quantity_grams)),
    totalOriginalAmount: paiseToRupees(Number(r.total_original_paise)),
    totalDiscountAmount: paiseToRupees(Number(r.total_discount_paise)),
    finalPayableAmount: paiseToRupees(Number(r.final_payable_paise)),
    amountPaid: paiseToRupees(Number(r.amount_paid_paise || 0)),
    remainingBalance: paiseToRupees(Number(r.remaining_balance_paise || 0)),
    paymentStatus: r.payment_status as PaymentStatus,
    paymentMode: r.payment_mode as PaymentMode,
    notes: r.notes || undefined,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    items: itemsByBill.get(r.id) || [],
  }))
}

export async function supabaseGetBillById(id: string): Promise<Bill | null> {
  const bills = await supabaseListBills()
  return bills.find((b) => b.id === id) || null
}

export async function supabaseCreateBill(input: {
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
}): Promise<Bill> {
  const sb = getAdmin()
  const hotel = await supabaseGetHotelById(input.hotelId)
  if (!hotel) throw new Error('Selected hotel not found.')

  const defaultDisc = hotel.defaultDiscountPerKg
  const overrideDisc =
    input.billDiscountOverridePerKg !== undefined &&
    input.billDiscountOverridePerKg !== null &&
    !isNaN(Number(input.billDiscountOverridePerKg))
      ? Number(input.billDiscountOverridePerKg)
      : null

  const calculatedItems = input.items.map((it, idx) => {
    return calculateBillItem({
      id: `it_${idx + 1}`,
      itemName: it.itemName,
      quantityKg: it.quantityKg,
      originalRatePerKg: it.originalRatePerKg,
      discountPerKg: it.discountPerKg,
    })
  })

  const totalGrams = calculatedItems.reduce((s, it) => s + kgToGrams(it.quantityKg), 0)
  const totalOrigPaise = calculatedItems.reduce((s, it) => s + rupeesToPaise(it.originalAmount), 0)
  const totalDiscPaise = calculatedItems.reduce((s, it) => s + rupeesToPaise(it.totalDiscount), 0)
  const finalPayablePaise = totalOrigPaise - totalDiscPaise

  const requestedAdvance = Math.max(0, rupeesToPaise(Number(input.advancePaid) || 0))
  const paidPaise = Math.min(requestedAdvance, finalPayablePaise)
  const remPaise = Math.max(0, finalPayablePaise - paidPaise)
  const status = derivePaymentStatus(finalPayablePaise, paidPaise)

  // Increment bill sequence
  const { data: seqRow } = await sb.from('bill_sequence').select('last_seq').eq('id', 1).maybeSingle()
  const nextSeq = (seqRow?.last_seq ? Number(seqRow.last_seq) : 1000) + 1
  await sb.from('bill_sequence').upsert({ id: 1, last_seq: nextSeq })

  const now = new Date().toISOString()
  const billId = `bill_${Date.now()}`
  const billNo = `CS-${new Date().getFullYear()}-${nextSeq}`

  await sb.from('bills').insert({
    id: billId,
    bill_no: billNo,
    bill_date: input.date || getISTDate(0),
    hotel_id: hotel.id,
    hotel_name: hotel.name,
    hotel_owner_name: hotel.ownerName || '',
    hotel_mobile: hotel.mobile || '',
    hotel_address: hotel.address || '',
    hotel_default_discount_paise: rupeesToPaise(defaultDisc),
    bill_discount_override_paise: overrideDisc !== null ? rupeesToPaise(overrideDisc) : null,
    total_quantity_grams: totalGrams,
    total_original_paise: totalOrigPaise,
    total_discount_paise: totalDiscPaise,
    final_payable_paise: finalPayablePaise,
    amount_paid_paise: paidPaise,
    remaining_balance_paise: remPaise,
    payment_status: status,
    payment_mode: input.paymentMode,
    notes: input.notes?.trim() || null,
    created_at: now,
    updated_at: now,
  })

  // Insert bill items
  const itemInserts = calculatedItems.map((it, idx) => ({
    id: `${billId}_it_${idx + 1}`,
    bill_id: billId,
    item_no: idx + 1,
    item_name: it.itemName,
    quantity_grams: kgToGrams(it.quantityKg),
    original_rate_paise: rupeesToPaise(it.originalRatePerKg),
    discount_paise: rupeesToPaise(it.discountPerKg),
    final_rate_paise: rupeesToPaise(it.finalRatePerKg),
    original_amount_paise: rupeesToPaise(it.originalAmount),
    total_discount_paise: rupeesToPaise(it.totalDiscount),
    final_amount_paise: rupeesToPaise(it.finalAmount),
  }))

  await sb.from('bill_items').insert(itemInserts)

  // Record payment if paid
  if (paidPaise > 0) {
    await sb.from('payments').insert({
      id: `pay_${Date.now()}`,
      bill_id: billId,
      bill_no: billNo,
      hotel_id: hotel.id,
      hotel_name: hotel.name,
      amount_paise: paidPaise,
      payment_date: input.date || getISTDate(0),
      payment_mode: input.paymentMode,
      transaction_ref: `${input.paymentMode.toUpperCase()}-${billNo.slice(-4)}`,
      notes: `Advance payment received on bill ${billNo}`,
      approval_status: 'Approved',
      submitted_by_role: 'owner',
      submitted_by_name: 'Shop Owner',
      created_at: now,
    })
  }

  broadcastPaymentUpdate({
    type: 'bill_created',
    hotelId: hotel.id,
    billId,
    updatedAt: now,
  })

  const created = await supabaseGetBillById(billId)
  if (!created) throw new Error('Bill retrieval failed after creation')
  return created
}

export async function supabaseDeleteBill(id: string): Promise<boolean> {
  const sb = getAdmin()
  const { data: bill } = await sb.from('bills').select('hotel_id').eq('id', id).maybeSingle()
  const { error } = await sb.from('bills').delete().eq('id', id)
  if (error) return false

  if (bill) {
    broadcastPaymentUpdate({
      type: 'payment_reviewed',
      hotelId: bill.hotel_id,
      updatedAt: new Date().toISOString(),
    })
  }
  return true
}

export async function supabaseGetItemNameSuggestions(): Promise<string[]> {
  const sb = getAdmin()
  const { data: items } = await sb.from('bill_items').select('item_name').order('item_name', { ascending: true })
  const set = new Set<string>()
  items?.forEach((it) => {
    if (it.item_name?.trim()) set.add(it.item_name.trim())
  })
  if (set.size === 0) {
    ;['Skinless Chicken', 'Curry Cut', 'Boneless', 'Full Body Chicken', 'Wings', 'Liver', 'Leg Pieces'].forEach(
      (n) => set.add(n)
    )
  }
  return Array.from(set)
}

// ----------------------------------------------------------------------------
// Payments (Submissions, Approvals, & Records)
// ----------------------------------------------------------------------------
export async function supabaseListPayments(filters?: {
  hotelId?: string
  billId?: string
  approvalStatus?: PaymentApprovalStatus
}): Promise<PaymentRecord[]> {
  const sb = getAdmin()
  let q = sb.from('payments').select('*').order('created_at', { ascending: false })

  if (filters?.hotelId) q = q.eq('hotel_id', filters.hotelId)
  if (filters?.billId) q = q.eq('bill_id', filters.billId)
  if (filters?.approvalStatus) q = q.eq('approval_status', filters.approvalStatus)

  const { data: rows, error } = await q
  if (error || !rows) return []

  return rows.map((r) => ({
    id: r.id,
    billId: r.bill_id || null,
    billNo: r.bill_no || null,
    hotelId: r.hotel_id,
    hotelName: r.hotel_name,
    amount: paiseToRupees(Number(r.amount_paise)),
    paymentDate: r.payment_date,
    paymentMode: r.payment_mode as PaymentMode,
    transactionRef: r.transaction_ref || null,
    notes: r.notes || null,
    approvalStatus: r.approval_status as PaymentApprovalStatus,
    submittedByRole: r.submitted_by_role as 'owner' | 'hotel',
    submittedByName: r.submitted_by_name,
    receiptUrl: r.receipt_url || null,
    receiptName: r.receipt_name || null,
    approvedAt: r.approved_at || null,
    approvedByName: r.approved_by_name || null,
    rejectionReason: r.rejection_reason || null,
    createdAt: r.created_at,
  }))
}

export async function supabaseGetPaymentById(id: string): Promise<PaymentRecord | null> {
  const payments = await supabaseListPayments()
  return payments.find((p) => p.id === id) || null
}

export async function supabaseGetPaymentByReceiptUrl(receiptUrl: string): Promise<PaymentRecord | null> {
  const payments = await supabaseListPayments()
  return payments.find((p) => p.receiptUrl === receiptUrl) || null
}

export async function supabaseSubmitHotelPayment(input: {
  hotelId: string
  amount: number
  paymentDate?: string
  paymentMode: PaymentMode
  transactionRef?: string
  notes?: string
  receiptUrl?: string | null
  receiptName?: string | null
  submittedByName?: string
}): Promise<PaymentRecord> {
  const sb = getAdmin()
  const hotel = await supabaseGetHotelById(input.hotelId)
  if (!hotel) throw new Error('Hotel not found')

  const id = `pay_sub_${Date.now()}`
  const now = new Date().toISOString()
  const pDate = input.paymentDate || getISTDate(0)

  await sb.from('payments').insert({
    id,
    bill_id: null,
    bill_no: null,
    hotel_id: hotel.id,
    hotel_name: hotel.name,
    amount_paise: rupeesToPaise(input.amount),
    payment_date: pDate,
    payment_mode: input.paymentMode,
    transaction_ref: input.transactionRef?.trim() || null,
    notes: input.notes?.trim() || null,
    approval_status: 'Pending',
    submitted_by_role: 'hotel',
    submitted_by_name: input.submittedByName || hotel.ownerName || hotel.name,
    receipt_url: input.receiptUrl || null,
    receipt_name: input.receiptName || null,
    created_at: now,
  })

  broadcastPaymentUpdate({
    type: 'payment_submitted',
    hotelId: hotel.id,
    updatedAt: now,
  })

  const created = await supabaseGetPaymentById(id)
  if (!created) throw new Error('Failed to retrieve submitted payment')
  return created
}

export async function supabaseReviewPayment(input: {
  paymentId: string
  decision: 'Approved' | 'Rejected'
  rejectionReason?: string
  actor: User
}): Promise<PaymentRecord> {
  const sb = getAdmin()
  const payment = await supabaseGetPaymentById(input.paymentId)
  if (!payment) throw new Error('Payment not found')

  const now = new Date().toISOString()
  await sb
    .from('payments')
    .update({
      approval_status: input.decision,
      approved_at: input.decision === 'Approved' ? now : null,
      approved_by_name: input.decision === 'Approved' ? input.actor.fullName : null,
      rejection_reason: input.decision === 'Rejected' ? input.rejectionReason?.trim() || 'Declined by owner' : null,
    })
    .eq('id', input.paymentId)

  broadcastPaymentUpdate({
    type: 'payment_reviewed',
    hotelId: payment.hotelId,
    updatedAt: now,
  })

  const updated = await supabaseGetPaymentById(input.paymentId)
  if (!updated) throw new Error('Payment retrieval failed after review')
  return updated
}

export async function supabaseRecordPayment(input: {
  hotelId: string
  billId?: string | null
  amount: number
  paymentDate?: string
  paymentMode: PaymentMode
  transactionRef?: string
  notes?: string
}): Promise<PaymentRecord> {
  const sb = getAdmin()
  const hotel = await supabaseGetHotelById(input.hotelId)
  if (!hotel) throw new Error('Hotel not found')

  const id = `pay_${Date.now()}`
  const now = new Date().toISOString()
  const pDate = input.paymentDate || getISTDate(0)

  let billNo: string | null = null
  if (input.billId) {
    const b = await supabaseGetBillById(input.billId)
    billNo = b?.billNo || null
  }

  await sb.from('payments').insert({
    id,
    bill_id: input.billId || null,
    bill_no: billNo,
    hotel_id: hotel.id,
    hotel_name: hotel.name,
    amount_paise: rupeesToPaise(input.amount),
    payment_date: pDate,
    payment_mode: input.paymentMode,
    transaction_ref: input.transactionRef?.trim() || null,
    notes: input.notes?.trim() || null,
    approval_status: 'Approved',
    submitted_by_role: 'owner',
    submitted_by_name: 'Shop Owner',
    created_at: now,
  })

  broadcastPaymentUpdate({
    type: 'payment_recorded',
    hotelId: hotel.id,
    updatedAt: now,
  })

  const created = await supabaseGetPaymentById(id)
  if (!created) throw new Error('Payment creation failed')
  return created
}

// ----------------------------------------------------------------------------
// Dashboards & Reports
// ----------------------------------------------------------------------------
export async function supabaseGetDashboardSummary(): Promise<DashboardSummary> {
  const today = getISTDate(0)
  const hotels = await supabaseListHotels()
  const bills = await supabaseListBills()
  const payments = await supabaseListPayments()
  const rateInfo = await supabaseGetDailyRate()

  const todayBills = bills.filter((b) => b.date === today)
  const todayPayments = payments.filter((p) => p.paymentDate === today && p.approvalStatus === 'Approved')

  const todaySales = paiseToRupees(todayBills.reduce((s, b) => s + rupeesToPaise(b.finalPayableAmount), 0))
  const todayDiscountGiven = paiseToRupees(todayBills.reduce((s, b) => s + rupeesToPaise(b.totalDiscountAmount), 0))
  const todayReceived = paiseToRupees(todayPayments.reduce((s, p) => s + rupeesToPaise(p.amount), 0))

  const totalSales = paiseToRupees(bills.reduce((s, b) => s + rupeesToPaise(b.finalPayableAmount), 0))
  const totalDiscountGiven = paiseToRupees(bills.reduce((s, b) => s + rupeesToPaise(b.totalDiscountAmount), 0))
  const totalKgSold = gramsToKg(bills.reduce((s, b) => s + kgToGrams(b.totalQuantityKg), 0))

  const pendingPayments = payments.filter((p) => p.approvalStatus === 'Pending')
  const totalAmountReceived = paiseToRupees(hotels.reduce((s, h) => s + rupeesToPaise(h.totalPaid), 0))
  const totalPendingPayments = paiseToRupees(hotels.reduce((s, h) => s + rupeesToPaise(h.outstandingBalance), 0))
  const totalAdvanceCredit = paiseToRupees(hotels.reduce((s, h) => s + rupeesToPaise(h.advanceCredit), 0))
  const pendingApprovalAmount = paiseToRupees(pendingPayments.reduce((s, p) => s + rupeesToPaise(p.amount), 0))

  const hotelBalances = hotels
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
    todaySales,
    todayOrders: todayBills.length,
    todayDiscountGiven,
    todayReceived,
    totalBills: bills.length,
    totalSales,
    totalDiscountGiven,
    totalAmountReceived,
    totalPendingPayments,
    totalAdvanceCredit,
    pendingApprovalCount: pendingPayments.length,
    pendingApprovalAmount,
    pendingPayments,
    totalKgSold,
    dailyRate: rateInfo,
    recentOrders: bills.slice(0, 8),
    hotelBalances,
  }
}

export async function supabaseGetHotelPortalSummary(hotelId: string): Promise<HotelPortalSummary | null> {
  const hotel = await supabaseGetHotelById(hotelId)
  if (!hotel) return null

  const bills = await supabaseListBills({ hotelId })
  const payments = await supabaseListPayments({ hotelId })
  const rateInfo = await supabaseGetDailyRate()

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
    dailyRate: rateInfo,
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

export async function supabaseGetReportData(
  period: 'daily' | 'weekly' | 'monthly' | 'custom',
  fromDateParam?: string,
  toDateParam?: string
): Promise<ReportData> {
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

  const bills = await supabaseListBills({ fromDate, toDate })
  const hotels = await supabaseListHotels()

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
  const hotelOutstandingBalances = hotels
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

export async function supabaseClearAllData(): Promise<void> {
  const sb = getAdmin()
  await sb.from('bill_items').delete().neq('id', '')
  await sb.from('payments').delete().neq('id', '')
  await sb.from('bills').delete().neq('id', '')
  await sb.from('users').delete().eq('role', 'hotel')
  await sb.from('hotels').delete().neq('id', '')
  await sb.from('bill_sequence').upsert({ id: 1, last_seq: 1000 })
}
