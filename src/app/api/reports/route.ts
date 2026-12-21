import { NextRequest, NextResponse } from 'next/server'
import ExcelJS from 'exceljs'
import { requireAuth, requireOwner } from '@/lib/route-guard'
import { getReportData } from '@/lib/db'
import { APP_NAME, DEFAULT_SHOP_ADDRESS, DEFAULT_SHOP_CONTACT, DEFAULT_SHOP_NAME } from '@/lib/branding'
import {
  isValidIsoDate,
  neutralizeSpreadsheetFormula,
  PRIVATE_NO_STORE_HEADERS,
  safeJsonError,
} from '@/lib/security'

const VALID_PERIODS = new Set(['daily', 'weekly', 'monthly', 'custom'])

export async function GET(req: NextRequest) {
  const user = await requireOwner(req)
  if (!user) {
    const auth = await requireAuth(req)
    return NextResponse.json(
      { error: auth ? 'Forbidden: Shop Owner access required' : 'Unauthorized' },
      { status: auth ? 403 : 401, headers: PRIVATE_NO_STORE_HEADERS }
    )
  }

  try {
    const sp = new URL(req.url).searchParams
    const rawPeriod = sp.get('period') || 'daily'
    if (!VALID_PERIODS.has(rawPeriod)) {
      return NextResponse.json(
        { error: 'Invalid report period.' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }
    const period = rawPeriod as 'daily' | 'weekly' | 'monthly' | 'custom'
    const from = sp.get('from') || undefined
    const to = sp.get('to') || undefined
    const exportType = sp.get('export')

    if (from && !isValidIsoDate(from)) {
      return NextResponse.json(
        { error: 'Invalid from date (expected YYYY-MM-DD).' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }
    if (to && !isValidIsoDate(to)) {
      return NextResponse.json(
        { error: 'Invalid to date (expected YYYY-MM-DD).' },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS }
      )
    }

    const report = await getReportData(period, from, to)

    if (exportType === 'excel') {
      const workbook = new ExcelJS.Workbook()
      workbook.creator = `${APP_NAME} - ${user.shopName || DEFAULT_SHOP_NAME}`
      workbook.created = new Date()

      // Sheet 1: Summary & Hotel-Wise Sales
      const summarySheet = workbook.addWorksheet('Summary & Hotel Sales')
      summarySheet.columns = [
        { header: 'Hotel Name', key: 'hotelName', width: 32 },
        { header: 'Mobile', key: 'mobile', width: 16 },
        { header: 'Default Disc/KG (₹)', key: 'defaultDiscountPerKg', width: 20 },
        { header: 'Orders', key: 'ordersCount', width: 10 },
        { header: 'Total KG', key: 'totalKg', width: 12 },
        { header: 'Original Amt (₹)', key: 'originalAmount', width: 18 },
        { header: 'Discounts (₹)', key: 'totalDiscounts', width: 16 },
        { header: 'Final Sales (₹)', key: 'finalSales', width: 18 },
        { header: 'Received (₹)', key: 'amountReceived', width: 16 },
        { header: 'Outstanding (₹)', key: 'outstandingBalance', width: 16 },
      ]

      summarySheet.insertRow(1, [
        neutralizeSpreadsheetFormula(
          `${APP_NAME} | ${user.shopName || DEFAULT_SHOP_NAME} - ${period.toUpperCase()} REPORT (${report.fromDate} to ${report.toDate})`
        ),
      ])
      summarySheet.getRow(1).font = { bold: true, size: 13 }
      summarySheet.insertRow(2, [
        neutralizeSpreadsheetFormula(`Address: ${user.shopAddress || DEFAULT_SHOP_ADDRESS}`),
        neutralizeSpreadsheetFormula(`Contact: ${user.shopContact || DEFAULT_SHOP_CONTACT}`),
        `Total Sales: ₹${report.totalSales.toFixed(2)}`,
        `Received: ₹${report.totalAmountReceived.toFixed(2)}`,
        `Outstanding: ₹${report.totalPendingPayments.toFixed(2)}`,
      ])
      summarySheet.insertRow(3, [])

      const headerRow = summarySheet.getRow(4)
      headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } }
      headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F2544' } }

      report.hotelWiseSales.forEach((h) => {
        summarySheet.addRow({
          hotelName: neutralizeSpreadsheetFormula(h.hotelName),
          mobile: neutralizeSpreadsheetFormula(h.mobile),
          defaultDiscountPerKg: h.defaultDiscountPerKg,
          ordersCount: h.ordersCount,
          totalKg: h.totalKg,
          originalAmount: h.originalAmount,
          totalDiscounts: h.totalDiscounts,
          finalSales: h.finalSales,
          amountReceived: h.amountReceived,
          outstandingBalance: h.outstandingBalance,
        })
      })

      // Sheet 2: Detailed Bills
      const billsSheet = workbook.addWorksheet('Detailed Bills')
      billsSheet.columns = [
        { header: 'Bill No', key: 'billNo', width: 18 },
        { header: 'Date', key: 'date', width: 14 },
        { header: 'Hotel Name', key: 'hotelName', width: 28 },
        { header: 'Items', key: 'itemsSummary', width: 38 },
        { header: 'Total KG', key: 'totalQuantityKg', width: 12 },
        { header: 'Original Amt (₹)', key: 'totalOriginalAmount', width: 18 },
        { header: 'Discount (₹)', key: 'totalDiscountAmount', width: 15 },
        { header: 'Final Payable (₹)', key: 'finalPayableAmount', width: 18 },
        { header: 'Adv Paid (₹)', key: 'amountPaid', width: 15 },
        { header: 'Balance (₹)', key: 'remainingBalance', width: 15 },
        { header: 'Mode', key: 'paymentMode', width: 14 },
      ]
      billsSheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }
      billsSheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F2544' } }

      report.bills.forEach((b) => {
        billsSheet.addRow({
          billNo: neutralizeSpreadsheetFormula(b.billNo),
          date: b.date,
          hotelName: neutralizeSpreadsheetFormula(b.hotelName),
          itemsSummary: neutralizeSpreadsheetFormula(
            b.items
              .map((it) => `${it.itemName} (${it.quantityKg}kg @ ₹${it.finalRatePerKg})`)
              .join('; ')
          ),
          totalQuantityKg: b.totalQuantityKg,
          totalOriginalAmount: b.totalOriginalAmount,
          totalDiscountAmount: b.totalDiscountAmount,
          finalPayableAmount: b.finalPayableAmount,
          amountPaid: b.amountPaid,
          remainingBalance: b.remainingBalance,
          paymentMode: b.paymentMode,
        })
      })

      const buffer = await workbook.xlsx.writeBuffer()
      return new NextResponse(Buffer.from(buffer), {
        status: 200,
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="CluckLedger_Report_${period}_${report.fromDate}.xlsx"`,
          ...PRIVATE_NO_STORE_HEADERS,
        },
      })
    }

    return NextResponse.json({ success: true, report }, { headers: PRIVATE_NO_STORE_HEADERS })
  } catch (err) {
    return safeJsonError(err, 'Failed to generate report', 500, 'reports.get')
  }
}
