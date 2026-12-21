import { NextRequest, NextResponse } from 'next/server'
import { isSupabaseConfigured } from './supabase'
import * as sqlite from './sqlite'
import * as supabaseDb from './supabase-db'
import {
  AuditLogItem,
  Bill,
  DailyRateHistoryItem,
  DailyRateInfo,
  DashboardSummary,
  Hotel,
  HotelPortalSummary,
  HotelWhatsappSummary,
  OpeningBalanceHistoryItem,
  PaymentApprovalStatus,
  PaymentMode,
  PaymentRecord,
  ReportData,
  User,
} from '@/types'

export function isUsingSupabase(): boolean {
  return isSupabaseConfigured()
}

export async function authenticateUser(
  usernameOrEmail: string,
  password: string,
  req?: NextRequest
): Promise<{ user: User | null; applyCookies?: <T extends NextResponse>(res: T) => T }> {
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseAuthenticateUser(usernameOrEmail, password, req)
  }
  return { user: sqlite.authenticateUser(usernameOrEmail, password) }
}

export async function getUserById(userId: string): Promise<User | null> {
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseGetUserById(userId)
  }
  return sqlite.getUserById(userId)
}

export async function getUserByAuthUid(authUid: string, email?: string | null): Promise<User | null> {
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseGetUserByAuthUid(authUid, email)
  }
  return null
}

export async function initiatePasswordReset(usernameOrEmail: string, req?: NextRequest) {
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseInitiatePasswordReset(usernameOrEmail, req)
  }
  return sqlite.initiatePasswordReset(usernameOrEmail)
}

export async function completePasswordReset(
  usernameOrEmail: string,
  resetCode: string,
  newPassword: string,
  req?: NextRequest
) {
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseCompletePasswordReset(usernameOrEmail, resetCode, newPassword, req)
  }
  return sqlite.completePasswordReset(usernameOrEmail, resetCode, newPassword)
}

export async function getShopProfile() {
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseGetShopProfile()
  }
  return sqlite.getShopProfile()
}

export async function updateShopSettings(
  userId: string,
  settings: { shopName: string; shopContact: string; shopAddress: string }
) {
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseUpdateShopSettings(userId, settings)
  }
  return sqlite.updateShopSettings(userId, settings)
}

export async function listHotels(search?: string): Promise<Hotel[]> {
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseListHotels(search)
  }
  return sqlite.listHotels(search)
}

export async function getHotelById(id: string): Promise<Hotel | null> {
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseGetHotelById(id)
  }
  return sqlite.getHotelById(id)
}

export async function createHotel(input: {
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
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseCreateHotel(input)
  }
  return sqlite.createHotel({
    name: input.name,
    ownerName: input.ownerName || '',
    mobile: input.mobile,
    address: input.address || '',
    defaultDiscountPerKg: input.defaultDiscountPerKg ?? 0,
    openingBalance: input.openingBalance ?? 0,
    portalUsername: input.portalUsername,
    portalPassword: input.portalPassword,
    notes: input.notes,
    updatedById: input.updatedById,
    updatedByName: input.updatedByName,
  })
}

export async function updateHotel(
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
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseUpdateHotel(id, updates)
  }
  return sqlite.updateHotel(id, updates)
}

export async function getHotelOpeningBalanceHistory(
  hotelId: string
): Promise<OpeningBalanceHistoryItem[]> {
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseGetHotelOpeningBalanceHistory(hotelId)
  }
  return sqlite.getHotelOpeningBalanceHistory(hotelId)
}

export async function updateHotelOpeningBalance(
  hotelId: string,
  newOpeningBalance: number,
  note: string,
  updatedById?: string | null,
  updatedByName?: string
): Promise<Hotel | null> {
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseUpdateHotelOpeningBalance(
      hotelId,
      newOpeningBalance,
      note,
      updatedById,
      updatedByName
    )
  }
  return sqlite.updateHotelOpeningBalance(
    hotelId,
    newOpeningBalance,
    note,
    updatedById,
    updatedByName
  )
}

export async function deleteHotel(id: string): Promise<{ deleted: boolean; error?: string }> {
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseDeleteHotel(id)
  }
  return sqlite.deleteHotel(id)
}

export async function listBills(filters?: {
  hotelId?: string
  date?: string
  fromDate?: string
  toDate?: string
  paymentStatus?: string
  search?: string
}): Promise<Bill[]> {
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseListBills(filters)
  }
  return sqlite.listBills(filters)
}

export async function getBillById(id: string): Promise<Bill | null> {
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseGetBillById(id)
  }
  return sqlite.getBillById(id)
}

export async function createBill(input: {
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
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseCreateBill(input)
  }
  return sqlite.createBill(input)
}

export async function deleteBill(id: string): Promise<boolean> {
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseDeleteBill(id)
  }
  return sqlite.deleteBill(id)
}

export async function getItemNameSuggestions(): Promise<string[]> {
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseGetItemNameSuggestions()
  }
  return sqlite.getItemNameSuggestions()
}

export async function listPayments(filters?: {
  hotelId?: string
  billId?: string
  approvalStatus?: PaymentApprovalStatus
}): Promise<PaymentRecord[]> {
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseListPayments(filters)
  }
  return sqlite.listPayments(filters)
}

export async function getPaymentById(id: string): Promise<PaymentRecord | null> {
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseGetPaymentById(id)
  }
  return sqlite.getPaymentById(id)
}

export async function getPaymentByReceiptUrl(receiptUrl: string): Promise<PaymentRecord | null> {
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseGetPaymentByReceiptUrl(receiptUrl)
  }
  return sqlite.getPaymentByReceiptUrl(receiptUrl)
}

export async function submitHotelPayment(input: {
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
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseSubmitHotelPayment(input)
  }
  return sqlite.submitHotelPayment({
    ...input,
    paymentDate: input.paymentDate || new Date().toISOString().slice(0, 10),
  })
}

export async function reviewPayment(input: {
  paymentId: string
  decision: 'Approved' | 'Rejected'
  rejectionReason?: string
  actor: User
}): Promise<PaymentRecord> {
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseReviewPayment(input)
  }
  return sqlite.reviewPayment(input)
}

export async function recordPayment(input: {
  hotelId: string
  billId?: string | null
  amount: number
  paymentDate?: string
  paymentMode: PaymentMode
  transactionRef?: string
  notes?: string
  actor?: User
}): Promise<PaymentRecord[]> {
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseRecordPayment(input)
  }
  return sqlite.recordPayment({
    ...input,
    paymentDate: input.paymentDate || new Date().toISOString().slice(0, 10),
  })
}

export async function getDashboardSummary(): Promise<DashboardSummary> {
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseGetDashboardSummary()
  }
  return sqlite.getDashboardSummary()
}

export async function getHotelPortalSummary(hotelId: string): Promise<HotelPortalSummary | null> {
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseGetHotelPortalSummary(hotelId)
  }
  return sqlite.getHotelPortalSummary(hotelId)
}

export async function getReportData(
  period: 'daily' | 'weekly' | 'monthly' | 'custom',
  fromDateParam?: string,
  toDateParam?: string
): Promise<ReportData> {
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseGetReportData(period, fromDateParam, toDateParam)
  }
  return sqlite.getReportData(period, fromDateParam, toDateParam)
}

export async function getDailyRate(): Promise<DailyRateInfo> {
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseGetDailyRate()
  }
  return sqlite.getDailyRate()
}

export async function getDailyRateHistory(limit = 20): Promise<DailyRateHistoryItem[]> {
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseGetDailyRateHistory(limit)
  }
  return sqlite.getDailyRateHistory(limit)
}

export async function updateDailyRate(ratePerKg: number, actor: User): Promise<DailyRateInfo> {
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseUpdateDailyRate(ratePerKg, actor)
  }
  return sqlite.updateDailyRate(ratePerKg, actor)
}

export async function clearAllData(): Promise<void> {
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseClearAllData()
  }
  return sqlite.clearAllData()
}

export async function recordAuditLog(input: {
  actor?: User | null
  actorRole?: string
  actorName?: string
  action: string
  resourceType: string
  resourceId?: string | null
  ipAddress?: string | null
  metadata?: Record<string, unknown> | null
}): Promise<void> {
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseRecordAuditLog(input)
  }
  return sqlite.recordAuditLog(input)
}

export async function listAuditLogs(limit = 50, offset = 0): Promise<AuditLogItem[]> {
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseListAuditLogs(limit, offset)
  }
  return sqlite.listAuditLogs(limit, offset)
}

export async function getHotelWhatsappSummary(
  hotelId: string,
  targetDate?: string
): Promise<HotelWhatsappSummary | null> {
  if (isSupabaseConfigured()) {
    return supabaseDb.supabaseGetHotelWhatsappSummary(hotelId, targetDate)
  }
  return sqlite.getHotelWhatsappSummary(hotelId, targetDate)
}
