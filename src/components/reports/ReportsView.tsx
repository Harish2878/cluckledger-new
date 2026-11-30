'use client'

import React, { useState, useEffect } from 'react'
import {
  BarChart3,
  FileSpreadsheet,
  FileDown,
  TrendingUp,
  ShoppingBag,
  Tag,
  CheckCircle2,
  Clock,
} from 'lucide-react'
import { ReportData, User } from '@/types'
import { formatDateIN, formatINR, getISTDate } from '@/lib/calculations'
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { getBrandLogoPngDataUrl } from '@/lib/logo-pdf'
import {
  APP_NAME,
  APP_TAGLINE,
  DEFAULT_SHOP_ADDRESS,
  DEFAULT_SHOP_CONTACT,
  DEFAULT_SHOP_NAME,
} from '@/lib/branding'

interface ReportsViewProps {
  user: User
}

export default function ReportsView({ user }: ReportsViewProps) {
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly' | 'custom'>('daily')
  const [fromDate, setFromDate] = useState(() => getISTDate(0))
  const [toDate, setToDate] = useState(() => getISTDate(0))
  const [report, setReport] = useState<ReportData | null>(null)
  const [loading, setLoading] = useState(true)

  const loadReport = async (p: 'daily' | 'weekly' | 'monthly' | 'custom', f?: string, t?: string) => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ period: p })
      if (p === 'custom' && f && t) {
        params.set('from', f)
        params.set('to', t)
      }
      const res = await fetch(`/api/reports?${params.toString()}`)
      const data = await res.json()
      if (data.success && data.report) {
        setReport(data.report)
      }
    } catch (err) {
      console.error('Report load error:', err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadReport(period, fromDate, toDate)
  }, [period])

  const handleExportExcel = () => {
    const params = new URLSearchParams({ period, export: 'excel' })
    if (period === 'custom') {
      params.set('from', fromDate)
      params.set('to', toDate)
    }
    window.location.href = `/api/reports?${params.toString()}`
  }

  const handleExportPdf = async () => {
    if (!report) return
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
    const logoPng = await getBrandLogoPngDataUrl(180)
    const bizName = user.shopName || DEFAULT_SHOP_NAME
    const bizContact = user.shopContact || DEFAULT_SHOP_CONTACT
    const bizAddress = user.shopAddress || DEFAULT_SHOP_ADDRESS

    doc.setFillColor(11, 25, 44)
    doc.rect(0, 0, 297, 30, 'F')
    if (logoPng) {
      doc.addImage(logoPng, 'PNG', 12, 5, 20, 20)
    }
    const tx = logoPng ? 36 : 14
    doc.setTextColor(255, 255, 255)
    doc.setFontSize(14)
    doc.setFont('helvetica', 'bold')
    doc.text(`${APP_NAME} — ${bizName} (${report.period.toUpperCase()} REPORT)`, tx, 12)
    doc.setFontSize(8.5)
    doc.setFont('helvetica', 'normal')
    doc.text(`${APP_TAGLINE} | Contact: ${bizContact}`, tx, 18)
    doc.text(`Address: ${bizAddress} | Period: ${formatDateIN(report.fromDate)} to ${formatDateIN(report.toDate)}`, tx, 24)

    // Summary row
    doc.setTextColor(15, 23, 42)
    doc.setFontSize(10)
    doc.setFont('helvetica', 'bold')
    doc.text(
      `Total Sales: Rs.${report.totalSales.toFixed(2)}   |   Orders: ${report.totalOrders} (${report.totalQuantityKg.toFixed(2)} KG)   |   Discounts Given: Rs.${report.totalDiscountsGiven.toFixed(2)}   |   Received: Rs.${report.totalAmountReceived.toFixed(2)}   |   Balance: Rs.${report.totalPendingPayments.toFixed(2)}`,
      14,
      38
    )

    autoTable(doc, {
      startY: 44,
      head: [
        [
          'Hotel Name',
          'Mobile',
          'Default Disc/KG',
          'Orders',
          'Total KG',
          'Original Amt',
          'Discounts Given',
          'Final Sales',
          'Received',
          'Period Balance',
        ],
      ],
      body: report.hotelWiseSales.map((h) => [
        h.hotelName,
        h.mobile,
        `Rs.${h.defaultDiscountPerKg}`,
        h.ordersCount,
        `${h.totalKg.toFixed(2)} KG`,
        `Rs.${h.originalAmount.toFixed(2)}`,
        `Rs.${h.totalDiscounts.toFixed(2)}`,
        `Rs.${h.finalSales.toFixed(2)}`,
        `Rs.${h.amountReceived.toFixed(2)}`,
        `Rs.${h.outstandingBalance.toFixed(2)}`,
      ]),
      headStyles: { fillColor: [11, 25, 44], textColor: 255, fontSize: 8.5, fontStyle: 'bold' },
      styles: { fontSize: 8.5, cellPadding: 2.5 },
    })

    doc.save(`CluckLedger_Report_${report.period}_${report.fromDate}.pdf`)
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header & Exports */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-black text-[#0b192c] tracking-tight flex items-center gap-2">
            <BarChart3 className="w-6 h-6 text-red-600" />
            Business Reports &amp; Analytics
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Daily, weekly &amp; monthly sales summaries, hotel discounts given, and exportable Excel / PDF statements
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportExcel}
            className="px-4 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl font-bold text-xs shadow-sm flex items-center gap-1.5 transition"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Export Excel (.xlsx)</span>
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={!report}
            className="px-4 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl font-bold text-xs shadow-sm flex items-center gap-1.5 transition disabled:opacity-50"
          >
            <FileDown className="w-4 h-4" />
            <span>Export PDF</span>
          </button>
        </div>
      </div>

      {/* Period Switcher Bar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
          {(['daily', 'weekly', 'monthly', 'custom'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              className={`px-3 sm:px-4 py-2.5 sm:py-2 rounded-xl text-xs font-bold capitalize transition ${
                period === p
                  ? 'bg-[#0b192c] text-white shadow-sm'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {p === 'daily' ? 'Daily (Today)' : p === 'weekly' ? 'Weekly (7 Days)' : p === 'monthly' ? 'Monthly' : 'Custom Range'}
            </button>
          ))}
        </div>

        {period === 'custom' && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 font-bold text-[#0b192c]"
            />
            <span className="text-slate-400 font-bold">to</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 font-bold text-[#0b192c]"
            />
            <button
              type="button"
              onClick={() => loadReport('custom', fromDate, toDate)}
              className="px-3.5 py-1.5 rounded-xl bg-red-600 text-white font-bold"
            >
              Apply
            </button>
          </div>
        )}

        {report && (
          <div className="text-xs font-semibold text-slate-500">
            Range: <strong className="text-[#0b192c]">{formatDateIN(report.fromDate)}</strong> –{' '}
            <strong className="text-[#0b192c]">{formatDateIN(report.toDate)}</strong>
          </div>
        )}
      </div>

      {loading || !report ? (
        <div className="p-12 text-center text-slate-400 text-sm">Loading report data...</div>
      ) : (
        <>
          {/* 5 Report Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-1">
              <div className="flex items-center justify-between text-[11px] font-bold uppercase text-slate-400">
                <span>Total Sales</span>
                <TrendingUp className="w-4 h-4 text-[#0b192c]" />
              </div>
              <div className="text-xl font-black text-[#0b192c]">{formatINR(report.totalSales)}</div>
              <div className="text-[11px] text-slate-500">Orig: {formatINR(report.totalOriginalSales)}</div>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-1">
              <div className="flex items-center justify-between text-[11px] font-bold uppercase text-slate-400">
                <span>Total Orders</span>
                <ShoppingBag className="w-4 h-4 text-blue-700" />
              </div>
              <div className="text-xl font-black text-[#0b192c]">{report.totalOrders}</div>
              <div className="text-[11px] text-slate-500">{report.totalQuantityKg.toFixed(2)} KG supplied</div>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-1">
              <div className="flex items-center justify-between text-[11px] font-bold uppercase text-slate-400">
                <span>Discounts Given</span>
                <Tag className="w-4 h-4 text-red-600" />
              </div>
              <div className="text-xl font-black text-red-600">{formatINR(report.totalDiscountsGiven)}</div>
              <div className="text-[11px] text-slate-500">Hotel-wise custom discounts</div>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-1">
              <div className="flex items-center justify-between text-[11px] font-bold uppercase text-slate-400">
                <span>Amount Received</span>
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="text-xl font-black text-emerald-700">{formatINR(report.totalAmountReceived)}</div>
              <div className="text-[11px] text-slate-500">Collected during period</div>
            </div>

            <div className="col-span-2 lg:col-span-1 bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-1">
              <div className="flex items-center justify-between text-[11px] font-bold uppercase text-slate-400">
                <span>Outstanding Balance</span>
                <Clock className="w-4 h-4 text-amber-600" />
              </div>
              <div className="text-xl font-black text-amber-600">{formatINR(report.totalPendingPayments)}</div>
              <div className="text-[11px] text-slate-500">Period remaining balance</div>
            </div>
          </div>

          {/* Hotel-Wise Sales Breakdown */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4">
            <h3 className="font-bold text-[#0b192c] text-base">Hotel-Wise Sales &amp; Discount Breakdown ({period.toUpperCase()})</h3>

            {/* Mobile Breakdown Cards */}
            <div className="md:hidden space-y-2.5">
              {report.hotelWiseSales.map((row) => (
                <div key={`mob-rep-${row.hotelId}`} className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-[#0b192c] truncate">{row.hotelName}</div>
                      <div className="text-[11px] text-slate-500">
                        {row.ordersCount} orders • {row.totalKg.toFixed(2)} KG • Disc: ₹{row.defaultDiscountPerKg}/KG
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-black text-[#0b192c]">{formatINR(row.finalSales)}</div>
                      <div className="text-[11px] font-bold text-red-600">Due: {formatINR(row.outstandingBalance)}</div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-1.5 border-t border-slate-200/70 text-[11px]">
                    <span className="text-slate-500">Orig: {formatINR(row.originalAmount)}</span>
                    <span className="text-emerald-700 font-bold">Disc: -{formatINR(row.totalDiscounts)}</span>
                    <span className="text-emerald-700 font-bold">Paid: {formatINR(row.amountReceived)}</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-[#0b192c] text-white font-bold uppercase">
                    <th className="py-3 px-3 rounded-l-xl">Hotel Name</th>
                    <th className="py-3 px-3 text-right">Default Disc/KG</th>
                    <th className="py-3 px-3 text-center">Orders</th>
                    <th className="py-3 px-3 text-right">Total KG</th>
                    <th className="py-3 px-3 text-right">Original Amt</th>
                    <th className="py-3 px-3 text-right">Discounts Given</th>
                    <th className="py-3 px-3 text-right">Final Sales</th>
                    <th className="py-3 px-3 text-right">Received</th>
                    <th className="py-3 px-3 text-right rounded-r-xl">Period Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.hotelWiseSales.map((row) => (
                    <tr key={row.hotelId} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-bold text-[#0b192c]">
                        {row.hotelName}
                        <span className="block text-[10px] font-normal text-slate-400 font-mono">{row.mobile}</span>
                      </td>
                      <td className="py-2.5 px-3 text-right text-red-600 font-bold">₹{row.defaultDiscountPerKg}/KG</td>
                      <td className="py-2.5 px-3 text-center font-bold">{row.ordersCount}</td>
                      <td className="py-2.5 px-3 text-right font-semibold">{row.totalKg.toFixed(2)} KG</td>
                      <td className="py-2.5 px-3 text-right text-slate-600">{formatINR(row.originalAmount)}</td>
                      <td className="py-2.5 px-3 text-right text-emerald-700 font-bold">-{formatINR(row.totalDiscounts)}</td>
                      <td className="py-2.5 px-3 text-right font-black text-[#0b192c]">{formatINR(row.finalSales)}</td>
                      <td className="py-2.5 px-3 text-right text-emerald-700 font-semibold">{formatINR(row.amountReceived)}</td>
                      <td className="py-2.5 px-3 text-right text-red-600 font-black">{formatINR(row.outstandingBalance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* All-Time Hotel-Wise Outstanding Balances */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4">
            <h3 className="font-bold text-[#0b192c] text-base">Hotel-Wise Overall Outstanding Balances (All-Time)</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {report.hotelOutstandingBalances.map((hb) => (
                <div key={hb.hotelId} className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1 text-xs">
                  <div className="font-bold text-[#0b192c] line-clamp-1">{hb.hotelName}</div>
                  <div className="text-[11px] text-slate-500">{hb.totalBills} total bills • ₹{hb.defaultDiscountPerKg}/KG disc</div>
                  <div className={`text-base font-black pt-1 ${hb.outstandingBalance > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                    {formatINR(hb.outstandingBalance)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
