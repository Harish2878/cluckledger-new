import crypto from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { createSupabaseRouteAuthClient, getSupabaseAdmin } from './supabase'
import {
  AuditLogItem,
  Bill,
  BillItem,
  DailyRateHistoryItem,
  DailyRateInfo,
  DashboardSummary,
  Hotel,
  HotelPortalSummary,
  HotelReportRow,
  HotelWhatsappSummary,
  OpeningBalanceHistoryItem,
  OrderRequest,
  OrderRequestItem,
  OrderRequestStatus,
  PaymentApprovalStatus,
  PaymentMode,
  PaymentRecord,
  PaymentStatus,
  PushSubscriptionRecord,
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
import { broadcastDailyRate, broadcastPaymentUpdate } from './rate-bus'
import { getAppBaseUrl, logServerError, redactLogMeta } from './security'
import {
  DEFAULT_SHOP_ADDRESS,
  DEFAULT_SHOP_CONTACT,
  DEFAULT_SHOP_NAME,
} from './branding'

function mustData<T>(res: { data: T; error: { message: string } | null }, context: string): T {
  if (res.error) {
    throw new Error(`[Supabase:${context}] ${res.error.message}`)
  }
  return res.data
}

function mustOk(res: { error: { message: string } | null }, context: string): void {
  if (res.error) {
    throw new Error(`[Supabase:${context}] ${res.error.message}`)
  }
}

function sanitizePostgrestPattern(val: string): string {
  return val.replace(/[%_,()]/g, ' ').trim()
}

// ----------------------------------------------------------------------------
// Bootstrap Seed & Auth Account Linking
// ----------------------------------------------------------------------------
let seedDone = false
let inFlightSeed: Promise<void> | null = null

async function findAuthUserIdByEmail(email: string): Promise<string | null> {
  const sb = getSupabaseAdmin()
  let page = 1
  const cleanEmail = email.trim().toLowerCase()
  while (true) {
    const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 200 })
    if (error || !data) return null
    const found = data.users.find((u) => (u.email || '').toLowerCase() === cleanEmail)
    if (found) return found.id
    if (data.users.length < 200) return null
    page += 1
  }
}

async function provisionAuthUser(params: {
  profileId: string
  username: string
  email: string
  role: UserRole
  hotelId: string | null
  passwordPlain: string
}): Promise<string> {
  const sb = getSupabaseAdmin()
  const existingUid = await findAuthUserIdByEmail(params.email)
  if (existingUid) {
    const { error: updErr } = await sb.auth.admin.updateUserById(existingUid, {
      password: params.passwordPlain,
      email_confirm: true,
      user_metadata: {
        app_user_id: params.profileId,
        username: params.username,
        role: params.role,
        hotel_id: params.hotelId,
      },
    })
    if (updErr) {
      throw new Error(updErr.message)
    }
    return existingUid
  }

  const { data, error } = await sb.auth.admin.createUser({
    email: params.email,
    password: params.passwordPlain,
    email_confirm: true,
    user_metadata: {
      app_user_id: params.profileId,
      username: params.username,
      role: params.role,
      hotel_id: params.hotelId,
    },
  })
  if (error || !data.user) {
    throw new Error(error?.message || 'Failed to provision Supabase Auth account')
  }
  return data.user.id
}

function createEphemeralAuthClient() {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || '').trim()
  const pubKey = (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
  ).trim()
  return createClient(url, pubKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

export async function ensureSupabaseSeeded(): Promise<void> {
  if (seedDone) return
  if (inFlightSeed) return inFlightSeed

  inFlightSeed = (async () => {
    const sb = getSupabaseAdmin()
    const now = new Date().toISOString()

    // 1. Ensure initial Shop Owner profile exists & is linked to Supabase Auth
    const { data: owners, error: ownerErr } = await sb
      .from('users')
      .select('id, auth_user_id, email, username, role, hotel_id')
      .eq('role', 'owner')
      .limit(1)

    if (ownerErr) {
      throw new Error(`Supabase tables not initialized: ${ownerErr.message}`)
    }

    if (!owners || owners.length === 0) {
      const configuredAdminPass = (process.env.INITIAL_ADMIN_PASSWORD || '').trim()
      if (!configuredAdminPass && process.env.NODE_ENV === 'production') {
        throw new Error(
          'INITIAL_ADMIN_PASSWORD must be set in production when bootstrapping a new empty database.'
        )
      }
      const initialAdminPass = configuredAdminPass || crypto.randomBytes(18).toString('base64url')
      const authUid = await provisionAuthUser({
        profileId: 'user_owner_1',
        username: 'admin',
        email: 'admin@chickenshop.in',
        role: 'owner',
        hotelId: null,
        passwordPlain: initialAdminPass,
      })

      mustOk(
        await sb.from('users').upsert(
          {
            id: 'user_owner_1',
            auth_user_id: authUid,
            username: 'admin',
            email: 'admin@chickenshop.in',
            full_name: 'Shop Owner',
            role: 'owner',
            hotel_id: null,
            shop_name: DEFAULT_SHOP_NAME,
            shop_contact: DEFAULT_SHOP_CONTACT,
            shop_address: DEFAULT_SHOP_ADDRESS,
            created_at: now,
            updated_at: now,
          },
          { onConflict: 'id' }
        ),
        'seedOwner'
      )
    }

    // 2. Ensure monotonic bill_sequence exists (daily_rates is NOT seeded with a fixed value)
    const { data: seq } = await sb.from('bill_sequence').select('id').eq('id', 1).maybeSingle()
    if (!seq) {
      await sb.from('bill_sequence').insert({ id: 1, last_seq: 1000 })
    }

    seedDone = true
  })().finally(() => {
    inFlightSeed = null
  })

  return inFlightSeed
}

// ----------------------------------------------------------------------------
// Users & Supabase Auth
// ----------------------------------------------------------------------------
async function mapUserRow(row: any): Promise<User> {
  const sb = getSupabaseAdmin()
  let hotelName: string | null = null
  if (row.hotel_id) {
    const { data: h } = await sb.from('hotels').select('name').eq('id', row.hotel_id).maybeSingle()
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

async function findProfileByIdentifier(usernameOrEmail: string): Promise<any | null> {
  const sb = getSupabaseAdmin()
  const clean = usernameOrEmail.trim().toLowerCase()
  const byUsername = await sb.from('users').select('*').ilike('username', clean).maybeSingle()
  if (byUsername.error) throw new Error(byUsername.error.message)
  if (byUsername.data) return byUsername.data

  const byEmail = await sb.from('users').select('*').ilike('email', clean).maybeSingle()
  if (byEmail.error) throw new Error(byEmail.error.message)
  return byEmail.data || null
}

export async function supabaseAuthenticateUser(
  usernameOrEmail: string,
  password: string,
  req?: NextRequest
): Promise<{ user: User | null; applyCookies?: <T extends NextResponse>(res: T) => T }> {
  await ensureSupabaseSeeded()
  const profile = await findProfileByIdentifier(usernameOrEmail)
  if (!profile || !profile.auth_user_id) {
    return { user: null }
  }

  // Authenticate strictly through Supabase Auth (no legacy password_hash verification)
  if (req) {
    const { supabase, applyCookies } = createSupabaseRouteAuthClient(req)
    const { data, error } = await supabase.auth.signInWithPassword({
      email: profile.email,
      password,
    })
    if (error || !data.user) {
      return { user: null }
    }
    return { user: await mapUserRow(profile), applyCookies }
  }

  const client = createEphemeralAuthClient()
  const { data, error } = await client.auth.signInWithPassword({
    email: profile.email,
    password,
  })
  if (error || !data.user) {
    return { user: null }
  }
  return { user: await mapUserRow(profile) }
}

export async function supabaseGetUserById(userId: string): Promise<User | null> {
  const sb = getSupabaseAdmin()
  const { data: row, error } = await sb.from('users').select('*').eq('id', userId).maybeSingle()
  if (error || !row) return null
  return mapUserRow(row)
}

export async function supabaseGetUserByAuthUid(authUid: string, email?: string | null): Promise<User | null> {
  const sb = getSupabaseAdmin()
  const { data: byUid } = await sb.from('users').select('*').eq('auth_user_id', authUid).maybeSingle()
  if (byUid) return mapUserRow(byUid)

  if (email) {
    const { data: byEmail } = await sb.from('users').select('*').ilike('email', email.trim()).maybeSingle()
    // Only auto-link when no auth_user_id is already bound (prevents hijacking linked profiles)
    if (byEmail && !byEmail.auth_user_id) {
      await sb.from('users').update({ auth_user_id: authUid }).eq('id', byEmail.id)
      return mapUserRow(byEmail)
    }
  }
  return null
}

function isSyntheticInternalEmail(email: string): boolean {
  const lower = String(email || '').trim().toLowerCase()
  return lower.endsWith('@hotel.chickenshop.in') || lower.endsWith('@chickenshop.in')
}

export async function supabaseInitiatePasswordReset(
  usernameOrEmail: string,
  req?: NextRequest
): Promise<{
  found: boolean
  code?: string
  maskedEmail?: string
  errorStatus?: number
  errorMessage?: string
}> {
  await ensureSupabaseSeeded()
  const profile = await findProfileByIdentifier(usernameOrEmail)
  if (!profile) return { found: false }

  const email = String(profile.email || '').trim()
  if (isSyntheticInternalEmail(email)) {
    return {
      found: true,
      errorStatus: 400,
      errorMessage:
        'This account uses a username-only login without an external email inbox. Please contact the Shop Owner to reset your password.',
    }
  }

  const appBaseUrl = getAppBaseUrl(req)
  const redirectTo = `${appBaseUrl}/auth/callback?next=/reset-password`

  const resendKey = (process.env.RESEND_API_KEY || '').trim()
  if (resendKey) {
    const sb = getSupabaseAdmin()
    const { data: linkData, error: linkErr } = await sb.auth.admin.generateLink({
      type: 'recovery',
      email,
      options: { redirectTo },
    })
    const actionLink = linkData?.properties?.action_link
    const otp = linkData?.properties?.email_otp
    if (linkErr || (!actionLink && !otp)) {
      logServerError('supabase.generateRecoveryLink', linkErr || new Error('Missing recovery link'))
      return {
        found: true,
        errorStatus: 502,
        errorMessage:
          'Unable to generate a verification code right now. Please try again later or contact the Shop Owner.',
      }
    }

    const fromEmail = (process.env.RESEND_FROM_EMAIL || 'CluckLedger <onboarding@resend.dev>').trim()
    const emailRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [email],
        subject: 'CluckLedger — Reset Your Password',
        text: [
          'Click the link below to reset your CluckLedger password:',
          actionLink || redirectTo,
          '',
          otp ? `Or enter this verification code: ${otp}` : '',
          'If you did not request this password reset, you can ignore this email.',
        ]
          .filter(Boolean)
          .join('\n'),
      }),
    })
    if (!emailRes.ok) {
      logServerError('resend.sendResetEmail', new Error(`HTTP ${emailRes.status}`))
      return {
        found: true,
        errorStatus: 502,
        errorMessage:
          'Unable to deliver the verification code email right now. Please try again later or contact the Shop Owner.',
      }
    }
  } else {
    const authClient = createEphemeralAuthClient()
    const { error } = await authClient.auth.resetPasswordForEmail(email, { redirectTo })
    if (error) {
      logServerError('supabase.resetPasswordForEmail', error, {
        code: (error as any).code,
        status: (error as any).status,
      })
      const status = Number((error as any).status || 0)
      const code = String((error as any).code || '')
      if (status === 429 || code === 'over_email_send_rate_limit') {
        return {
          found: true,
          errorStatus: 429,
          errorMessage:
            'Email sending limit reached. Please wait a few minutes and try again, or contact the Shop Owner to reset your password.',
        }
      }
      return {
        found: true,
        errorStatus: 502,
        errorMessage:
          'Unable to deliver the verification code email right now. Please try again later or contact the Shop Owner.',
      }
    }
  }

  const [local, domain] = email.split('@')
  const maskedEmail = `${local.slice(0, 2)}***@${domain || 'hotel.in'}`
  return { found: true, maskedEmail }
}

export async function supabaseCompletePasswordReset(
  usernameOrEmail: string,
  resetCode: string,
  newPassword: string,
  _req?: NextRequest
): Promise<{ success: boolean; error?: string }> {
  await ensureSupabaseSeeded()
  const sb = getSupabaseAdmin()
  const profile = await findProfileByIdentifier(usernameOrEmail)

  if (!profile || !profile.auth_user_id) {
    return { success: false, error: 'Invalid or expired verification code.' }
  }
  if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128) {
    return { success: false, error: 'New password must be between 8 and 128 characters.' }
  }

  const authClient = createEphemeralAuthClient()
  const { data, error } = await authClient.auth.verifyOtp({
    email: profile.email,
    token: resetCode.trim(),
    type: 'recovery',
  })
  if (error || !data.user) {
    return {
      success: false,
      error: 'Invalid or expired verification code. Please request a new code.',
    }
  }

  const { error: updErr } = await sb.auth.admin.updateUserById(profile.auth_user_id, {
    password: newPassword,
  })
  if (updErr) {
    return { success: false, error: updErr.message }
  }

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
  await ensureSupabaseSeeded()
  const sb = getSupabaseAdmin()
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
  const sb = getSupabaseAdmin()
  const nextName = settings.shopName.trim() || DEFAULT_SHOP_NAME
  const nextContact = settings.shopContact.trim() || DEFAULT_SHOP_CONTACT
  const nextAddress = settings.shopAddress.trim() || DEFAULT_SHOP_ADDRESS
  const now = new Date().toISOString()

  // Update unified shop branding across owner and all hotel portal accounts
  mustOk(
    await sb
      .from('users')
      .update({
        shop_name: nextName,
        shop_contact: nextContact,
        shop_address: nextAddress,
        updated_at: now,
      })
      .neq('id', ''),
    'updateShopSettings'
  )

  const updated = await supabaseGetUserById(userId)
  if (!updated) throw new Error('User not found')

  broadcastPaymentUpdate({
    type: 'shop_updated',
    hotelId: '*',
    updatedAt: now,
  })

  return updated
}

// ----------------------------------------------------------------------------
// Hotels & Portal Accounts
// ----------------------------------------------------------------------------
export async function supabaseListHotels(search?: string): Promise<Hotel[]> {
  await ensureSupabaseSeeded()
  const sb = getSupabaseAdmin()

  let q = sb.from('hotels').select('*').order('created_at', { ascending: false })
  if (search && search.trim()) {
    const s = `%${sanitizePostgrestPattern(search)}%`
    if (s !== '%%') {
      q = q.or(`name.ilike.${s},owner_name.ilike.${s},mobile.ilike.${s}`)
    }
  }

  const rows = mustData(await q, 'listHotels') || []
  const hotelIds = rows.map((r) => r.id)
  if (hotelIds.length === 0) return []

  const portalUsers =
    mustData(
      await sb.from('users').select('id, username, hotel_id').eq('role', 'hotel').in('hotel_id', hotelIds),
      'listHotels.users'
    ) || []
  const userMap = new Map<string, string>()
  portalUsers.forEach((u) => {
    if (u.hotel_id) userMap.set(u.hotel_id, u.username)
  })

  const bills =
    mustData(
      await sb.from('bills').select('hotel_id, final_payable_paise, total_discount_paise').in('hotel_id', hotelIds),
      'listHotels.bills'
    ) || []
  const billAggMap = new Map<string, { count: number; sales: number; discount: number }>()
  bills.forEach((b) => {
    const cur = billAggMap.get(b.hotel_id) || { count: 0, sales: 0, discount: 0 }
    cur.count += 1
    cur.sales += Number(b.final_payable_paise || 0)
    cur.discount += Number(b.total_discount_paise || 0)
    billAggMap.set(b.hotel_id, cur)
  })

  const payments =
    mustData(
      await sb
        .from('payments')
        .select('hotel_id, amount_paise, approval_status, submitted_by_role, bill_id, notes')
        .in('hotel_id', hotelIds),
      'listHotels.payments'
    ) || []

  const payAggMap = new Map<
    string,
    { confirmedPaid: number; advancePaid: number; pendingAmount: number; pendingCount: number }
  >()
  payments.forEach((p) => {
    const cur = payAggMap.get(p.hotel_id) || {
      confirmedPaid: 0,
      advancePaid: 0,
      pendingAmount: 0,
      pendingCount: 0,
    }
    const amt = Number(p.amount_paise || 0)
    if (p.approval_status === 'Approved') {
      cur.confirmedPaid += amt
      if (p.submitted_by_role === 'hotel' || !p.bill_id || (p.notes || '').toLowerCase().includes('advance')) {
        cur.advancePaid += amt
      }
    } else if (p.approval_status === 'Pending') {
      cur.pendingAmount += amt
      cur.pendingCount += 1
    }
    payAggMap.set(p.hotel_id, cur)
  })

  return rows.map((r) => {
    const bAgg = billAggMap.get(r.id) || { count: 0, sales: 0, discount: 0 }
    const pAgg = payAggMap.get(r.id) || {
      confirmedPaid: 0,
      advancePaid: 0,
      pendingAmount: 0,
      pendingCount: 0,
    }
    const openingBalancePaise = Math.max(0, Number(r.opening_balance_paise || 0))
    const totalSalesPaise = bAgg.sales
    const confirmedPaidPaise = pAgg.confirmedPaid
    const totalObligationPaise = openingBalancePaise + totalSalesPaise
    const outstandingPaise = Math.max(0, totalObligationPaise - confirmedPaidPaise)
    const advanceCreditPaise = Math.max(0, confirmedPaidPaise - totalObligationPaise)

    return {
      id: r.id,
      name: r.name,
      ownerName: r.owner_name,
      mobile: r.mobile,
      address: r.address,
      defaultDiscountPerKg: paiseToRupees(Number(r.default_discount_paise || 0)),
      openingBalance: paiseToRupees(openingBalancePaise),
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

async function upsertHotelPortalUser(
  hotelId: string,
  hotelName: string,
  portalUsername: string,
  portalPassword?: string
): Promise<void> {
  const sb = getSupabaseAdmin()
  const cleanUser = portalUsername.trim().toLowerCase()
  if (!cleanUser) return
  if (!/^[a-z0-9._@-]{3,40}$/.test(cleanUser)) {
    throw new Error('Hotel username must be 3-40 characters (letters, numbers, . _ @ - only).')
  }

  const email = cleanUser.includes('@') ? cleanUser : `${cleanUser}@hotel.chickenshop.in`
  const { data: existingHotelUser } = await sb
    .from('users')
    .select('id, username, email, auth_user_id')
    .eq('hotel_id', hotelId)
    .eq('role', 'hotel')
    .maybeSingle()

  const { data: clashUser } = await sb.from('users').select('id').ilike('username', cleanUser).maybeSingle()
  const { data: clashEmail } = await sb.from('users').select('id').ilike('email', email).maybeSingle()
  const clashId = clashUser?.id || clashEmail?.id
  if (clashId && (!existingHotelUser || clashId !== existingHotelUser.id)) {
    throw new Error(`Username "${cleanUser}" is already in use by another account.`)
  }

  const now = new Date().toISOString()

  if (existingHotelUser) {
    const nextPass = portalPassword?.trim()
    if (nextPass) {
      if (nextPass.length < 6) {
        throw new Error('Hotel login password must be at least 6 characters.')
      }
      const authUid = await provisionAuthUser({
        profileId: existingHotelUser.id,
        username: cleanUser,
        email,
        role: 'hotel',
        hotelId,
        passwordPlain: nextPass,
      })
      mustOk(
        await sb
          .from('users')
          .update({
            auth_user_id: authUid,
            username: cleanUser,
            email,
            full_name: hotelName,
            updated_at: now,
          })
          .eq('id', existingHotelUser.id),
        'updateHotelPortalUserWithPassword'
      )
    } else {
      if (existingHotelUser.auth_user_id) {
        await sb.auth.admin.updateUserById(existingHotelUser.auth_user_id, {
          email,
          email_confirm: true,
          user_metadata: {
            app_user_id: existingHotelUser.id,
            username: cleanUser,
            role: 'hotel',
            hotel_id: hotelId,
          },
        })
      }
      mustOk(
        await sb
          .from('users')
          .update({
            username: cleanUser,
            email,
            full_name: hotelName,
            updated_at: now,
          })
          .eq('id', existingHotelUser.id),
        'updateHotelPortalUser'
      )
    }
    return
  }

  const pass = portalPassword?.trim() || ''
  if (pass.length < 6) {
    throw new Error('Please enter a password (at least 6 characters) to activate hotel login.')
  }

  const shop = await supabaseGetShopProfile()
  const uid = `user_hotel_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`
  const authUid = await provisionAuthUser({
    profileId: uid,
    username: cleanUser,
    email,
    role: 'hotel',
    hotelId,
    passwordPlain: pass,
  })

  mustOk(
    await sb.from('users').insert({
      id: uid,
      auth_user_id: authUid,
      username: cleanUser,
      email,
      full_name: hotelName,
      role: 'hotel',
      hotel_id: hotelId,
      shop_name: shop.shopName,
      shop_contact: shop.shopContact,
      shop_address: shop.shopAddress,
      created_at: now,
      updated_at: now,
    }),
    'insertHotelPortalUser'
  )
}

export async function supabaseCreateHotel(input: {
  name: string
  ownerName?: string
  mobile: string
  address?: string
  defaultDiscountPerKg?: number
  openingBalance?: number
  notes?: string
  portalUsername?: string
  portalPassword?: string
  updatedById?: string
  updatedByName?: string
}): Promise<Hotel> {
  await ensureSupabaseSeeded()
  const sb = getSupabaseAdmin()
  const id = `hotel_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`
  const now = new Date().toISOString()
  const discPaise = Math.max(0, rupeesToPaise(Number(input.defaultDiscountPerKg) || 0))
  const openingPaise = Math.max(0, rupeesToPaise(Number(input.openingBalance) || 0))

  mustOk(
    await sb.from('hotels').insert({
      id,
      name: input.name.trim(),
      owner_name: (input.ownerName || '').trim(),
      mobile: input.mobile.trim(),
      address: (input.address || '').trim(),
      default_discount_paise: discPaise,
      opening_balance_paise: openingPaise,
      notes: input.notes?.trim() || null,
      created_at: now,
      updated_at: now,
    }),
    'createHotel'
  )

  if (openingPaise > 0) {
    const histId = `obh_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`
    mustOk(
      await sb.from('hotel_opening_balance_history').insert({
        id: histId,
        hotel_id: id,
        previous_balance_paise: 0,
        new_balance_paise: openingPaise,
        note: 'Initial opening balance on hotel registration',
        updated_by_id: input.updatedById || null,
        updated_by_name: input.updatedByName || 'Shop Owner',
        created_at: now,
      }),
      'createHotel.openingBalanceHistory'
    )
  }

  if (input.portalUsername?.trim()) {
    try {
      await upsertHotelPortalUser(id, input.name.trim(), input.portalUsername, input.portalPassword)
    } catch (err) {
      await sb.from('hotels').delete().eq('id', id)
      throw err
    }
  }

  const created = await supabaseGetHotelById(id)
  if (!created) throw new Error('Hotel retrieval failed after creation')
  return created
}

export async function supabaseUpdateHotel(
  id: string,
  updates: Partial<{
    name: string
    ownerName: string
    mobile: string
    address: string
    defaultDiscountPerKg: number
    openingBalance: number
    openingBalanceNote: string
    portalUsername: string
    portalPassword: string
    notes: string
    updatedById: string
    updatedByName: string
  }>
): Promise<Hotel | null> {
  const sb = getSupabaseAdmin()
  const { data: existing } = await sb.from('hotels').select('*').eq('id', id).maybeSingle()
  if (!existing) return null

  const now = new Date().toISOString()
  const nextName = updates.name !== undefined ? updates.name.trim() : existing.name
  const discPaise =
    updates.defaultDiscountPerKg !== undefined
      ? Math.max(0, rupeesToPaise(Number(updates.defaultDiscountPerKg) || 0))
      : Number(existing.default_discount_paise || 0)
  const existingOpeningPaise = Math.max(0, Number(existing.opening_balance_paise || 0))
  const nextOpeningPaise =
    updates.openingBalance !== undefined
      ? Math.max(0, rupeesToPaise(Number(updates.openingBalance) || 0))
      : existingOpeningPaise

  mustOk(
    await sb
      .from('hotels')
      .update({
        name: nextName,
        owner_name: updates.ownerName !== undefined ? updates.ownerName.trim() : existing.owner_name,
        mobile: updates.mobile !== undefined ? updates.mobile.trim() : existing.mobile,
        address: updates.address !== undefined ? updates.address.trim() : existing.address,
        default_discount_paise: discPaise,
        opening_balance_paise: nextOpeningPaise,
        notes: updates.notes !== undefined ? updates.notes.trim() || null : existing.notes,
        updated_at: now,
      })
      .eq('id', id),
    'updateHotel'
  )

  if (nextOpeningPaise !== existingOpeningPaise) {
    const histId = `obh_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`
    mustOk(
      await sb.from('hotel_opening_balance_history').insert({
        id: histId,
        hotel_id: id,
        previous_balance_paise: existingOpeningPaise,
        new_balance_paise: nextOpeningPaise,
        note: (updates.openingBalanceNote || 'Opening balance updated by Shop Owner').trim(),
        updated_by_id: updates.updatedById || null,
        updated_by_name: updates.updatedByName || 'Shop Owner',
        created_at: now,
      }),
      'updateHotel.openingBalanceHistory'
    )
  }

  if (updates.portalUsername !== undefined && updates.portalUsername.trim()) {
    await upsertHotelPortalUser(id, nextName, updates.portalUsername, updates.portalPassword)
  } else if (updates.portalPassword && updates.portalPassword.trim()) {
    const { data: hu } = await sb
      .from('users')
      .select('username')
      .eq('hotel_id', id)
      .eq('role', 'hotel')
      .maybeSingle()
    if (!hu) {
      throw new Error('Please set a Login Username first before setting a password.')
    }
    await upsertHotelPortalUser(id, nextName, hu.username, updates.portalPassword)
  }

  return supabaseGetHotelById(id)
}

export async function supabaseGetHotelOpeningBalanceHistory(
  hotelId: string
): Promise<OpeningBalanceHistoryItem[]> {
  const sb = getSupabaseAdmin()
  const rows =
    mustData(
      await sb
        .from('hotel_opening_balance_history')
        .select('*')
        .eq('hotel_id', hotelId)
        .order('created_at', { ascending: false })
        .limit(50),
      'getHotelOpeningBalanceHistory'
    ) || []

  return rows.map((r) => ({
    id: r.id,
    hotelId: r.hotel_id,
    previousBalance: paiseToRupees(Number(r.previous_balance_paise || 0)),
    newBalance: paiseToRupees(Number(r.new_balance_paise || 0)),
    note: r.note || '',
    updatedById: r.updated_by_id || null,
    updatedByName: r.updated_by_name || 'Shop Owner',
    createdAt: r.created_at,
  }))
}

export async function supabaseUpdateHotelOpeningBalance(
  hotelId: string,
  newOpeningBalance: number,
  note: string,
  updatedById?: string | null,
  updatedByName = 'Shop Owner'
): Promise<Hotel | null> {
  return supabaseUpdateHotel(hotelId, {
    openingBalance: newOpeningBalance,
    openingBalanceNote: note || 'Opening balance adjusted',
    updatedById: updatedById || undefined,
    updatedByName,
  })
}

export async function supabaseDeleteHotel(id: string): Promise<{ deleted: boolean; error?: string }> {
  const sb = getSupabaseAdmin()
  const { data: existing } = await sb.from('hotels').select('id').eq('id', id).maybeSingle()
  if (!existing) return { deleted: false, error: 'Hotel not found' }

  // Delete Supabase Auth users linked to this hotel
  const { data: portalUsers } = await sb.from('users').select('id, auth_user_id').eq('hotel_id', id)
  for (const pu of portalUsers || []) {
    if (pu.auth_user_id) {
      await sb.auth.admin.deleteUser(pu.auth_user_id).catch(() => {})
    }
  }
  await sb.from('users').delete().eq('hotel_id', id)

  // Note: Historical bills and payment records remain preserved for audit & Bill History
  mustOk(await sb.from('hotels').delete().eq('id', id), 'deleteHotel')
  return { deleted: true }
}

// ----------------------------------------------------------------------------
// Dynamic Daily Paper Rate (Shop Owner Editable -> Real-Time Hotel Sync)
// ----------------------------------------------------------------------------
export async function supabaseGetDailyRate(): Promise<DailyRateInfo> {
  await ensureSupabaseSeeded()
  const sb = getSupabaseAdmin()
  const { data: rate } = await sb.from('daily_rates').select('*').eq('id', 1).maybeSingle()

  if (!rate) {
    return {
      ratePerKg: 0,
      updatedAt: '',
      updatedByName: '',
    }
  }

  return {
    ratePerKg: paiseToRupees(Number(rate.rate_paise)),
    updatedAt: rate.updated_at,
    updatedByName: rate.updated_by_name || 'Shop Owner',
  }
}

export async function supabaseGetDailyRateHistory(limit = 20): Promise<DailyRateHistoryItem[]> {
  await ensureSupabaseSeeded()
  const sb = getSupabaseAdmin()
  const rows =
    mustData(
      await sb.from('daily_rate_history').select('*').order('updated_at', { ascending: false }).limit(limit),
      'getDailyRateHistory'
    ) || []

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

export async function supabaseUpdateDailyRate(ratePerKg: number, actor: User): Promise<DailyRateInfo> {
  if (!Number.isFinite(ratePerKg) || ratePerKg <= 0 || ratePerKg > 100000) {
    throw new Error('Chicken rate per KG must be a positive number up to ₹1,00,000.')
  }

  await ensureSupabaseSeeded()
  const sb = getSupabaseAdmin()
  const newRatePaise = rupeesToPaise(ratePerKg)
  const now = new Date().toISOString()

  const { data: current } = await sb.from('daily_rates').select('rate_paise').eq('id', 1).maybeSingle()
  const prevPaise = current ? Number(current.rate_paise) : null

  mustOk(
    await sb.from('daily_rates').upsert(
      {
        id: 1,
        rate_paise: newRatePaise,
        updated_by_id: actor.id,
        updated_by_name: actor.fullName || 'Shop Owner',
        updated_at: now,
      },
      { onConflict: 'id' }
    ),
    'updateDailyRate'
  )

  mustOk(
    await sb.from('daily_rate_history').insert({
      id: `rate_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      rate_paise: newRatePaise,
      previous_rate_paise: prevPaise,
      updated_by_id: actor.id,
      updated_by_name: actor.fullName || 'Shop Owner',
      updated_at: now,
    }),
    'insertDailyRateHistory'
  )

  const info: DailyRateInfo = {
    ratePerKg: paiseToRupees(newRatePaise),
    updatedAt: now,
    updatedByName: actor.fullName || 'Shop Owner',
  }
  broadcastDailyRate(info)
  return info
}

// ----------------------------------------------------------------------------
// Bills & Itemized Invoices
// ----------------------------------------------------------------------------
function mapPaymentRow(r: any): PaymentRecord {
  return {
    id: r.id,
    billId: r.bill_id || null,
    billNo: r.bill_no || null,
    hotelId: r.hotel_id,
    hotelName: r.hotel_name,
    amount: paiseToRupees(Number(r.amount_paise)),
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

export async function supabaseListBills(filters?: {
  hotelId?: string
  date?: string
  fromDate?: string
  toDate?: string
  paymentStatus?: string
  search?: string
}): Promise<Bill[]> {
  await ensureSupabaseSeeded()
  const sb = getSupabaseAdmin()

  let q = sb
    .from('bills')
    .select('*')
    .order('bill_date', { ascending: false })
    .order('created_at', { ascending: false })

  if (filters?.hotelId) q = q.eq('hotel_id', filters.hotelId)
  if (filters?.date) q = q.eq('bill_date', filters.date)
  if (filters?.fromDate) q = q.gte('bill_date', filters.fromDate)
  if (filters?.toDate) q = q.lte('bill_date', filters.toDate)
  if (filters?.paymentStatus && filters.paymentStatus !== 'All') {
    q = q.eq('payment_status', filters.paymentStatus)
  }
  if (filters?.search && filters.search.trim()) {
    const s = `%${sanitizePostgrestPattern(filters.search)}%`
    if (s !== '%%') {
      q = q.or(`bill_no.ilike.${s},hotel_name.ilike.${s},hotel_mobile.ilike.${s}`)
    }
  }

  const rows = mustData(await q, 'listBills') || []
  if (rows.length === 0) return []

  const billIds = rows.map((r) => r.id)
  const items =
    mustData(
      await sb.from('bill_items').select('*').in('bill_id', billIds).order('item_no', { ascending: true }),
      'listBills.items'
    ) || []

  const billPayments =
    mustData(
      await sb.from('payments').select('*').in('bill_id', billIds).order('created_at', { ascending: false }),
      'listBills.payments'
    ) || []

  const itemsByBill = new Map<string, BillItem[]>()
  items.forEach((it) => {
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

  const paymentsByBill = new Map<string, PaymentRecord[]>()
  billPayments.forEach((p) => {
    if (!p.bill_id) return
    const arr = paymentsByBill.get(p.bill_id) || []
    arr.push(mapPaymentRow(p))
    paymentsByBill.set(p.bill_id, arr)
  })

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
    billDiscountOverridePerKg:
      r.bill_discount_override_paise !== null && r.bill_discount_override_paise !== undefined
        ? paiseToRupees(Number(r.bill_discount_override_paise))
        : null,
    items: itemsByBill.get(r.id) || [],
    totalQuantityKg: gramsToKg(Number(r.total_quantity_grams)),
    totalOriginalAmount: paiseToRupees(Number(r.total_original_paise)),
    totalDiscountAmount: paiseToRupees(Number(r.total_discount_paise)),
    finalPayableAmount: paiseToRupees(Number(r.final_payable_paise)),
    amountPaid: paiseToRupees(Number(r.amount_paid_paise || 0)),
    remainingBalance: paiseToRupees(Number(r.remaining_balance_paise || 0)),
    previousOutstandingBalance:
      r.previous_outstanding_paise !== null && r.previous_outstanding_paise !== undefined
        ? paiseToRupees(Number(r.previous_outstanding_paise))
        : null,
    outstandingBalanceSnapshot:
      r.outstanding_balance_snapshot_paise !== null && r.outstanding_balance_snapshot_paise !== undefined
        ? paiseToRupees(Number(r.outstanding_balance_snapshot_paise))
        : null,
    paymentStatus: r.payment_status as PaymentStatus,
    paymentMode: r.payment_mode as PaymentMode,
    notes: r.notes || undefined,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    payments: paymentsByBill.get(r.id) || [],
  }))
}

export async function supabaseGetBillById(id: string): Promise<Bill | null> {
  const sb = getSupabaseAdmin()
  const { data: row } = await sb.from('bills').select('*').eq('id', id).maybeSingle()
  if (!row) return null
  const items =
    mustData(
      await sb.from('bill_items').select('*').eq('bill_id', id).order('item_no', { ascending: true }),
      'getBillById.items'
    ) || []
  const billPayments =
    mustData(
      await sb.from('payments').select('*').eq('bill_id', id).order('created_at', { ascending: false }),
      'getBillById.payments'
    ) || []

  return {
    id: row.id,
    billNo: row.bill_no,
    date: row.bill_date,
    hotelId: row.hotel_id,
    hotelName: row.hotel_name,
    hotelOwnerName: row.hotel_owner_name,
    hotelMobile: row.hotel_mobile,
    hotelAddress: row.hotel_address,
    hotelDefaultDiscountSnapshot: paiseToRupees(Number(row.hotel_default_discount_paise || 0)),
    billDiscountOverridePerKg:
      row.bill_discount_override_paise !== null && row.bill_discount_override_paise !== undefined
        ? paiseToRupees(Number(row.bill_discount_override_paise))
        : null,
    items: items.map((it) => ({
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
    })),
    totalQuantityKg: gramsToKg(Number(row.total_quantity_grams)),
    totalOriginalAmount: paiseToRupees(Number(row.total_original_paise)),
    totalDiscountAmount: paiseToRupees(Number(row.total_discount_paise)),
    finalPayableAmount: paiseToRupees(Number(row.final_payable_paise)),
    amountPaid: paiseToRupees(Number(row.amount_paid_paise || 0)),
    remainingBalance: paiseToRupees(Number(row.remaining_balance_paise || 0)),
    previousOutstandingBalance:
      row.previous_outstanding_paise !== null && row.previous_outstanding_paise !== undefined
        ? paiseToRupees(Number(row.previous_outstanding_paise))
        : null,
    outstandingBalanceSnapshot:
      row.outstanding_balance_snapshot_paise !== null && row.outstanding_balance_snapshot_paise !== undefined
        ? paiseToRupees(Number(row.outstanding_balance_snapshot_paise))
        : null,
    paymentStatus: row.payment_status as PaymentStatus,
    paymentMode: row.payment_mode as PaymentMode,
    notes: row.notes || undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    payments: billPayments.map(mapPaymentRow),
  }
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
  await ensureSupabaseSeeded()
  const sb = getSupabaseAdmin()
  const { data: hotel } = await sb.from('hotels').select('*').eq('id', input.hotelId).maybeSingle()
  if (!hotel) throw new Error('Selected hotel not found.')
  if (!input.items || input.items.length === 0) {
    throw new Error('At least one chicken item is required.')
  }
  if (input.items.length > 100) {
    throw new Error('A single bill cannot contain more than 100 items.')
  }

  const calcItems = input.items.map((it, idx) => {
    if (!it.itemName || !it.itemName.trim()) {
      throw new Error(`Item #${idx + 1} name cannot be empty.`)
    }
    if (!Number.isFinite(Number(it.quantityKg)) || Number(it.quantityKg) <= 0 || Number(it.quantityKg) > 10000) {
      throw new Error(`Item #${idx + 1} quantity must be between 0.001 and 10,000 KG.`)
    }
    if (!Number.isFinite(Number(it.originalRatePerKg)) || Number(it.originalRatePerKg) <= 0 || Number(it.originalRatePerKg) > 100000) {
      throw new Error(`Item #${idx + 1} original rate must be between ₹0.01 and ₹1,00,000.`)
    }
    if (Number(it.discountPerKg) < 0) {
      throw new Error(`Item #${idx + 1} discount cannot be negative.`)
    }
    if (Number(it.discountPerKg) > Number(it.originalRatePerKg)) {
      throw new Error(`Item #${idx + 1} discount cannot exceed original rate.`)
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

  // Capture permanent historical snapshot of the hotel's outstanding balance at invoice creation
  const [existingBillsRes, existingPaymentsRes] = await Promise.all([
    sb.from('bills').select('final_payable_paise').eq('hotel_id', hotel.id),
    sb
      .from('payments')
      .select('amount_paise')
      .eq('hotel_id', hotel.id)
      .eq('approval_status', 'Approved'),
  ])
  const existingBillsRows = mustData(existingBillsRes, 'createBill.prevBills') || []
  const existingPaymentsRows = mustData(existingPaymentsRes, 'createBill.prevPayments') || []

  const openingBalancePaise = Math.max(0, Number(hotel.opening_balance_paise || 0))
  const existingSalesPaise = existingBillsRows.reduce(
    (s, r) => s + Math.max(0, Number(r.final_payable_paise || 0)),
    0
  )
  const existingPaidPaise = existingPaymentsRows.reduce(
    (s, r) => s + Math.max(0, Number(r.amount_paise || 0)),
    0
  )
  const prevObligationPaise = openingBalancePaise + existingSalesPaise
  const previousOutstandingPaise = Math.max(0, prevObligationPaise - existingPaidPaise)
  const outstandingBalanceSnapshotPaise = Math.max(
    0,
    prevObligationPaise + finalPayablePaise - (existingPaidPaise + paidPaise)
  )

  // Atomic invoice sequence via PostgreSQL RPC
  const seqRes = await sb.rpc('next_bill_seq')
  let nextSeq: number
  if (seqRes.error || seqRes.data === null || seqRes.data === undefined) {
    const { data: seqRow } = await sb.from('bill_sequence').select('last_seq').eq('id', 1).maybeSingle()
    nextSeq = (seqRow?.last_seq ? Number(seqRow.last_seq) : 1000) + 1
    mustOk(await sb.from('bill_sequence').upsert({ id: 1, last_seq: nextSeq }), 'billSequence.fallback')
  } else {
    nextSeq = Number(seqRes.data)
  }

  const now = new Date().toISOString()
  const billDate = input.date || getISTDate(0)
  const year = billDate.slice(0, 4) || new Date().getFullYear()
  const billId = `bill_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`
  const billNo = `CS-${year}-${nextSeq}`

  mustOk(
    await sb.from('bills').insert({
      id: billId,
      bill_no: billNo,
      bill_date: billDate,
      hotel_id: hotel.id,
      hotel_name: hotel.name,
      hotel_owner_name: hotel.owner_name || '',
      hotel_mobile: hotel.mobile || '',
      hotel_address: hotel.address || '',
      hotel_default_discount_paise: Number(hotel.default_discount_paise || 0),
      bill_discount_override_paise:
        input.billDiscountOverridePerKg !== null &&
        input.billDiscountOverridePerKg !== undefined &&
        !isNaN(Number(input.billDiscountOverridePerKg))
          ? rupeesToPaise(Number(input.billDiscountOverridePerKg))
          : null,
      total_quantity_grams: totalGrams,
      total_original_paise: totalOrigPaise,
      total_discount_paise: totalDiscPaise,
      final_payable_paise: finalPayablePaise,
      amount_paid_paise: paidPaise,
      remaining_balance_paise: remPaise,
      previous_outstanding_paise: previousOutstandingPaise,
      outstanding_balance_snapshot_paise: outstandingBalanceSnapshotPaise,
      payment_status: status,
      payment_mode: input.paymentMode || 'Cash',
      notes: input.notes?.trim() || null,
      created_at: now,
      updated_at: now,
    }),
    'createBill.bill'
  )

  const itemInserts = calcItems.map((it, idx) => ({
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

  const itemRes = await sb.from('bill_items').insert(itemInserts)
  if (itemRes.error) {
    await sb.from('bills').delete().eq('id', billId)
    throw new Error(`[Supabase:createBill.items] ${itemRes.error.message}`)
  }

  if (paidPaise > 0) {
    mustOk(
      await sb.from('payments').insert({
        id: `pay_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
        bill_id: billId,
        bill_no: billNo,
        hotel_id: hotel.id,
        hotel_name: hotel.name,
        amount_paise: paidPaise,
        payment_date: billDate,
        payment_mode: input.paymentMode || 'Cash',
        transaction_ref: `ADV-${billNo}`,
        notes: `Advance payment received on bill ${billNo}`,
        approval_status: 'Approved',
        submitted_by_role: 'owner',
        submitted_by_name: 'Shop Owner',
        approved_at: now,
        approved_by_name: 'Shop Owner',
        created_at: now,
      }),
      'createBill.payment'
    )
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
  const sb = getSupabaseAdmin()
  const { data: bill } = await sb.from('bills').select('id, hotel_id').eq('id', id).maybeSingle()
  if (!bill) return false
  mustOk(await sb.from('bills').delete().eq('id', id), 'deleteBill')
  broadcastPaymentUpdate({
    type: 'payment_reviewed',
    hotelId: bill.hotel_id,
    updatedAt: new Date().toISOString(),
  })
  return true
}

export async function supabaseGetItemNameSuggestions(): Promise<string[]> {
  const sb = getSupabaseAdmin()
  const { data: items } = await sb.from('bill_items').select('item_name').order('item_name', { ascending: true }).limit(50)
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
  const set = new Set<string>([...(items || []).map((it) => it.item_name?.trim()).filter(Boolean), ...examples])
  return Array.from(set)
}

// ----------------------------------------------------------------------------
// Payments, Receipt Proofs & Two-Way Approvals
// ----------------------------------------------------------------------------
export async function supabaseListPayments(filters?: {
  hotelId?: string
  billId?: string
  approvalStatus?: PaymentApprovalStatus
}): Promise<PaymentRecord[]> {
  await ensureSupabaseSeeded()
  const sb = getSupabaseAdmin()

  const activeHotels = mustData(await sb.from('hotels').select('id'), 'listPayments.activeHotels') || []
  const activeIds = activeHotels.map((h) => h.id)
  if (activeIds.length === 0) return []

  let q = sb
    .from('payments')
    .select('*')
    .in('hotel_id', activeIds)
    .order('created_at', { ascending: false })
    .order('payment_date', { ascending: false })

  if (filters?.hotelId) q = q.eq('hotel_id', filters.hotelId)
  if (filters?.billId) q = q.eq('bill_id', filters.billId)
  if (filters?.approvalStatus) q = q.eq('approval_status', filters.approvalStatus)

  const rows = mustData(await q, 'listPayments') || []
  return rows.map(mapPaymentRow)
}

export async function supabaseGetPaymentById(id: string): Promise<PaymentRecord | null> {
  const sb = getSupabaseAdmin()
  const { data: row } = await sb.from('payments').select('*').eq('id', id).maybeSingle()
  return row ? mapPaymentRow(row) : null
}

export async function supabaseGetPaymentByReceiptUrl(receiptUrl: string): Promise<PaymentRecord | null> {
  const sb = getSupabaseAdmin()
  const { data: row } = await sb.from('payments').select('*').eq('receipt_url', receiptUrl).limit(1).maybeSingle()
  return row ? mapPaymentRow(row) : null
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
  actor: User
}): Promise<PaymentRecord> {
  const sb = getSupabaseAdmin()
  const { data: hotel } = await sb.from('hotels').select('*').eq('id', input.hotelId).maybeSingle()
  if (!hotel) throw new Error('Hotel account not found.')

  const allowedModes: PaymentMode[] = ['Cash', 'UPI', 'Bank Transfer']
  if (!allowedModes.includes(input.paymentMode)) {
    throw new Error('Payment method must be Cash, UPI, or Bank Transfer.')
  }

  const amountPaise = rupeesToPaise(Number(input.amount) || 0)
  if (amountPaise <= 0 || amountPaise > 10_000_000_000) {
    throw new Error('Payment amount must be a valid amount greater than zero.')
  }

  const id = `pay_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`
  const now = new Date().toISOString()
  const paymentDate = input.paymentDate || getISTDate(0)
  const cleanRef = input.transactionRef?.trim() || null

  // Duplicate payment prevention (same hotel + transaction ref OR rapid 30s double-submit)
  if (cleanRef) {
    const { data: dupRef } = await sb
      .from('payments')
      .select('id')
      .eq('hotel_id', hotel.id)
      .ilike('transaction_ref', cleanRef)
      .neq('approval_status', 'Rejected')
      .limit(1)
    if (dupRef && dupRef.length > 0) {
      throw new Error('A payment with this transaction reference has already been submitted.')
    }
  }
  const cutoffIso = new Date(Date.now() - 30_000).toISOString()
  const { data: dupRecent } = await sb
    .from('payments')
    .select('id')
    .eq('hotel_id', hotel.id)
    .eq('amount_paise', amountPaise)
    .eq('payment_date', paymentDate)
    .eq('payment_mode', input.paymentMode)
    .neq('approval_status', 'Rejected')
    .gte('created_at', cutoffIso)
    .limit(1)
  if (dupRecent && dupRecent.length > 0) {
    throw new Error('Duplicate payment detected. Please wait a moment before submitting again.')
  }

  mustOk(
    await sb.from('payments').insert({
      id,
      bill_id: null,
      bill_no: null,
      hotel_id: hotel.id,
      hotel_name: hotel.name,
      amount_paise: amountPaise,
      payment_date: paymentDate,
      payment_mode: input.paymentMode,
      transaction_ref: input.transactionRef?.trim() || null,
      notes: input.notes?.trim() || 'Hotel payment submission awaiting Shop Owner verification',
      approval_status: 'Pending',
      submitted_by_role: 'hotel',
      submitted_by_name: input.actor.fullName || hotel.name,
      receipt_url: input.receiptUrl || null,
      receipt_name: input.receiptName || null,
      approved_at: null,
      approved_by_name: null,
      rejection_reason: null,
      created_at: now,
    }),
    'submitHotelPayment'
  )

  const created = await supabaseGetPaymentById(id)
  if (!created) throw new Error('Failed to retrieve submitted payment')

  broadcastPaymentUpdate({
    type: 'payment_submitted',
    hotelId: hotel.id,
    payment: created,
    updatedAt: now,
  })
  return created
}

export async function supabaseReviewPayment(input: {
  paymentId: string
  decision: 'Approved' | 'Rejected'
  rejectionReason?: string
  actor: User
}): Promise<PaymentRecord> {
  if (input.actor.role !== 'owner') {
    throw new Error('Only the Shop Owner can approve or reject hotel payments.')
  }

  const sb = getSupabaseAdmin()
  const existing = await supabaseGetPaymentById(input.paymentId)
  if (!existing) throw new Error('Payment submission not found.')
  if (existing.approvalStatus !== 'Pending') {
    throw new Error(`This payment has already been ${existing.approvalStatus.toLowerCase()}.`)
  }

  const now = new Date().toISOString()
  const reason =
    input.decision === 'Rejected'
      ? input.rejectionReason?.trim() || 'Rejected by Shop Owner'
      : null

  const { data: updatedRows, error } = await sb
    .from('payments')
    .update({
      approval_status: input.decision,
      approved_at: now,
      approved_by_name: input.actor.fullName || 'Shop Owner',
      rejection_reason: reason,
    })
    .eq('id', input.paymentId)
    .eq('approval_status', 'Pending')
    .select('*')

  if (error) throw new Error(`[Supabase:reviewPayment] ${error.message}`)
  if (!updatedRows || updatedRows.length === 0) {
    throw new Error('This payment has already been reviewed.')
  }

  const mapped = mapPaymentRow(updatedRows[0])
  broadcastPaymentUpdate({
    type: 'payment_reviewed',
    hotelId: mapped.hotelId,
    payment: mapped,
    updatedAt: now,
  })
  return mapped
}

export async function supabaseRecordPayment(input: {
  hotelId: string
  billId?: string | null
  amount: number
  paymentDate?: string
  paymentMode: PaymentMode
  transactionRef?: string
  notes?: string
  actor?: User
}): Promise<PaymentRecord[]> {
  const sb = getSupabaseAdmin()
  const { data: hotel } = await sb.from('hotels').select('*').eq('id', input.hotelId).maybeSingle()
  if (!hotel) throw new Error('Hotel not found.')

  const totalPayPaise = rupeesToPaise(Number(input.amount) || 0)
  if (totalPayPaise <= 0) throw new Error('Payment amount must be greater than zero.')

  let billNoRef: string | null = null
  let billIdRef: string | null = null
  if (input.billId) {
    const { data: targetBill } = await sb
      .from('bills')
      .select('id, bill_no')
      .eq('id', input.billId)
      .eq('hotel_id', hotel.id)
      .maybeSingle()
    if (!targetBill) throw new Error('Target bill not found for this hotel.')
    billIdRef = targetBill.id
    billNoRef = targetBill.bill_no
  }

  const id = `pay_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`
  const now = new Date().toISOString()
  const paymentDate = input.paymentDate || getISTDate(0)
  const actorName = input.actor?.fullName || 'Shop Owner'

  mustOk(
    await sb.from('payments').insert({
      id,
      bill_id: billIdRef,
      bill_no: billNoRef,
      hotel_id: hotel.id,
      hotel_name: hotel.name,
      amount_paise: totalPayPaise,
      payment_date: paymentDate,
      payment_mode: input.paymentMode || 'Cash',
      transaction_ref: input.transactionRef?.trim() || null,
      notes:
        input.notes?.trim() ||
        (billNoRef ? `Payment received against ${billNoRef}` : 'Confirmed hotel payment received'),
      approval_status: 'Approved',
      submitted_by_role: 'owner',
      submitted_by_name: actorName,
      approved_at: now,
      approved_by_name: actorName,
      created_at: now,
    }),
    'recordPayment'
  )

  const created = await supabaseGetPaymentById(id)
  if (!created) throw new Error('Payment creation failed')

  broadcastPaymentUpdate({
    type: 'payment_recorded',
    hotelId: hotel.id,
    payment: created,
    updatedAt: now,
  })
  return [created]
}

// ----------------------------------------------------------------------------
// Dashboards & Reports
// ----------------------------------------------------------------------------
export async function supabaseGetDashboardSummary(): Promise<DashboardSummary> {
  const today = getISTDate(0)
  const [hotels, bills, payments, rateInfo] = await Promise.all([
    supabaseListHotels(),
    supabaseListBills(),
    supabaseListPayments(),
    supabaseGetDailyRate(),
  ])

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
      openingBalance: h.openingBalance,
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

  const [bills, payments, rateInfo] = await Promise.all([
    supabaseListBills({ hotelId }),
    supabaseListPayments({ hotelId }),
    supabaseGetDailyRate(),
  ])

  const totalOriginalAmount = paiseToRupees(bills.reduce((s, b) => s + rupeesToPaise(b.totalOriginalAmount), 0))
  const totalDiscountsSaved = paiseToRupees(bills.reduce((s, b) => s + rupeesToPaise(b.totalDiscountAmount), 0))
  const totalKgSupplied = gramsToKg(bills.reduce((s, b) => s + kgToGrams(b.totalQuantityKg), 0))

  return {
    hotel,
    dailyRate: rateInfo,
    totalBills: bills.length,
    openingBalance: hotel.openingBalance,
    totalOriginalAmount,
    totalDiscountsSaved,
    totalBilledAmount: hotel.totalSales,
    totalPaidAmount: hotel.totalPaid,
    advancePaymentTotal: hotel.advancePaymentTotal,
    totalPendingBalance: hotel.outstandingBalance,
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

  const [bills, hotels] = await Promise.all([
    supabaseListBills({ fromDate, toDate }),
    supabaseListHotels(),
  ])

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
      openingBalance: h.openingBalance,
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
        openingBalance: 0,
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
      openingBalance: h.openingBalance,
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
  const sb = getSupabaseAdmin()
  await sb.from('bill_items').delete().neq('id', '')
  await sb.from('payments').delete().neq('id', '')
  await sb.from('bills').delete().neq('id', '')
  const { data: hotelUsers } = await sb.from('users').select('id, auth_user_id').eq('role', 'hotel')
  for (const hu of hotelUsers || []) {
    if (hu.auth_user_id) {
      await sb.auth.admin.deleteUser(hu.auth_user_id).catch(() => {})
    }
  }
  await sb.from('users').delete().eq('role', 'hotel')
  await sb.from('hotels').delete().neq('id', '')
  await sb.from('bill_sequence').upsert({ id: 1, last_seq: 1000 })
}

export async function supabaseRecordAuditLog(input: {
  actor?: User | null
  actorRole?: string
  actorName?: string
  action: string
  resourceType: string
  resourceId?: string | null
  ipAddress?: string | null
  metadata?: Record<string, unknown> | null
}): Promise<void> {
  try {
    const sb = getSupabaseAdmin()
    const id = `aud_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`
    await sb.from('audit_logs').insert({
      id,
      actor_id: input.actor?.id || null,
      actor_role: input.actor?.role || input.actorRole || 'anonymous',
      actor_name: input.actor?.fullName || input.actorName || 'Anonymous',
      action: input.action.slice(0, 80),
      resource_type: input.resourceType.slice(0, 60),
      resource_id: input.resourceId ? String(input.resourceId).slice(0, 120) : null,
      ip_address: input.ipAddress ? String(input.ipAddress).slice(0, 64) : null,
      metadata_json: input.metadata ? (redactLogMeta(input.metadata) as Record<string, unknown>) : null,
      created_at: new Date().toISOString(),
    })
  } catch {
    // Do not interrupt business transactions if migration 005 has not yet been applied
  }
}

export async function supabaseListAuditLogs(limit = 50, offset = 0): Promise<AuditLogItem[]> {
  try {
    const sb = getSupabaseAdmin()
    const safeLimit = Math.min(Math.max(1, Math.floor(limit)), 100)
    const safeOffset = Math.max(0, Math.floor(offset))
    const { data, error } = await sb
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .range(safeOffset, safeOffset + safeLimit - 1)
    if (error || !data) return []
    return data.map((r) => ({
      id: r.id,
      actorId: r.actor_id || null,
      actorRole: r.actor_role || 'anonymous',
      actorName: r.actor_name || 'Anonymous',
      action: r.action,
      resourceType: r.resource_type,
      resourceId: r.resource_id || null,
      ipAddress: r.ip_address || null,
      metadata: (r.metadata_json as Record<string, unknown>) || null,
      createdAt: r.created_at,
    }))
  } catch {
    return []
  }
}

export async function supabaseGetHotelWhatsappSummary(
  hotelId: string,
  targetDate?: string
): Promise<HotelWhatsappSummary | null> {
  await ensureSupabaseSeeded()
  const sb = getSupabaseAdmin()

  const { data: hotel, error: hotelErr } = await sb
    .from('hotels')
    .select('id, name, opening_balance_paise')
    .eq('id', hotelId)
    .maybeSingle()
  if (hotelErr) throw new Error(`[Supabase:whatsappSummary.hotel] ${hotelErr.message}`)
  if (!hotel) return null

  const date = targetDate || getISTDate(0)

  const [billsRes, paymentsRes] = await Promise.all([
    sb
      .from('bills')
      .select('bill_date, final_payable_paise')
      .eq('hotel_id', hotelId),
    // Sum strictly from payments WHERE approval_status = 'Approved' (includes bill-time advances; zero double-counting)
    sb
      .from('payments')
      .select('amount_paise')
      .eq('hotel_id', hotelId)
      .eq('approval_status', 'Approved'),
  ])

  const bills = mustData(billsRes, 'whatsappSummary.bills') || []
  const payments = mustData(paymentsRes, 'whatsappSummary.payments') || []

  let todayBillCount = 0
  let todayPaise = 0
  let prevPaise = 0
  let totalBillsPaise = 0

  for (const b of bills) {
    const amt = Number(b.final_payable_paise || 0)
    totalBillsPaise += amt
    if (b.bill_date === date) {
      todayBillCount += 1
      todayPaise += amt
    } else if (b.bill_date < date) {
      prevPaise += amt
    }
  }

  let approvedPaidPaise = 0
  for (const p of payments) {
    approvedPaidPaise += Number(p.amount_paise || 0)
  }

  const openingPaise = Math.max(0, Number(hotel.opening_balance_paise || 0))
  const totalObligationPaise = openingPaise + totalBillsPaise
  const outstandingPaise = Math.max(0, totalObligationPaise - approvedPaidPaise)
  const advanceCreditPaise = Math.max(0, approvedPaidPaise - totalObligationPaise)

  return {
    hotelId: hotel.id,
    hotelName: hotel.name,
    date,
    todayBillCount,
    todayBillTotal: paiseToRupees(todayPaise),
    openingBalance: paiseToRupees(openingPaise),
    previousBillsTotal: paiseToRupees(prevPaise),
    totalBills: paiseToRupees(totalBillsPaise),
    approvedPaymentsTotal: paiseToRupees(approvedPaidPaise),
    outstandingBalance: paiseToRupees(outstandingPaise),
    advanceCredit: paiseToRupees(advanceCreditPaise),
  }
}

function mapSupabasePushRow(r: any): PushSubscriptionRecord {
  return {
    id: r.id,
    hotelId: r.hotel_id || null,
    userId: r.user_id || null,
    targetRole: r.target_role === 'owner' ? 'owner' : 'hotel',
    endpoint: r.endpoint,
    p256dh: r.p256dh,
    auth: r.auth,
    deviceLabel: r.device_label || 'Android / Web Browser',
    userAgent: r.user_agent || '',
    isActive: Boolean(r.is_active),
    lastNotifiedRateId: r.last_notified_rate_id || null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

export async function supabaseUpsertPushSubscription(input: {
  hotelId: string | null
  userId?: string | null
  targetRole?: UserRole
  endpoint: string
  p256dh: string
  auth: string
  deviceLabel?: string
  userAgent?: string
}): Promise<PushSubscriptionRecord> {
  const sb = getSupabaseAdmin()
  const now = new Date().toISOString()
  const role: UserRole = input.targetRole === 'owner' ? 'owner' : 'hotel'
  const { data: existing } = await sb
    .from('push_subscriptions')
    .select('id')
    .eq('endpoint', input.endpoint)
    .maybeSingle()

  if (existing) {
    const updated = mustData(
      await sb
        .from('push_subscriptions')
        .update({
          hotel_id: input.hotelId,
          user_id: input.userId || null,
          target_role: role,
          p256dh: input.p256dh,
          auth: input.auth,
          device_label: input.deviceLabel || 'Android / Web Browser',
          user_agent: input.userAgent || '',
          is_active: true,
          updated_at: now,
        })
        .eq('id', existing.id)
        .select('*')
        .single(),
      'push.upsert.update'
    )
    return mapSupabasePushRow(updated)
  }

  const id = `push_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`
  const inserted = mustData(
    await sb
      .from('push_subscriptions')
      .insert({
        id,
        hotel_id: input.hotelId,
        user_id: input.userId || null,
        target_role: role,
        endpoint: input.endpoint,
        p256dh: input.p256dh,
        auth: input.auth,
        device_label: input.deviceLabel || 'Android / Web Browser',
        user_agent: input.userAgent || '',
        is_active: true,
        created_at: now,
        updated_at: now,
      })
      .select('*')
      .single(),
    'push.upsert.insert'
  )
  return mapSupabasePushRow(inserted)
}

export async function supabaseRemovePushSubscription(
  actor: { role: UserRole; hotelId?: string | null; id: string },
  endpoint: string
): Promise<boolean> {
  const sb = getSupabaseAdmin()
  let q = sb.from('push_subscriptions').delete({ count: 'exact' }).eq('endpoint', endpoint)
  if (actor.role === 'owner') {
    q = q.eq('target_role', 'owner')
  } else {
    q = q.eq('target_role', 'hotel').eq('hotel_id', actor.hotelId || '')
  }
  const { error, count } = await q
  if (error) throw new Error(`[Supabase:push.remove] ${error.message}`)
  return Number(count || 0) > 0
}

export async function supabaseGetPushStatusForUser(
  actor: { role: UserRole; hotelId?: string | null; id: string },
  endpoint?: string
): Promise<{ subscribedThisDevice: boolean; activeDeviceCount: number }> {
  try {
    const sb = getSupabaseAdmin()
    let q = sb
      .from('push_subscriptions')
      .select('id, endpoint')
      .eq('is_active', true)
      .eq('target_role', actor.role === 'owner' ? 'owner' : 'hotel')
    if (actor.role !== 'owner') {
      q = q.eq('hotel_id', actor.hotelId || '')
    }
    const { data, error } = await q
    if (error || !data) {
      return { subscribedThisDevice: false, activeDeviceCount: 0 }
    }
    const subscribedThisDevice = endpoint
      ? data.some((r) => r.endpoint === endpoint)
      : false
    return {
      subscribedThisDevice,
      activeDeviceCount: data.length,
    }
  } catch {
    return { subscribedThisDevice: false, activeDeviceCount: 0 }
  }
}

export async function supabaseListActivePushSubscriptions(
  targetRole?: UserRole
): Promise<PushSubscriptionRecord[]> {
  try {
    const sb = getSupabaseAdmin()
    let q = sb
      .from('push_subscriptions')
      .select('*')
      .eq('is_active', true)
      .order('created_at', { ascending: true })
    if (targetRole) {
      q = q.eq('target_role', targetRole)
    }
    const { data, error } = await q
    if (error || !data) return []
    return data.map(mapSupabasePushRow)
  } catch {
    return []
  }
}

export async function supabaseMarkPushSubscriptionsNotified(
  subscriptionIds: string[],
  rateHistoryId: string
): Promise<void> {
  if (subscriptionIds.length === 0) return
  try {
    const sb = getSupabaseAdmin()
    await sb
      .from('push_subscriptions')
      .update({
        last_notified_rate_id: rateHistoryId,
        updated_at: new Date().toISOString(),
      })
      .in('id', subscriptionIds)
  } catch {
    // Best-effort tracking
  }
}

export async function supabaseDeactivatePushSubscription(endpoint: string): Promise<void> {
  try {
    const sb = getSupabaseAdmin()
    await sb.from('push_subscriptions').delete().eq('endpoint', endpoint)
  } catch {
    // Best-effort cleanup
  }
}

const ORDER_EDIT_WINDOW_MS = 30 * 60 * 1000

function mapSupabaseOrderRow(r: any, itemRows: any[]): OrderRequest {
  const items: OrderRequestItem[] = itemRows.map((it) => ({
    id: it.id,
    orderId: it.order_id,
    itemNo: Number(it.item_no),
    itemName: it.item_name,
    requestedQuantityKg: gramsToKg(Number(it.requested_quantity_grams)),
    finalQuantityKg: gramsToKg(Number(it.final_quantity_grams)),
  }))
  const deadlineMs = new Date(r.edit_deadline_at).getTime()
  const remainingMs = Math.max(0, deadlineMs - Date.now())
  const isLocked = r.status !== 'Submitted' || remainingMs <= 0

  return {
    id: r.id,
    orderNo: r.order_no,
    hotelId: r.hotel_id,
    hotelName: r.hotel_name,
    orderDate: r.order_date,
    status: r.status as OrderRequestStatus,
    notes: r.notes || undefined,
    submittedAt: r.submitted_at,
    editDeadlineAt: r.edit_deadline_at,
    lockedAt: r.locked_at || null,
    reviewedByName: r.reviewed_by_name || null,
    reviewedAt: r.reviewed_at || null,
    items,
    isLocked,
    remainingEditSeconds: isLocked ? 0 : Math.ceil(remainingMs / 1000),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

export async function supabaseListOrderRequests(hotelId?: string): Promise<OrderRequest[]> {
  try {
    const sb = getSupabaseAdmin()
    let q = sb
      .from('order_requests')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100)
    if (hotelId) q = q.eq('hotel_id', hotelId)
    const { data: rows, error } = await q
    if (error || !rows || rows.length === 0) return []

    const orderIds = rows.map((r) => r.id)
    const items =
      mustData(
        await sb
          .from('order_request_items')
          .select('*')
          .in('order_id', orderIds)
          .order('item_no', { ascending: true }),
        'listOrders.items'
      ) || []

    const byOrder = new Map<string, any[]>()
    for (const it of items) {
      const arr = byOrder.get(it.order_id) || []
      arr.push(it)
      byOrder.set(it.order_id, arr)
    }

    return rows.map((r) => mapSupabaseOrderRow(r, byOrder.get(r.id) || []))
  } catch {
    return []
  }
}

export async function supabaseGetOrderRequestById(id: string): Promise<OrderRequest | null> {
  const sb = getSupabaseAdmin()
  const { data: row } = await sb.from('order_requests').select('*').eq('id', id).maybeSingle()
  if (!row) return null
  const items =
    mustData(
      await sb
        .from('order_request_items')
        .select('*')
        .eq('order_id', id)
        .order('item_no', { ascending: true }),
      'getOrder.items'
    ) || []
  return mapSupabaseOrderRow(row, items)
}

export async function supabaseCreateOrderRequest(input: {
  hotelId: string
  orderDate?: string
  items: { itemName: string; requestedQuantityKg: number }[]
  notes?: string
}): Promise<OrderRequest> {
  const sb = getSupabaseAdmin()
  const { data: hotel } = await sb
    .from('hotels')
    .select('id, name')
    .eq('id', input.hotelId)
    .maybeSingle()
  if (!hotel) throw new Error('Hotel account not found.')
  if (!input.items || input.items.length === 0 || input.items.length > 50) {
    throw new Error('Order must contain between 1 and 50 items.')
  }

  const nowDate = new Date()
  const nowIso = nowDate.toISOString()
  const deadlineIso = new Date(nowDate.getTime() + ORDER_EDIT_WINDOW_MS).toISOString()
  const orderDate = input.orderDate || getISTDate(0)
  const id = `ord_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`
  const orderNo = `ORD-${orderDate.replace(/-/g, '').slice(2)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`

  const itemInserts = input.items.map((it, idx) => {
    const name = String(it.itemName || '').trim()
    const qtyKg = Number(it.requestedQuantityKg)
    if (!name) throw new Error(`Item #${idx + 1} name is required.`)
    if (!Number.isFinite(qtyKg) || qtyKg <= 0 || qtyKg > 10000) {
      throw new Error(`Item #${idx + 1} quantity must be between 0.001 and 10,000 KG.`)
    }
    const grams = kgToGrams(qtyKg)
    return {
      id: `${id}_it_${idx + 1}`,
      order_id: id,
      item_no: idx + 1,
      item_name: name,
      requested_quantity_grams: grams,
      final_quantity_grams: grams,
    }
  })

  mustOk(
    await sb.from('order_requests').insert({
      id,
      order_no: orderNo,
      hotel_id: hotel.id,
      hotel_name: hotel.name,
      order_date: orderDate,
      status: 'Submitted',
      notes: input.notes?.trim() || null,
      submitted_at: nowIso,
      edit_deadline_at: deadlineIso,
      created_at: nowIso,
      updated_at: nowIso,
    }),
    'createOrder.header'
  )

  const itemRes = await sb.from('order_request_items').insert(itemInserts)
  if (itemRes.error) {
    await sb.from('order_requests').delete().eq('id', id)
    throw new Error(`[Supabase:createOrder.items] ${itemRes.error.message}`)
  }

  const created = await supabaseGetOrderRequestById(id)
  if (!created) throw new Error('Order retrieval failed after creation')

  broadcastPaymentUpdate({
    type: 'order_submitted',
    hotelId: hotel.id,
    updatedAt: nowIso,
  })
  return created
}

export async function supabaseUpdateOrderRequestByHotel(input: {
  orderId: string
  hotelId: string
  items: { itemName: string; requestedQuantityKg: number }[]
  notes?: string
}): Promise<OrderRequest> {
  const sb = getSupabaseAdmin()
  const { data: existing } = await sb
    .from('order_requests')
    .select('*')
    .eq('id', input.orderId)
    .maybeSingle()
  if (!existing) throw new Error('Order request not found.')
  if (existing.hotel_id !== input.hotelId) {
    throw new Error('Forbidden: You can only edit your own order requests.')
  }
  if (existing.status !== 'Submitted' || Date.now() > new Date(existing.edit_deadline_at).getTime()) {
    throw new Error('Order request is locked and can no longer be edited.')
  }
  if (!input.items || input.items.length === 0 || input.items.length > 50) {
    throw new Error('Order must contain between 1 and 50 items.')
  }

  const itemInserts = input.items.map((it, idx) => {
    const name = String(it.itemName || '').trim()
    const qtyKg = Number(it.requestedQuantityKg)
    if (!name) throw new Error(`Item #${idx + 1} name is required.`)
    if (!Number.isFinite(qtyKg) || qtyKg <= 0 || qtyKg > 10000) {
      throw new Error(`Item #${idx + 1} quantity must be between 0.001 and 10,000 KG.`)
    }
    const grams = kgToGrams(qtyKg)
    return {
      id: `${existing.id}_it_${idx + 1}`,
      order_id: existing.id,
      item_no: idx + 1,
      item_name: name,
      requested_quantity_grams: grams,
      final_quantity_grams: grams,
    }
  })

  const nowIso = new Date().toISOString()
  mustOk(
    await sb
      .from('order_requests')
      .update({ notes: input.notes?.trim() || null, updated_at: nowIso })
      .eq('id', existing.id),
    'updateOrder.header'
  )
  await sb.from('order_request_items').delete().eq('order_id', existing.id)
  mustOk(await sb.from('order_request_items').insert(itemInserts), 'updateOrder.items')

  const updated = await supabaseGetOrderRequestById(existing.id)
  if (!updated) throw new Error('Order retrieval failed after update')

  broadcastPaymentUpdate({
    type: 'order_updated',
    hotelId: existing.hotel_id,
    updatedAt: nowIso,
  })
  return updated
}

export async function supabaseReviewOrderRequestByOwner(input: {
  orderId: string
  actor: User
  items: { id: string; finalQuantityKg: number }[]
  status?: OrderRequestStatus
  notes?: string
}): Promise<OrderRequest> {
  if (input.actor.role !== 'owner') {
    throw new Error('Only Shop Owner can adjust final order quantities.')
  }
  const sb = getSupabaseAdmin()
  const { data: existing } = await sb
    .from('order_requests')
    .select('*')
    .eq('id', input.orderId)
    .maybeSingle()
  if (!existing) throw new Error('Order request not found.')

  const nowIso = new Date().toISOString()
  const nextStatus: OrderRequestStatus =
    input.status === 'Completed' ? 'Completed' : 'Locked'

  for (const it of input.items) {
    const qtyKg = Number(it.finalQuantityKg)
    if (!Number.isFinite(qtyKg) || qtyKg <= 0 || qtyKg > 10000) {
      throw new Error('Final quantity must be between 0.001 and 10,000 KG.')
    }
    mustOk(
      await sb
        .from('order_request_items')
        .update({ final_quantity_grams: kgToGrams(qtyKg) })
        .eq('id', it.id)
        .eq('order_id', existing.id),
      'reviewOrder.item'
    )
  }

  mustOk(
    await sb
      .from('order_requests')
      .update({
        status: nextStatus,
        locked_at: existing.locked_at || nowIso,
        reviewed_by_name: input.actor.fullName || 'Shop Owner',
        reviewed_at: nowIso,
        notes: input.notes !== undefined ? input.notes.trim() || null : existing.notes,
        updated_at: nowIso,
      })
      .eq('id', existing.id),
    'reviewOrder.header'
  )

  const updated = await supabaseGetOrderRequestById(existing.id)
  if (!updated) throw new Error('Order retrieval failed after review')

  broadcastPaymentUpdate({
    type: 'order_updated',
    hotelId: existing.hotel_id,
    updatedAt: nowIso,
  })
  return updated
}

export async function supabaseCancelOrderRequestByHotel(input: {
  orderId: string
  hotelId: string
}): Promise<OrderRequest> {
  const sb = getSupabaseAdmin()
  const { data: existing } = await sb
    .from('order_requests')
    .select('*')
    .eq('id', input.orderId)
    .maybeSingle()
  if (!existing) throw new Error('Order request not found.')
  if (existing.hotel_id !== input.hotelId) {
    throw new Error('Forbidden: You can only cancel your own order requests.')
  }
  if (existing.status !== 'Submitted' || Date.now() > new Date(existing.edit_deadline_at).getTime()) {
    throw new Error('Editing deadline expired. Contact the Shop Owner for assistance.')
  }

  const nowIso = new Date().toISOString()
  mustOk(
    await sb
      .from('order_requests')
      .update({
        status: 'Cancelled',
        locked_at: nowIso,
        updated_at: nowIso,
      })
      .eq('id', existing.id)
      .eq('status', 'Submitted'),
    'cancelOrder'
  )

  const cancelled = await supabaseGetOrderRequestById(existing.id)
  if (!cancelled) throw new Error('Order retrieval failed after cancellation')

  broadcastPaymentUpdate({
    type: 'order_updated',
    hotelId: existing.hotel_id,
    updatedAt: nowIso,
  })
  return cancelled
}
