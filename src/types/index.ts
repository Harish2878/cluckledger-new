export type UserRole = 'owner' | 'hotel'
export type PaymentStatus = 'Fully Paid' | 'Partially Paid' | 'Pending'
export type PaymentMode = 'Cash' | 'UPI' | 'Bank Transfer' | 'Credit'
export type PaymentApprovalStatus = 'Pending' | 'Approved' | 'Rejected'

export interface User {
  id: string
  username: string
  email: string
  fullName: string
  role: UserRole
  hotelId?: string | null
  hotelName?: string | null
  shopName: string
  shopContact: string
  shopAddress: string
}

export interface Hotel {
  id: string
  name: string
  ownerName: string
  mobile: string
  address: string
  defaultDiscountPerKg: number
  openingBalance: number
  portalUsername?: string | null
  notes?: string
  createdAt: string
  updatedAt: string
  totalBills: number
  totalSales: number
  totalDiscountGiven: number
  totalPaid: number
  advancePaymentTotal: number
  outstandingBalance: number
  advanceCredit: number
  pendingApprovalAmount: number
  pendingApprovalCount: number
}

export interface BillItem {
  id: string
  billId?: string
  itemName: string
  quantityKg: number
  originalRatePerKg: number
  discountPerKg: number
  finalRatePerKg: number
  originalAmount: number
  totalDiscount: number
  finalAmount: number
}

export interface PaymentRecord {
  id: string
  billId?: string | null
  billNo?: string | null
  hotelId: string
  hotelName: string
  amount: number
  paymentDate: string
  paymentMode: PaymentMode
  transactionRef?: string
  notes?: string
  approvalStatus: PaymentApprovalStatus
  submittedByRole: UserRole
  submittedByName?: string
  receiptUrl?: string | null
  receiptName?: string | null
  approvedAt?: string | null
  approvedByName?: string | null
  rejectionReason?: string | null
  createdAt: string
}

export interface Bill {
  id: string
  billNo: string
  date: string
  hotelId: string
  hotelName: string
  hotelOwnerName: string
  hotelMobile: string
  hotelAddress: string
  hotelDefaultDiscountSnapshot: number
  billDiscountOverridePerKg?: number | null
  items: BillItem[]
  totalQuantityKg: number
  totalOriginalAmount: number
  totalDiscountAmount: number
  finalPayableAmount: number
  amountPaid: number
  remainingBalance: number
  previousOutstandingBalance?: number | null
  outstandingBalanceSnapshot?: number | null
  paymentStatus: PaymentStatus
  paymentMode: PaymentMode
  notes?: string
  createdAt: string
  updatedAt: string
  payments?: PaymentRecord[]
}

export interface HotelBalanceSummary {
  hotelId: string
  hotelName: string
  ownerName: string
  mobile: string
  defaultDiscountPerKg: number
  openingBalance: number
  totalBills: number
  totalSales: number
  totalPaid: number
  advancePaymentTotal: number
  outstandingBalance: number
  advanceCredit: number
  pendingApprovalAmount: number
  pendingApprovalCount: number
}

export interface DailyRateInfo {
  ratePerKg: number
  updatedAt: string
  updatedByName: string
}

export interface DailyRateHistoryItem {
  id: string
  ratePerKg: number
  previousRatePerKg: number | null
  updatedByName: string
  updatedAt: string
}

export interface OpeningBalanceHistoryItem {
  id: string
  hotelId: string
  previousBalance: number
  newBalance: number
  note: string
  updatedById?: string | null
  updatedByName: string
  createdAt: string
}

export interface DashboardSummary {
  todayDate: string
  todaySales: number
  todayOrders: number
  todayDiscountGiven: number
  todayReceived: number
  totalBills: number
  totalSales: number
  totalDiscountGiven: number
  totalAmountReceived: number
  totalPendingPayments: number
  totalAdvanceCredit: number
  pendingApprovalCount: number
  pendingApprovalAmount: number
  pendingPayments: PaymentRecord[]
  totalKgSold: number
  dailyRate: DailyRateInfo
  recentOrders: Bill[]
  hotelBalances: HotelBalanceSummary[]
}

export interface HotelPortalSummary {
  hotel: Hotel
  dailyRate: DailyRateInfo
  totalBills: number
  openingBalance: number
  totalOriginalAmount: number
  totalDiscountsSaved: number
  totalBilledAmount: number
  totalPaidAmount: number
  advancePaymentTotal: number
  totalPendingBalance: number
  availableAdvanceCredit: number
  pendingApprovalAmount: number
  pendingApprovalCount: number
  totalKgSupplied: number
  recentBills: Bill[]
  recentPayments: PaymentRecord[]
}

export interface HotelReportRow {
  hotelId: string
  hotelName: string
  mobile: string
  defaultDiscountPerKg: number
  openingBalance: number
  ordersCount: number
  totalKg: number
  originalAmount: number
  totalDiscounts: number
  finalSales: number
  amountReceived: number
  outstandingBalance: number
}

export interface ReportData {
  period: 'daily' | 'weekly' | 'monthly' | 'custom'
  fromDate: string
  toDate: string
  totalSales: number
  totalOriginalSales: number
  totalOrders: number
  totalQuantityKg: number
  totalDiscountsGiven: number
  totalAmountReceived: number
  totalPendingPayments: number
  hotelWiseSales: HotelReportRow[]
  hotelOutstandingBalances: HotelBalanceSummary[]
  bills: Bill[]
}

export interface AuditLogItem {
  id: string
  actorId?: string | null
  actorRole: string
  actorName: string
  action: string
  resourceType: string
  resourceId?: string | null
  ipAddress?: string | null
  metadata?: Record<string, unknown> | null
  createdAt: string
}

export interface HotelWhatsappSummary {
  hotelId: string
  hotelName: string
  date: string
  todayBillCount: number
  todayBillTotal: number
  openingBalance: number
  previousBillsTotal: number
  totalBills: number
  approvedPaymentsTotal: number
  outstandingBalance: number
  advanceCredit: number
}

export interface PushSubscriptionRecord {
  id: string
  hotelId: string | null
  userId?: string | null
  targetRole: UserRole
  endpoint: string
  p256dh: string
  auth: string
  deviceLabel: string
  userAgent: string
  isActive: boolean
  lastNotifiedRateId?: string | null
  createdAt: string
  updatedAt: string
}

export type OrderRequestStatus = 'Submitted' | 'Locked' | 'Completed' | 'Cancelled'

export interface OrderRequestItem {
  id: string
  orderId?: string
  itemNo: number
  itemName: string
  requestedQuantityKg: number
  finalQuantityKg: number
}

export interface OrderRequest {
  id: string
  orderNo: string
  hotelId: string
  hotelName: string
  orderDate: string
  status: OrderRequestStatus
  notes?: string
  submittedAt: string
  editDeadlineAt: string
  lockedAt?: string | null
  reviewedByName?: string | null
  reviewedAt?: string | null
  items: OrderRequestItem[]
  isLocked: boolean
  remainingEditSeconds: number
  createdAt: string
  updatedAt: string
}
