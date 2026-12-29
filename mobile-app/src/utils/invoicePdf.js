import { Platform } from 'react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { escapeHtml } from './escapeHtml';
import { getInvoiceChargeInfo } from './invoiceChargeLabel';
import { cleanText, formatInr } from './driverPortalUtils';

export const invoiceKey = inv => inv.id || inv.invoiceNumber;

export function getInvoiceAmounts(inv) {
  const total = Number(inv.totalAmount || 0);
  const paid = Number(inv.amountPaid || 0);
  const due = Number(inv.balanceDue !== undefined ? inv.balanceDue : Math.max(0, total - paid));
  const isPaid = inv.status === 'Paid' || inv.status === 'Waived' || due <= 0;
  return { total, paid, due, isPaid, isPartial: !isPaid && paid > 0 };
}

/** Everything the driver still owes. Dues without an invoice of their own are returned separately. */
export function getDues(driver, summary) {
  const wallet = driver.wallet || {};
  const unpaid = (summary?.invoices || driver.invoices || []).filter(inv => !getInvoiceAmounts(inv).isPaid);
  const invoiceDue = unpaid.reduce((sum, inv) => sum + getInvoiceAmounts(inv).due, 0);
  const leaseDue = Math.max(0, Number(wallet.pendingLeaseDues || wallet.outstandingDues || 0) - invoiceDue);
  const depositDue = unpaid.some(inv => inv.source === 'escrow-deposit')
    ? 0
    : Number(wallet.pendingDepositDues ?? summary?.activeLease?.depositPending ?? 0);
  return { unpaid, leaseDue, depositDue, total: invoiceDue + leaseDue + depositDue };
}

export const isRapidoInvoice = inv => inv.source === 'rapido-sharing' || Boolean(inv.rapidoMeta);

export function getGstSplit(inv) {
  const { total } = getInvoiceAmounts(inv);
  const gstPct = Number(inv.gstPercent ?? 0);
  const gst = inv.gstAmount !== undefined && inv.gstAmount !== null
    ? Number(inv.gstAmount)
    : (gstPct > 0 ? Math.round((total - total / (1 + gstPct / 100)) * 100) / 100 : 0);
  const base = inv.baseAmount !== undefined && inv.baseAmount !== null
    ? Number(inv.baseAmount)
    : Math.round((total - gst) * 100) / 100;
  return { gstPct, gst, base };
}

export function getRapidoSlab(inv) {
  const rm = inv.rapidoMeta || {};
  const gross = Number(rm.grossEarnings || 0);
  const driverShare = Number(rm.driverShare || 0);
  const sikharShare = Number(rm.sikharShare ?? getInvoiceAmounts(inv).total);
  const driverPct = rm.driverSharePercent ?? (gross > 0 ? Math.round((driverShare / gross) * 100) : 20);
  const sikharPct = rm.sikharSharePercent ?? (gross > 0 ? Math.round((sikharShare / gross) * 100) : 80);
  return {
    gross,
    driverShare,
    sikharShare,
    driverPct,
    sikharPct,
    label: rm.appliedSlab?.label || `Slab (${driverPct}% / ${sikharPct}%)`,
    trips: Number(rm.tripCount || 0)
  };
}

const money = value => formatInr(value, { decimals: 2 });

function buildHtml(sourceInvoice, sourceDriver) {
  // The page is built as text, so names and notes must not be able to add HTML.
  const inv = escapeHtml(sourceInvoice);
  const driver = escapeHtml(sourceDriver || {});
  const invNo = inv.invoiceNumber || inv.id;
  const { total, paid, due, isPaid } = getInvoiceAmounts(inv);
  const charge = getInvoiceChargeInfo(inv);
  const rapido = isRapidoInvoice(inv);
  const slab = getRapidoSlab(inv);
  const taxNote = rapido ? 'As per Slab · No Extra GST' : 'GST Added';
  const vehicle = inv.vehicleRegistration || driver.vehicle?.registration;
  const address = driver.kyc?.address;

  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Invoice ${invNo} - Sikhar Fleet</title>
  <style>
    * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; margin: 0; padding: 24px; }
    .header { background: #0f2744; color: #fff; display: flex; justify-content: space-between; gap: 16px; padding: 22px; border-radius: 12px; }
    .corp { font-size: 19px; font-weight: 800; }
    .meta { font-size: 12px; color: #cbd5e1; margin-top: 4px; }
    .right { text-align: right; }
    .grid { display: flex; gap: 16px; margin: 18px 0; }
    .box { flex: 1; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px; font-size: 12.5px; line-height: 1.6; }
    .label { display: block; font-size: 10px; font-weight: 800; color: #64748b; text-transform: uppercase; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 18px; font-size: 13px; }
    th { background: #0f172a; color: #fff; text-align: left; font-size: 11px; text-transform: uppercase; }
    th, td { padding: 10px 12px; border-bottom: 1px solid #e2e8f0; }
    .num { text-align: right; }
    .small { font-size: 11px; color: #64748b; }
    .stamp { border: 1px solid ${isPaid ? '#bbf7d0' : '#fed7aa'}; background: ${isPaid ? '#f0fdf4' : '#fff7ed'}; color: ${isPaid ? '#15803d' : '#c2410c'}; border-radius: 10px; padding: 14px; font-weight: 800; font-size: 13px; }
    .footer { margin-top: 22px; padding-top: 12px; border-top: 1px dashed #cbd5e1; font-size: 11px; color: #64748b; text-align: center; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="corp">SIKHAR FLEET PRIVATE LIMITED</div>
    </div>
    <div class="right">
      <strong>RENTAL INVOICE</strong><br/>
      <strong class="corp">${invNo}</strong>
      <div class="meta">Invoice Date: ${inv.invoiceDate || inv.date || '—'}</div>
      <div class="meta">Due Date: ${inv.dueDate || inv.invoiceDate || '—'}</div>
    </div>
  </div>

  <div class="grid">
    <div class="box">
      <span class="label">Billed To (Driver / Lessee)</span>
      <strong>${inv.driverName || inv.customerName || driver.name || 'Driver'}</strong><br/>
      Mobile: ${inv.driverPhone || driver.phone || '—'}<br/>
      Driver ID: ${inv.driverId || driver.id || '—'}
      ${address ? `<br/>Address: ${address}` : ''}
    </div>
    <div class="box">
      <span class="label">Vehicle &amp; Lease Details</span>
      <strong>${vehicle || '—'}</strong><br/>
      Model: ${inv.vehicleModel || driver.vehicle?.model || '—'}<br/>
      Agreement: ${inv.leaseNumber || '—'}${inv.dealType ? ` (${inv.dealType})` : ''}<br/>
      Billing Period: ${inv.period || inv.invoiceDate || '—'}
    </div>
  </div>

  ${rapido ? `
  <table>
    <tr><th colspan="2">Rapido Sharing Slab Breakdown · ${slab.label}${slab.trips > 0 ? ` · ${slab.trips} Trips` : ''}</th></tr>
    <tr><td>Total Gross Fare</td><td class="num">${money(slab.gross)}</td></tr>
    <tr><td>Driver Share (${slab.driverPct}%)</td><td class="num">${money(slab.driverShare)}</td></tr>
    <tr><td>Payable to Sikhar (${slab.sikharPct}%)</td><td class="num">${money(slab.sikharShare)}</td></tr>
  </table>` : ''}

  <table>
    <tr><th>#</th><th>Description</th><th class="num">Payable to Sikhar (₹)</th></tr>
    <tr>
      <td>1</td>
      <td>
        <strong>${charge.title}</strong><br/>
        ${charge.detail}<br/>
        <span class="small">${inv.notes || `Vehicle ${vehicle || ''} · ${inv.period || inv.invoiceDate || ''}`}</span>
      </td>
      <td class="num"><strong>${money(total)}</strong><br/><span class="small">${taxNote}</span></td>
    </tr>
  </table>

  <table>
    <tr><td><strong>Total Payable to Sikhar</strong><br/><span class="small">${taxNote}</span></td><td class="num"><strong>${money(total)}</strong></td></tr>
    <tr><td>Amount Paid</td><td class="num">${money(paid)}</td></tr>
    ${due > 0 && !isPaid
      ? `<tr><td><strong>Balance Payable to Sikhar</strong></td><td class="num"><strong>${money(due)}</strong></td></tr>`
      : `<tr><td><strong>Total Paid &amp; Settled</strong></td><td class="num"><strong>${money(paid || total)}</strong></td></tr>`}
  </table>

  <div class="stamp">
    ${isPaid ? 'PAID &amp; SETTLED' : 'PAYABLE TO SIKHAR'}<br/>
    <span class="small">${inv.paymentMethod ? `Settled via ${inv.paymentMethod}` : 'Pay via Spendable Wallet or Razorpay'}</span>
  </div>

  <div class="footer">Payable to Sikhar Fleet Private Limited · Computer Generated Invoice</div>
</body>
</html>`;

  return cleanText(html);
}

export async function shareInvoicePdf(invoice, driver) {
  const html = buildHtml(invoice, driver);

  // expo-print on web prints the app screen and ignores `html`, so the invoice gets its own window.
  if (Platform.OS === 'web') {
    const win = window.open('', '_blank', 'width=860,height=900');
    if (!win) throw new Error('Please allow pop-ups to download the invoice.');
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.print();
    return;
  }

  const { uri } = await Print.printToFileAsync({ html });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' });
  } else {
    await Print.printAsync({ uri });
  }
}
