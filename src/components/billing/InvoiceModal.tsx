'use client'

import React, { useEffect } from 'react'
import { Printer, Download, X, Phone, MapPin } from 'lucide-react'
import { Bill, Hotel, User } from '@/types'
import { formatDateIN, formatINR } from '@/lib/calculations'
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import CluckLedgerLogo from '@/components/branding/CluckLedgerLogo'
import { getBrandLogoPngDataUrl } from '@/lib/logo-pdf'
import {
  APP_NAME,
  APP_TAGLINE,
  DEFAULT_SHOP_ADDRESS,
  DEFAULT_SHOP_CONTACT,
  DEFAULT_SHOP_NAME,
} from '@/lib/branding'

interface InvoiceModalProps {
  bill: Bill
  user: User
  hotel?: Hotel | null
  autoPrint?: boolean
  onClose: () => void
}

export default function InvoiceModal({ bill, user, hotel, autoPrint, onClose }: InvoiceModalProps) {
  useEffect(() => {
    if (!autoPrint) return
    const t = setTimeout(() => {
      try {
        window.print()
      } catch {}
    }, 250)
    return () => clearTimeout(t)
  }, [autoPrint, bill.id])
  const shopName = user.shopName || DEFAULT_SHOP_NAME
  const shopContact = user.shopContact || DEFAULT_SHOP_CONTACT
  const shopAddress = user.shopAddress || DEFAULT_SHOP_ADDRESS

  // Historical balance snapshots stored permanently on the bill (never use live hotel balance)
  const hasPreviousSnapshot =
    bill.previousOutstandingBalance !== null && bill.previousOutstandingBalance !== undefined
  const hasTotalDueSnapshot =
    bill.outstandingBalanceSnapshot !== null && bill.outstandingBalanceSnapshot !== undefined

  const handlePrint = () => {
    window.print()
  }

  const handleDownloadPdf = async () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
    const logoPng = await getBrandLogoPngDataUrl(200)

    // Deep Navy Branded Header with CluckLedger Modern Silhouette Logo
    doc.setFillColor(11, 25, 44)
    doc.rect(0, 0, 210, 40, 'F')
    doc.setFillColor(220, 38, 38)
    doc.rect(0, 39, 210, 1.5, 'F')

    if (logoPng) {
      doc.addImage(logoPng, 'PNG', 12, 7, 24, 24)
    }

    const tx = logoPng ? 40 : 14
    doc.setTextColor(252, 165, 165)
    doc.setFontSize(8.5)
    doc.setFont('helvetica', 'bold')
    doc.text(`${APP_NAME.toUpperCase()}  •  ${APP_TAGLINE.toUpperCase()}`, tx, 11)

    doc.setTextColor(255, 255, 255)
    doc.setFontSize(14.5)
    doc.setFont('helvetica', 'bold')
    doc.text(shopName, tx, 18)

    doc.setFontSize(8.5)
    doc.setFont('helvetica', 'normal')
    doc.text(`Contact: ${shopContact}`, tx, 24)
    doc.text(shopAddress, tx, 30, { maxWidth: 102 })

    doc.setFontSize(11)
    doc.setFont('helvetica', 'bold')
    doc.text('HOTEL SUPPLY INVOICE', 196, 13, { align: 'right' })
    doc.setFontSize(10)
    doc.text(`Invoice No: ${bill.billNo}`, 196, 20, { align: 'right' })
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9)
    doc.text(`Bill Date: ${formatDateIN(bill.date)}`, 196, 26, { align: 'right' })

    // Billed To & Billing Summary (amounts only, no payment status labels)
    doc.setTextColor(15, 23, 42)
    doc.setFontSize(9)
    doc.setFont('helvetica', 'bold')
    doc.text('BILLED TO (HOTEL):', 14, 49)
    doc.text('BILLING DETAILS:', 130, 49)

    doc.setFont('helvetica', 'normal')
    doc.text(bill.hotelName, 14, 55)
    doc.text(`Owner: ${bill.hotelOwnerName || 'N/A'}`, 14, 60)
    doc.text(`Mobile: ${bill.hotelMobile}`, 14, 65)
    if (bill.hotelAddress) {
      doc.text(`Address: ${bill.hotelAddress}`, 14, 70, { maxWidth: 105 })
    }

    doc.text(`Payment Method: ${bill.paymentMode}`, 130, 55)
    doc.text(`Total Weight: ${bill.totalQuantityKg.toFixed(2)} KG`, 130, 60)
    doc.text(`Current Invoice Amount: Rs.${bill.finalPayableAmount.toFixed(2)}`, 130, 65)
    doc.text(
      hasPreviousSnapshot
        ? `Prev. Outstanding: Rs.${Number(bill.previousOutstandingBalance).toFixed(2)}`
        : 'Prev. Outstanding: Not recorded',
      130,
      70
    )
    doc.text(
      hasTotalDueSnapshot
        ? `Total Due at Creation: Rs.${Number(bill.outstandingBalanceSnapshot).toFixed(2)}`
        : 'Total Due at Creation: Not recorded',
      130,
      75
    )

    // Itemized Table including Original Rate, Discount/KG, Final Rate, Original Amount, Total Discount, Final Amount
    const rows = bill.items.map((it, idx) => [
      idx + 1,
      it.itemName,
      `${it.quantityKg.toFixed(2)}`,
      `Rs.${it.originalRatePerKg.toFixed(2)}`,
      `Rs.${it.discountPerKg.toFixed(2)}`,
      `Rs.${it.finalRatePerKg.toFixed(2)}`,
      `Rs.${it.originalAmount.toFixed(2)}`,
      `Rs.${it.totalDiscount.toFixed(2)}`,
      `Rs.${it.finalAmount.toFixed(2)}`,
    ])

    autoTable(doc, {
      startY: 82,
      head: [
        [
          '#',
          'Chicken Item',
          'Qty(KG)',
          'Orig Rate',
          'Disc/KG',
          'Final Rate',
          'Orig Amt',
          'Total Disc',
          'Payable',
        ],
      ],
      body: rows,
      theme: 'striped',
      headStyles: { fillColor: [11, 25, 44], textColor: 255, fontSize: 7.5, fontStyle: 'bold' },
      styles: { fontSize: 7.5, cellPadding: 2.2 },
      columnStyles: {
        0: { cellWidth: 7 },
        1: { cellWidth: 42 },
        2: { halign: 'right', cellWidth: 16 },
        3: { halign: 'right', cellWidth: 20 },
        4: { halign: 'right', cellWidth: 18 },
        5: { halign: 'right', cellWidth: 20 },
        6: { halign: 'right', cellWidth: 22 },
        7: { halign: 'right', cellWidth: 20 },
        8: { halign: 'right', cellWidth: 23 },
      },
    })

    const y = (doc as any).lastAutoTable.finalY + 8
    const lx = 122

    doc.setFontSize(9)
    doc.setFont('helvetica', 'normal')
    doc.text('Original Amount Total:', lx, y)
    doc.text(`Rs. ${bill.totalOriginalAmount.toFixed(2)}`, 196, y, { align: 'right' })

    doc.text('Total Discount Given:', lx, y + 6)
    doc.text(`- Rs. ${bill.totalDiscountAmount.toFixed(2)}`, 196, y + 6, { align: 'right' })

    doc.setFont('helvetica', 'bold')
    doc.text('Current Invoice Amount:', lx, y + 12)
    doc.text(`Rs. ${bill.finalPayableAmount.toFixed(2)}`, 196, y + 12, { align: 'right' })

    doc.setFont('helvetica', 'normal')
    doc.text('Amount Paid:', lx, y + 18)
    doc.text(`Rs. ${bill.amountPaid.toFixed(2)}`, 196, y + 18, { align: 'right' })

    doc.setFont('helvetica', 'bold')
    doc.setTextColor(220, 38, 38)
    doc.text('Invoice Remaining Balance:', lx, y + 24)
    doc.text(`Rs. ${bill.remainingBalance.toFixed(2)}`, 196, y + 24, { align: 'right' })

    doc.setTextColor(51, 65, 85)
    doc.setFont('helvetica', 'normal')
    doc.text('Previous Outstanding Balance:', lx, y + 30)
    doc.text(
      hasPreviousSnapshot
        ? `Rs. ${Number(bill.previousOutstandingBalance).toFixed(2)}`
        : 'Not recorded',
      196,
      y + 30,
      { align: 'right' }
    )

    doc.setFont('helvetica', 'bold')
    doc.setTextColor(11, 25, 44)
    doc.text('Total Amount Due at Creation:', lx, y + 36)
    doc.text(
      hasTotalDueSnapshot
        ? `Rs. ${Number(bill.outstandingBalanceSnapshot).toFixed(2)}`
        : 'Not recorded',
      196,
      y + 36,
      { align: 'right' }
    )

    if (bill.notes) {
      doc.setTextColor(100, 116, 139)
      doc.setFont('helvetica', 'italic')
      doc.setFontSize(8)
      doc.text(`Note: ${bill.notes}`, 14, y + 6, { maxWidth: 95 })
    }

    doc.setTextColor(100, 116, 139)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.line(14, y + 52, 74, y + 52)
    doc.line(140, y + 52, 196, y + 52)
    doc.text(`Authorized Signatory (${shopName})`, 14, y + 56)
    doc.text('Hotel Receiver Signature', 140, y + 56)

    // Consistent Branded Invoice Footer
    doc.setDrawColor(226, 232, 240)
    doc.line(14, 279, 196, 279)
    doc.setFontSize(7.5)
    doc.text(`${APP_NAME} (${APP_TAGLINE}) — ${shopName}`, 14, 284)
    doc.text(`${shopAddress} | Contact: ${shopContact}`, 14, 288, { maxWidth: 182 })

    doc.save(`${APP_NAME}_Invoice_${bill.billNo}.pdf`)
  }

  return (
    <div className="printable-modal-wrapper fixed inset-0 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 z-50 overflow-y-auto overflow-x-hidden">
      <div className="printable-invoice-card bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-4xl w-full min-w-0 my-auto overflow-hidden">
        {/* Control Bar */}
        <div className="no-print bg-[#0b192c] text-white px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="font-bold text-sm">Invoice: {bill.billNo}</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold transition inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download PDF</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-xs font-bold transition inline-flex items-center gap-1.5 shadow-sm"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print Invoice</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close invoice modal"
              className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition ml-1"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Invoice Content */}
        <div className="printable-invoice-container min-w-0 p-4 sm:p-8 bg-white text-slate-900 space-y-5 print:space-y-3.5">
          {/* Shop Header & Invoice Number */}
          <div className="flex flex-col sm:flex-row print:flex-row sm:items-start print:items-start justify-between gap-4 pb-5 print:pb-3.5 border-b-2 border-[#0b192c]">
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-3">
                <CluckLedgerLogo size={48} className="shrink-0 shadow-xs" />
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-red-50 text-red-700 border border-red-200 text-[10px] font-black uppercase tracking-wider">
                      {APP_NAME}
                    </span>
                    <span className="text-[11px] font-bold text-slate-500">{APP_TAGLINE}</span>
                  </div>
                  <h1 className="text-xl sm:text-2xl font-black tracking-tight text-[#0b192c] leading-none mt-1">
                    {shopName}
                  </h1>
                </div>
              </div>
              <div className="text-xs text-slate-600 flex flex-wrap gap-x-4 gap-y-1 pt-1 font-medium">
                <span className="inline-flex items-center gap-1">
                  <Phone className="w-3.5 h-3.5 text-red-600" />
                  <strong>Contact:</strong> {shopContact}
                </span>
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-red-600" />
                  {shopAddress}
                </span>
              </div>
            </div>

            <div className="shrink-0 sm:text-right print:text-right bg-slate-50 sm:bg-transparent print:bg-transparent p-3 sm:p-0 print:p-0 rounded-2xl border sm:border-0 print:border-0 border-slate-200">
              <span className="inline-block px-3 py-1 rounded-lg bg-[#0b192c] text-white text-[10px] font-black uppercase tracking-widest mb-1 whitespace-nowrap">
                Supply Invoice
              </span>
              <div className="text-lg font-black text-red-600 font-mono whitespace-nowrap">
                {bill.billNo}
              </div>
              <div className="text-xs text-slate-600 font-semibold whitespace-nowrap">
                Invoice Date: {formatDateIN(bill.date)}
              </div>
            </div>
          </div>

          {/* Hotel & Status Info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-4 p-4 print:p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs">
            <div className="space-y-0.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Billed To (Hotel Customer):
              </div>
              <div className="text-sm font-black text-[#0b192c]">{bill.hotelName}</div>
              <div className="text-slate-700 font-medium">
                Owner: {bill.hotelOwnerName || 'N/A'} • Mobile: <span className="font-mono">{bill.hotelMobile}</span>
              </div>
              {bill.hotelAddress && <div className="text-slate-500">{bill.hotelAddress}</div>}
            </div>

            <div className="space-y-1 sm:text-right print:text-right">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Billing Summary:
              </div>
              <div>
                Payment Method: <strong className="text-[#0b192c]">{bill.paymentMode}</strong>
              </div>
              <div>
                Total Net Weight: <strong className="text-[#0b192c]">{bill.totalQuantityKg.toFixed(2)} KG</strong>
              </div>
              <div>
                Current Invoice Amount: <strong className="text-[#0b192c]">{formatINR(bill.finalPayableAmount)}</strong>
              </div>
              <div>
                Total Due at Invoice Creation:{' '}
                <strong className="text-[#0b192c]">
                  {hasTotalDueSnapshot
                    ? formatINR(Number(bill.outstandingBalanceSnapshot))
                    : 'Not recorded (Legacy)'}
                </strong>
              </div>
            </div>
          </div>

          {/* Itemized Table with Complete Discount Columns */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-[#0b192c] text-white font-bold">
                  <th className="py-2.5 px-2.5 rounded-l-xl">#</th>
                  <th className="py-2.5 px-2.5">Chicken Item Name</th>
                  <th className="py-2.5 px-2.5 text-right">Qty (KG)</th>
                  <th className="py-2.5 px-2.5 text-right">Orig Rate/KG</th>
                  <th className="py-2.5 px-2.5 text-right">Disc/KG</th>
                  <th className="py-2.5 px-2.5 text-right">Final Rate/KG</th>
                  <th className="py-2.5 px-2.5 text-right">Orig Amt</th>
                  <th className="py-2.5 px-2.5 text-right">Total Disc</th>
                  <th className="py-2.5 px-2.5 text-right rounded-r-xl">Payable Amt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {bill.items.map((it, idx) => (
                  <tr key={it.id || idx} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-2.5 text-slate-400 font-mono">{idx + 1}</td>
                    <td className="py-2.5 px-2.5 font-bold text-[#0b192c]">{it.itemName}</td>
                    <td className="py-2.5 px-2.5 text-right font-semibold">{it.quantityKg.toFixed(2)}</td>
                    <td className="py-2.5 px-2.5 text-right text-slate-600">{formatINR(it.originalRatePerKg)}</td>
                    <td className="py-2.5 px-2.5 text-right text-red-600 font-semibold">-{formatINR(it.discountPerKg)}</td>
                    <td className="py-2.5 px-2.5 text-right font-bold text-[#0b192c]">{formatINR(it.finalRatePerKg)}</td>
                    <td className="py-2.5 px-2.5 text-right text-slate-600">{formatINR(it.originalAmount)}</td>
                    <td className="py-2.5 px-2.5 text-right text-emerald-700 font-semibold">-{formatINR(it.totalDiscount)}</td>
                    <td className="py-2.5 px-2.5 text-right font-black text-[#0b192c]">{formatINR(it.finalAmount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Summary Calculations & Payment History */}
          <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-5 print:gap-4 pt-3 border-t border-slate-200">
            <div className="space-y-3 text-xs">
              {bill.notes && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <strong className="text-[#0b192c]">Delivery Notes:</strong>{' '}
                  <span className="text-slate-600">{bill.notes}</span>
                </div>
              )}

              {bill.payments && bill.payments.length > 0 && (
                <div className="p-3 rounded-xl bg-emerald-50/50 border border-emerald-200 space-y-1.5">
                  <div className="font-bold text-emerald-800 uppercase text-[10px] tracking-wider">
                    Payments Recorded Against This Bill ({bill.payments.length})
                  </div>
                  {bill.payments.map((p) => (
                    <div key={p.id} className="flex justify-between text-[11px] text-slate-700">
                      <span>
                        {formatDateIN(p.paymentDate)} • {p.paymentMode} {p.transactionRef ? `(${p.transactionRef})` : ''}
                      </span>
                      <strong className="text-emerald-700">{formatINR(p.amount)}</strong>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Original Amount:</span>
                <span className="font-bold text-slate-900">{formatINR(bill.totalOriginalAmount)}</span>
              </div>
              <div className="flex justify-between text-emerald-700 font-semibold">
                <span>Total Discount Given:</span>
                <span>- {formatINR(bill.totalDiscountAmount)}</span>
              </div>
              <div className="flex justify-between text-sm font-black text-[#0b192c] pt-1.5 border-t border-slate-200">
                <span>Current Invoice Amount:</span>
                <span>{formatINR(bill.finalPayableAmount)}</span>
              </div>
              <div className="flex justify-between text-slate-700 pt-1">
                <span>Amount Paid (This Invoice):</span>
                <strong className="text-emerald-700">{formatINR(bill.amountPaid)}</strong>
              </div>
              <div className="flex justify-between text-xs font-bold text-red-600 pt-1 border-t border-slate-200">
                <span>Invoice Remaining Balance:</span>
                <span>{formatINR(bill.remainingBalance)}</span>
              </div>
              <div className="flex justify-between text-xs text-slate-600 pt-1.5 border-t border-slate-200">
                <span>Previous Outstanding Balance:</span>
                <strong className="text-[#0b192c]">
                  {hasPreviousSnapshot
                    ? formatINR(Number(bill.previousOutstandingBalance))
                    : 'Not recorded (Legacy)'}
                </strong>
              </div>
              <div className="flex justify-between text-sm font-black text-red-600 pt-1.5 border-t-2 border-red-200">
                <span>Total Amount Due at Invoice Creation:</span>
                <span>
                  {hasTotalDueSnapshot
                    ? formatINR(Number(bill.outstandingBalanceSnapshot))
                    : 'Not recorded (Legacy)'}
                </span>
              </div>
            </div>
          </div>

          {/* Signatures & Branded Footer */}
          <div className="pt-8 print:pt-5 grid grid-cols-2 gap-8 text-center text-xs text-slate-500">
            <div className="pt-8 border-t border-slate-300 font-semibold">
              Authorized Signatory ({shopName})
            </div>
            <div className="pt-8 border-t border-slate-300 font-semibold">
              Hotel Receiver / Kitchen Manager
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span>
              <strong className="text-[#0b192c]">{APP_NAME}</strong> • {shopName}
            </span>
            <span>
              {shopAddress} • Ph: <strong className="font-mono text-[#0b192c]">{shopContact}</strong>
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
