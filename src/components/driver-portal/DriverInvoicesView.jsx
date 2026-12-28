import React, { useState, useEffect, useCallback } from 'react';
import {
  Receipt,
  Download,
  Eye,
  RefreshCw,
  Printer
} from '../common/Icons';
import sikharLogo from '../../assets/image copy 4.png';
import {
  fetchDriverInvoicesApi,
  fetchDriverRentalSummaryApi,
  payInvoiceWalletApi,
  payInvoiceRazorpayDemoApi
} from '../../services/api';
import { getInvoiceChargeInfo } from '../../utils/invoiceChargeLabel';
import { escapeHtml } from '../../utils/escapeHtml';
import { useDriverLang } from './driverI18n';

const formatInr = (val) => `₹${(Number(val) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function DriverInvoicesView({ driverUser, onRefresh, refreshing }) {
  const driver = driverUser || {};
  const { t } = useDriverLang();
  const [invoices, setInvoices] = useState(() => driver.invoices || []);
  const [rentalSummary, setRentalSummary] = useState(null);
  const [loadingInvoices, setLoadingInvoices] = useState(false);
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [razorpayTarget, setRazorpayTarget] = useState(null);
  const [razorpayMode, setRazorpayMode] = useState('UPI');
  const [payingId, setPayingId] = useState(null);
  const [payNotice, setPayNotice] = useState(null);

  const loadLiveInvoices = useCallback(async () => {
    try {
      setLoadingInvoices(true);
      const [liveList, summary] = await Promise.all([
        fetchDriverInvoicesApi(driver.id, driver.phone),
        fetchDriverRentalSummaryApi(driver.id, driver.phone, driver.name).catch(() => null)
      ]);
      if (summary) setRentalSummary(summary);
      if (liveList && liveList.length > 0) {
        setInvoices(liveList);
      } else if (summary?.invoices && summary.invoices.length > 0) {
        setInvoices(summary.invoices);
      } else if (driver.invoices && driver.invoices.length > 0) {
        setInvoices(driver.invoices);
      } else {
        setInvoices([]);
      }
    } catch (err) {
      console.warn('Could not load live driver invoices:', err);
    } finally {
      setLoadingInvoices(false);
    }
  }, [driver.id, driver.phone, driver.name, driver.invoices]);

  useEffect(() => {
    loadLiveInvoices();
  }, [loadLiveInvoices]);

  const handleConfirmRazorpayDemo = async () => {
    if (!razorpayTarget) return;
    const id = razorpayTarget.id || razorpayTarget.invoiceNumber;
    const due = Number(
      razorpayTarget.balanceDue !== undefined
        ? razorpayTarget.balanceDue
        : Number(razorpayTarget.totalAmount || 0) - Number(razorpayTarget.amountPaid || 0)
    );
    try {
      setPayingId(id);
      setPayNotice(null);
      const res = await payInvoiceRazorpayDemoApi(id, {
        amount: due,
        paymentMode: razorpayMode
      });
      setRazorpayTarget(null);
      setPayNotice({
        type: 'success',
        text: res?.message || `Razorpay payment successful for ${razorpayTarget.invoiceNumber || id}.`
      });
      await loadLiveInvoices();
      if (onRefresh) await onRefresh();
    } catch (err) {
      setPayNotice({
        type: 'error',
        text: err.message || 'Razorpay demo payment failed.'
      });
    } finally {
      setPayingId(null);
    }
  };

  const handlePayFromWallet = async (inv) => {
    if (!inv) return;
    const id = inv.id || inv.invoiceNumber;
    const due = Number(
      inv.balanceDue !== undefined
        ? inv.balanceDue
        : Number(inv.totalAmount || 0) - Number(inv.amountPaid || 0)
    );
    if (due <= 0) return;
    if (!window.confirm(`Pay ${formatInr(due)} for invoice ${inv.invoiceNumber || id} to Sikhar using your Spendable Wallet?`)) {
      return;
    }
    try {
      setPayingId(id);
      setPayNotice(null);
      const res = await payInvoiceWalletApi(id, due);
      setPayNotice({
        type: 'success',
        text: res?.message || `Paid ${formatInr(due)} to Sikhar from Spendable Wallet.`
      });
      await loadLiveInvoices();
      if (selectedInvoice && (selectedInvoice.id === inv.id || selectedInvoice.invoiceNumber === inv.invoiceNumber)) {
        setSelectedInvoice(res?.data || null);
      }
      if (onRefresh) await onRefresh();
    } catch (err) {
      setPayNotice({
        type: 'error',
        text: err.message || 'Wallet payment failed.'
      });
    } finally {
      setPayingId(null);
    }
  };

  const handleDownloadInvoicePdf = (sourceInvoice) => {
    if (!sourceInvoice) return;
    // The page below is built as text, so names and notes must not be able to add HTML.
    const inv = escapeHtml(sourceInvoice);
    const driver = escapeHtml(driverUser || {});
    const invNo = inv.invoiceNumber || inv.id;
    const total = Number(inv.totalAmount || 0);
    const paid = Number(inv.amountPaid || 0);
    const due = Number(inv.balanceDue !== undefined ? inv.balanceDue : Math.max(0, total - paid));
    const isPaid = inv.status === 'Paid' || inv.status === 'Waived' || due <= 0;
    const chargeInfo = getInvoiceChargeInfo(inv);
    const win = window.open('', '_blank', 'width=860,height=900');
    if (!win) {
      alert('Please allow pop-ups in your browser to download/print the invoice PDF.');
      return;
    }

    const rm = inv.rapidoMeta || {};
    const hasRapidoMeta = inv.source === 'rapido-sharing' || Boolean(inv.rapidoMeta);
    const gross = Number(rm.grossEarnings || 0);
    const dShare = Number(rm.driverShare || 0);
    const sShare = Number(rm.sikharShare ?? total);
    const dPct = rm.driverSharePercent ?? (gross > 0 ? Math.round((dShare / gross) * 100) : 20);
    const sPct = rm.sikharSharePercent ?? (gross > 0 ? Math.round((sShare / gross) * 100) : 80);
    const slabLabel = rm.appliedSlab?.label || `Slab (${dPct}% / ${sPct}%)`;
    const tripCount = Number(rm.tripCount || 0);

    const resolvedLogoSrc = String(sikharLogo).startsWith('data:') || String(sikharLogo).startsWith('http')
      ? sikharLogo
      : `${window.location.origin}${sikharLogo}`;

    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Invoice ${invNo} - Sikhar Fleet</title>
  <style>
    body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; margin: 0; padding: 24px; background: #ffffff; }
    .sheet { max-width: 800px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 14px; overflow: hidden; }
    .header { background: #0f2744; color: #ffffff; display: flex; justify-content: space-between; align-items: flex-start; padding: 24px 28px; gap: 16px; }
    .corp { font-size: 19px; font-weight: 800; margin: 0 0 5px; }
    .meta { font-size: 11.5px; color: #cbd5e1; line-height: 1.5; }
    .badge { text-align: right; }
    .badge-title { display: inline-block; background: rgba(255,255,255,0.16); color: #7dd3fc; font-size: 10.5px; font-weight: 800; padding: 4px 10px; border-radius: 999px; letter-spacing: 0.06em; }
    .badge-no { display: block; font-size: 18px; font-weight: 800; margin-top: 6px; font-family: monospace; }
    .badge-date { display: block; font-size: 11.5px; color: #cbd5e1; margin-top: 3px; }
    .body { padding: 24px 28px; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 18px; }
    .box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px 14px; font-size: 12.5px; line-height: 1.6; }
    .label { font-size: 10px; font-weight: 800; color: #64748b; text-transform: uppercase; letter-spacing: 0.06em; display: block; margin-bottom: 4px; }
    .slab-box { background: #f5f3ff; border: 1px solid #ddd6fe; border-radius: 10px; padding: 14px; margin-bottom: 18px; }
    .slab-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-top: 10px; }
    .slab-stat { background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 18px; font-size: 13px; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; }
    th { background: #0f172a; color: #ffffff; text-align: left; padding: 11px 14px; font-size: 11px; text-transform: uppercase; }
    td { padding: 13px 14px; border-bottom: 1px solid #e2e8f0; }
    .totals { display: flex; justify-content: space-between; align-items: stretch; gap: 16px; }
    .stamp { flex: 1; border: 1px solid ${isPaid ? '#bbf7d0' : '#fed7aa'}; background: ${isPaid ? '#f0fdf4' : '#fff7ed'}; color: ${isPaid ? '#15803d' : '#c2410c'}; border-radius: 10px; padding: 14px 16px; font-weight: 800; font-size: 13px; }
    .summary { min-width: 280px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; }
    .row { display: flex; justify-content: space-between; padding: 10px 14px; font-size: 13px; border-bottom: 1px solid #e2e8f0; }
    .row:last-child { border-bottom: none; }
    .row.total { font-weight: 800; font-size: 14px; }
    .footer { margin-top: 22px; padding-top: 12px; border-top: 1px dashed #cbd5e1; font-size: 11px; color: #64748b; text-align: center; }
    @media print { body { padding: 0; } .sheet { border: none; } }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div>
        <div style="display:inline-flex;align-items:center;background:#ffffff;padding:6px 12px;border-radius:9px;margin-bottom:10px;">
          <img src="${resolvedLogoSrc}" alt="Sikhar Fleet" style="height:32px;width:auto;display:block;object-fit:contain;" />
        </div>
        <h1 class="corp">SIKHAR <span style="color:#38bdf8;">FLEET</span> PRIVATE LIMITED</h1>
        <div class="meta">
          CIN: U60200HR2026PTC099882 · GSTIN: 06AAACS8899F1ZU<br/>
          Central Operations Hub: Sector 44, Gurgaon, Haryana - 122003<br/>
          Email: billing@sikharfleet.com · Support: +91 124 498 7700
        </div>
      </div>
      <div class="badge">
        <span class="badge-title">RENTAL INVOICE</span>
        <strong class="badge-no">${invNo}</strong>
        <span class="badge-date">Invoice Date: ${inv.invoiceDate || inv.date || '—'}</span>
        <span class="badge-date">Due Date: ${inv.dueDate || inv.invoiceDate || '—'}</span>
      </div>
    </div>

    <div class="body">
      <div class="grid">
        <div class="box">
          <span class="label">Billed To (Driver / Lessee)</span>
          <strong>${inv.driverName || inv.customerName || driver.name || 'Driver'}</strong><br/>
          Mobile: ${inv.driverPhone || driver.phone || '—'}<br/>
          Driver ID: ${inv.driverId || driver.id || '—'}<br/>
          Address: ${driver.address || 'Delhi NCR Operations Hub'}
        </div>
        <div class="box">
          <span class="label">Vehicle &amp; Lease Details</span>
          <strong>${inv.vehicleRegistration || driver.vehicle?.registration || '—'}</strong><br/>
          Model: ${inv.vehicleModel || driver.vehicle?.model || 'Commercial Fleet Vehicle'}<br/>
          Agreement: ${inv.leaseNumber || 'Standard Lease'} (${inv.dealType || 'Commercial Lease'})<br/>
          Billing Period: ${inv.period || inv.invoiceDate || 'Daily'}
        </div>
      </div>

      ${hasRapidoMeta ? `
      <div class="slab-box">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong style="font-size:11.5px;color:#4c1d95;text-transform:uppercase;">Rapido Sharing Slab Breakdown</strong>
          <span style="font-size:11px;font-weight:700;color:#6d28d9;">${slabLabel}${tripCount > 0 ? ` · ${tripCount} Trips` : ''}</span>
        </div>
        <div class="slab-grid">
          <div class="slab-stat"><div style="font-size:10px;color:#64748b;font-weight:700;">TOTAL GROSS FARE</div><strong style="font-size:15px;">${formatInr(gross)}</strong></div>
          <div class="slab-stat"><div style="font-size:10px;color:#15803d;font-weight:700;">DRIVER SHARE (${dPct}%)</div><strong style="font-size:15px;color:#15803d;">${formatInr(dShare)}</strong></div>
          <div class="slab-stat"><div style="font-size:10px;color:#1d4ed8;font-weight:700;">PAYABLE TO SIKHAR (${sPct}%)</div><strong style="font-size:15px;color:#1d4ed8;">${formatInr(sShare)}</strong></div>
        </div>
      </div>` : ''}

      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>Description</th>
            <th>HSN / SAC</th>
            <th style="text-align:right;">Payable to Sikhar (₹)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>1</td>
            <td>
              <strong>${chargeInfo.title}</strong><br/>
              <span style="font-size:11.5px;color:#334155;">${chargeInfo.detail}</span><br/>
              <span style="font-size:11px;color:#64748b;">${inv.notes || `Vehicle ${inv.vehicleRegistration || driver.vehicle?.registration || ''} · ${inv.period || inv.invoiceDate || ''}`}</span>
            </td>
            <td>996601</td>
            <td style="text-align:right;">
              <strong style="display:block;">${formatInr(total)}</strong>
              <span style="font-size:11px;color:#64748b;font-weight:600;">${hasRapidoMeta ? 'As per Slab · No Extra GST' : 'GST Added'}</span>
            </td>
          </tr>
        </tbody>
      </table>

      <div class="totals">
        <div class="stamp">
          ${isPaid ? 'PAID &amp; SETTLED' : 'PAYABLE TO SIKHAR'}<br/>
          <span style="font-size:11.5px;font-weight:500;color:#475569;">${inv.paymentMethod ? `Settled via ${inv.paymentMethod}` : 'Pay via Spendable Wallet or Razorpay'}</span>
        </div>
        <div class="summary">
          <div class="row total" style="align-items:flex-start;">
            <div>
              <span>Total Payable to Sikhar</span>
              <div style="font-size:11px;font-weight:600;color:#64748b;">${hasRapidoMeta ? 'As per Slab · No Extra GST' : 'GST Added'}</div>
            </div>
            <span>${formatInr(total)}</span>
          </div>
          <div class="row" style="color:#15803d;"><span>Amount Paid</span><span>${formatInr(paid)}</span></div>
          ${due > 0 && !isPaid
            ? `<div class="row" style="color:#dc2626;font-weight:700;"><span>Balance Payable to Sikhar</span><span>${formatInr(due)}</span></div>`
            : `<div class="row" style="color:#15803d;font-weight:700;"><span>Total Paid &amp; Settled</span><span>${formatInr(paid || total)}</span></div>`}
        </div>
      </div>

      <div class="footer">
        Payable to Sikhar Fleet Private Limited (GST Added) · SAC Code 996601 · Computer Generated Invoice
      </div>
    </div>
  </div>
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`;

    win.document.open();
    win.document.write(html);
    win.document.close();
  };

  // Compute live aggregates from real invoices
  const totalOutstanding = invoices.reduce((sum, inv) => {
    if (inv.status === 'Paid' || inv.status === 'Waived') return sum;
    const due = Number(inv.balanceDue !== undefined ? inv.balanceDue : (Number(inv.totalAmount || 0) - Number(inv.amountPaid || 0)));
    return sum + (due > 0 ? due : 0);
  }, 0);

  const totalPaid = invoices.reduce((sum, inv) => sum + Number(inv.amountPaid || 0), 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {/* Top Invoice Stat Cards */}
      <div className="driver-kpis-grid" style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))',
        gap: '14px'
      }}>
        {/* Card 1: Outstanding */}
        <div style={{
          background: '#ffffff',
          borderRadius: '14px',
          padding: '18px 20px',
          border: totalOutstanding > 0 ? '1.5px solid #fecaca' : '1px solid #e2e8f0',
          boxShadow: '0 1px 3px rgba(0,0,0,0.04)'
        }}>
          <span style={{ fontSize: '11px', color: '#64748b', fontWeight: 750, textTransform: 'uppercase', display: 'block', marginBottom: '4px' }}>
            Current Outstanding Balance
          </span>
          <div style={{
            fontSize: '26px',
            fontWeight: 900,
            color: totalOutstanding > 0 ? '#dc2626' : '#16a34a',
            marginBottom: '4px'
          }}>
            {formatInr(totalOutstanding)}
          </div>
          <span style={{ fontSize: '12px', color: totalOutstanding > 0 ? '#b91c1c' : '#15803d', fontWeight: 650 }}>
            {totalOutstanding > 0 ? 'Outstanding Rental Dues Pending' : 'All Rental Invoices Settled'}
          </span>
        </div>

        {/* Card 2: Commercial Rate */}
        <div style={{ background: '#ffffff', borderRadius: '14px', padding: '18px 20px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.04)' }}>
          <span style={{ fontSize: '11px', color: '#64748b', fontWeight: 750, textTransform: 'uppercase', display: 'block', marginBottom: '4px' }}>
            Commercial Lease Rate
          </span>
          <div style={{ fontSize: '24px', fontWeight: 900, color: '#0f172a', marginBottom: '4px' }}>
            {rentalSummary?.activeLease
              ? (String(rentalSummary.activeLease.dealType || '').toLowerCase().includes('revenue')
                ? (Array.isArray(rentalSummary.activeLease.revenueSlabs) && rentalSummary.activeLease.revenueSlabs.length > 0
                  ? `Driver ${rentalSummary.rapidoSummary?.driverSharePercent}% · Sikhar ${rentalSummary.rapidoSummary?.sikharSharePercent}%`
                  : `Driver ${rentalSummary.activeLease.driverSharePercent || 75}% · Sikhar ${rentalSummary.activeLease.sikharSharePercent || 25}%`)
                : `₹${Number(rentalSummary.activeLease.rateAmount || rentalSummary.activeLease.dailyRate || 0).toLocaleString('en-IN')} / day`)
              : (driver.deal?.rate || 'Not Assigned')}
          </div>
          <span style={{ fontSize: '12px', color: '#64748b' }}>
            {rentalSummary?.rapidoSummary?.appliedSlab
              ? `Active Slab: ${rentalSummary.rapidoSummary.appliedSlab.label}`
              : `${rentalSummary?.activeLease?.dealType || driver.deal?.type || 'Commercial Lease'} · Auto-Synced Daily`}
          </span>
        </div>

        {/* Card 3: Total Collected */}
        <div style={{ background: '#ffffff', borderRadius: '14px', padding: '18px 20px', border: '1px solid #e2e8f0', boxShadow: '0 1px 3px rgba(0,0,0,0.04)' }}>
          <span style={{ fontSize: '11px', color: '#64748b', fontWeight: 750, textTransform: 'uppercase', display: 'block', marginBottom: '4px' }}>
            Total Invoices Paid &amp; Settled
          </span>
          <div style={{ fontSize: '26px', fontWeight: 900, color: '#0284c7', marginBottom: '4px' }}>
            {formatInr(totalPaid)}
          </div>
          <span style={{ fontSize: '12px', color: '#64748b' }}>
            {invoices.length} Total Issued Invoices Synced with Admin
          </span>
        </div>
      </div>

      {payNotice && (
        <div style={{
          padding: '12px 16px',
          borderRadius: '10px',
          fontSize: '13px',
          fontWeight: 650,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          background: payNotice.type === 'error' ? '#fef2f2' : '#f0fdf4',
          color: payNotice.type === 'error' ? '#b91c1c' : '#15803d',
          border: `1px solid ${payNotice.type === 'error' ? '#fecaca' : '#bbf7d0'}`
        }}>
          <span>{payNotice.text}</span>
          <button
            type="button"
            onClick={() => setPayNotice(null)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', fontWeight: 800 }}
          >
            ✕
          </button>
        </div>
      )}

      {rentalSummary && (
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))',
          gap: '12px',
          background: '#ffffff',
          borderRadius: '14px',
          border: '1px solid #e2e8f0',
          padding: '14px 16px',
          boxShadow: '0 1px 3px rgba(0,0,0,0.04)'
        }}>
          <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '12px' }}>
            <div style={{ fontSize: '11px', fontWeight: 750, color: '#64748b', textTransform: 'uppercase' }}>
              Active Lease Plan
            </div>
            {rentalSummary.activeLease ? (
              <>
                <div style={{ fontSize: '14px', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>
                  {rentalSummary.activeLease.leaseNumber} · {rentalSummary.activeLease.dealType}
                </div>
                <div style={{ fontSize: '12px', color: '#475569', marginTop: '2px' }}>
                  {rentalSummary.activeLease.vehicleRegistration} · Term: {rentalSummary.activeLease.startDate || '—'} → {rentalSummary.activeLease.endDate || 'Open'}
                </div>
              </>
            ) : (
              <div style={{ fontSize: '12.5px', color: '#94a3b8', marginTop: '4px' }}>No active lease assigned</div>
            )}
          </div>

          {String(rentalSummary?.activeLease?.dealType || driver.deal?.type || '').toLowerCase().includes('revenue') ? (
            <div style={{ background: '#f5f3ff', border: '1px solid #ddd6fe', borderRadius: '10px', padding: '12px' }}>
              <div style={{ fontSize: '11px', fontWeight: 750, color: '#6d28d9', textTransform: 'uppercase' }}>
                Today&apos;s Rapido Earnings ({rentalSummary.rapidoSummary?.today?.tripCount || 0} trips)
              </div>
              <div style={{ fontSize: '15px', fontWeight: 850, color: '#4c1d95', marginTop: '4px' }}>
                ₹{Number(rentalSummary.rapidoSummary?.today?.grossEarnings || 0).toLocaleString('en-IN')} Gross
              </div>
              <div style={{ fontSize: '12px', color: '#5b21b6', marginTop: '2px' }}>
                Your {rentalSummary.rapidoSummary?.driverSharePercent || 75}%: <strong>₹{Number(rentalSummary.rapidoSummary?.today?.driverShare || 0).toLocaleString('en-IN')}</strong> · Sikhar {rentalSummary.rapidoSummary?.sikharSharePercent || 25}%: <strong>₹{Number(rentalSummary.rapidoSummary?.today?.sikharShare || 0).toLocaleString('en-IN')}</strong>
              </div>
            </div>
          ) : (
            <div style={{ background: rentalSummary.todayOnLeave ? '#fef2f2' : '#f0fdf4', border: `1px solid ${rentalSummary.todayOnLeave ? '#fecaca' : '#bbf7d0'}`, borderRadius: '10px', padding: '12px' }}>
              <div style={{ fontSize: '11px', fontWeight: 750, color: rentalSummary.todayOnLeave ? '#b91c1c' : '#15803d', textTransform: 'uppercase' }}>
                Fixed Lease Rate &amp; Leave Status
              </div>
              <div style={{ fontSize: '15px', fontWeight: 850, color: '#0f172a', marginTop: '4px' }}>
                ₹{Number(rentalSummary.activeLease?.rateAmount || rentalSummary.activeLease?.dailyRate || 0).toLocaleString('en-IN')} / day
              </div>
              <div style={{ fontSize: '12px', color: rentalSummary.todayOnLeave ? '#b91c1c' : '#166534', marginTop: '2px', fontWeight: 650 }}>
                {rentalSummary.todayOnLeave
                  ? 'On Approved Leave Today · No Rent Cut'
                  : `${(rentalSummary.approvedLeaveDates || []).length} Approved Leave Day(s)`}
              </div>
            </div>
          )}

          <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '10px', padding: '12px' }}>
            <div style={{ fontSize: '11px', fontWeight: 750, color: '#1d4ed8', textTransform: 'uppercase' }}>
              Today&apos;s Generated Invoices ({rentalSummary.todayDate})
            </div>
            <div style={{ fontSize: '15px', fontWeight: 850, color: '#1e3a8a', marginTop: '4px' }}>
              {rentalSummary.todayInvoices?.length || 0} Invoice{(rentalSummary.todayInvoices?.length || 0) === 1 ? '' : 's'} Generated Today
            </div>
            <div style={{ fontSize: '12px', color: '#1e40af', marginTop: '2px' }}>
              {rentalSummary.todayInvoices && rentalSummary.todayInvoices.length > 0
                ? rentalSummary.todayInvoices.map((i) => `${i.invoiceNumber} (${i.status})`).join(', ')
                : 'No invoice generated for today yet'}
            </div>
          </div>
        </div>
      )}

      {/* Invoices Table Card */}
      <div style={{
        background: '#ffffff',
        borderRadius: '14px',
        border: '1px solid #e2e8f0',
        padding: '18px 20px',
        boxShadow: '0 1px 3px rgba(0,0,0,0.04)'
      }}>
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
          marginBottom: '16px',
          paddingBottom: '12px',
          borderBottom: '1px solid #f1f5f9'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{ width: '36px', height: '36px', borderRadius: '8px', background: '#eff6ff', color: '#0284c7', display: 'grid', placeItems: 'center' }}>
              <Receipt size={18} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 850, color: '#0f172a' }}>
                Rental Invoices &amp; Official Receipts
              </h3>
              <span style={{ fontSize: '12px', color: '#64748b' }}>
                Live billing ledger synchronized with Sikhar Fleet Admin Console
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={loadLiveInvoices}
            style={{
              padding: '7px 12px',
              background: '#ffffff',
              border: '1px solid #cbd5e1',
              borderRadius: '8px',
              fontSize: '12px',
              fontWeight: 700,
              color: '#0f172a',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px'
            }}
          >
            <RefreshCw size={13} className={loadingInvoices || refreshing ? 'spinning-icon' : ''} />
            <span>{loadingInvoices ? 'Syncing...' : 'Sync Live Invoices'}</span>
          </button>
        </div>

        {/* Desktop Table View */}
        <div className="driver-invoices-desktop-table" style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px' }}>
            <thead>
              <tr style={{ borderBottom: '1.5px solid #e2e8f0', textAlign: 'left', color: '#64748b', fontSize: '11px', textTransform: 'uppercase' }}>
                <th style={{ padding: '10px 12px' }}>Invoice ID</th>
                <th style={{ padding: '10px 12px' }}>Billing Date</th>
                <th style={{ padding: '10px 12px' }}>Vehicle Plate</th>
                <th style={{ padding: '10px 12px' }}>Payable to Sikhar</th>
                <th style={{ padding: '10px 12px' }}>Status</th>
                <th style={{ padding: '10px 12px', textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((inv) => {
                const total = Number(inv.totalAmount || 0);
                const paid = Number(inv.amountPaid || 0);
                const due = Number(inv.balanceDue !== undefined ? inv.balanceDue : (total - paid));
                const isPaid = inv.status === 'Paid' || inv.status === 'Waived' || due <= 0;
                const isPartial = !isPaid && paid > 0;
                const chargeInfo = getInvoiceChargeInfo(inv);

                return (
                  <tr key={inv.id || inv.invoiceNumber} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '12px' }}>
                      <strong style={{ color: '#0f172a', fontFamily: 'monospace' }}>
                        {inv.invoiceNumber || inv.id}
                      </strong>
                      <div style={{ marginTop: '4px' }}>
                        <span style={{
                          display: 'inline-block',
                          padding: '2px 7px',
                          borderRadius: '999px',
                          fontSize: '10.5px',
                          fontWeight: 700,
                          background: chargeInfo.bg,
                          color: chargeInfo.color
                        }}>
                          {chargeInfo.shortLabel}
                        </span>
                      </div>
                      <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
                        {chargeInfo.detail}
                      </div>
                    </td>
                    <td style={{ padding: '12px', color: '#475569' }}>
                      {inv.invoiceDate || inv.dueDate || inv.date || '—'}
                    </td>
                    <td style={{ padding: '12px' }}>
                      <span style={{ background: '#f1f5f9', padding: '2px 8px', borderRadius: '4px', fontWeight: 700, fontFamily: 'monospace' }}>
                        {inv.vehicleRegistration || driver.vehicle?.registration || '—'}
                      </span>
                    </td>
                    <td style={{ padding: '12px' }}>
                      <strong style={{ color: '#0f172a', fontSize: '14px', display: 'block' }}>
                        {formatInr(total)}
                      </strong>
                      {inv.rapidoMeta?.grossEarnings > 0 && (
                        <span style={{ display: 'block', fontSize: '11px', color: '#475569', fontWeight: 600 }}>
                          Total Gross: {formatInr(inv.rapidoMeta.grossEarnings)}
                        </span>
                      )}
                      <span style={{ display: 'block', fontSize: '11px', color: '#64748b', fontWeight: 600 }}>
                        {inv.source === 'rapido-sharing' || inv.rapidoMeta ? 'As per Slab · No Extra GST' : 'GST Added'}
                      </span>
                      {isPartial && (
                        <span style={{ display: 'block', fontSize: '11px', color: '#ea580c', fontWeight: 650 }}>
                          Remaining Due: ₹{due.toLocaleString('en-IN')}
                        </span>
                      )}
                    </td>
                    <td style={{ padding: '12px' }}>
                      <span style={{
                        background: isPaid ? '#dcfce7' : isPartial ? '#ffedd5' : '#fee2e2',
                        color: isPaid ? '#15803d' : isPartial ? '#c2410c' : '#dc2626',
                        padding: '3px 9px',
                        borderRadius: '999px',
                        fontSize: '11px',
                        fontWeight: 750
                      }}>
                        {isPaid ? 'Paid & Settled' : isPartial ? `Partial (₹${paid})` : 'Pending Due'}
                      </span>
                    </td>
                    <td style={{ padding: '12px', textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        {!isPaid && due > 0 && (
                          <>
                            <button
                              type="button"
                              disabled={payingId === (inv.id || inv.invoiceNumber)}
                              onClick={() => handlePayFromWallet(inv)}
                              style={{
                                padding: '5px 10px',
                                background: '#2563eb',
                                color: '#ffffff',
                                border: 'none',
                                borderRadius: '6px',
                                fontSize: '11.5px',
                                fontWeight: 750,
                                cursor: 'pointer'
                              }}
                            >
                              Pay via Wallet
                            </button>
                            <button
                              type="button"
                              disabled={payingId === (inv.id || inv.invoiceNumber)}
                              onClick={() => { setRazorpayMode('UPI'); setRazorpayTarget(inv); }}
                              style={{
                                padding: '5px 10px',
                                background: '#072654',
                                color: '#ffffff',
                                border: 'none',
                                borderRadius: '6px',
                                fontSize: '11.5px',
                                fontWeight: 750,
                                cursor: 'pointer'
                              }}
                            >
                              Pay via Razorpay
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setSelectedInvoice(inv)}
                          style={{
                            padding: '5px 10px',
                            background: '#eff6ff',
                            color: '#1d4ed8',
                            border: '1px solid #bfdbfe',
                            borderRadius: '6px',
                            fontSize: '11.5px',
                            fontWeight: 750,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px'
                          }}
                        >
                          <Eye size={12} />
                          <span>View</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadInvoicePdf(inv)}
                          style={{
                            padding: '5px 10px',
                            background: '#f0fdf4',
                            color: '#15803d',
                            border: '1px solid #bbf7d0',
                            borderRadius: '6px',
                            fontSize: '11.5px',
                            fontWeight: 750,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px'
                          }}
                        >
                          <Download size={12} />
                          <span>Download</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {invoices.length === 0 && (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: '30px', color: '#94a3b8' }}>
                    No rental invoices found for this driver account.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Cards View (< 768px) */}
        <div className="driver-invoices-mobile-list">
          {invoices.map((inv) => {
            const total = Number(inv.totalAmount || 0);
            const paid = Number(inv.amountPaid || 0);
            const due = Number(inv.balanceDue !== undefined ? inv.balanceDue : (total - paid));
            const isPaid = inv.status === 'Paid' || inv.status === 'Waived' || due <= 0;
            const isPartial = !isPaid && paid > 0;
            const chargeInfo = getInvoiceChargeInfo(inv);

            return (
              <div
                key={inv.id || inv.invoiceNumber}
                style={{
                  border: '1px solid #e2e8f0',
                  borderRadius: '12px',
                  padding: '14px',
                  background: '#ffffff'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                  <strong style={{ fontSize: '14px', color: '#0f172a', fontFamily: 'monospace' }}>
                    {inv.invoiceNumber || inv.id}
                  </strong>
                  <span style={{
                    background: isPaid ? '#dcfce7' : isPartial ? '#ffedd5' : '#fee2e2',
                    color: isPaid ? '#15803d' : isPartial ? '#c2410c' : '#dc2626',
                    padding: '3px 9px',
                    borderRadius: '999px',
                    fontSize: '11px',
                    fontWeight: 750
                  }}>
                    {isPaid ? 'Paid' : isPartial ? 'Partial' : 'Pending Due'}
                  </span>
                </div>

                <div style={{ marginBottom: '8px' }}>
                  <span style={{
                    display: 'inline-block',
                    padding: '2px 8px',
                    borderRadius: '999px',
                    fontSize: '10.5px',
                    fontWeight: 700,
                    background: chargeInfo.bg,
                    color: chargeInfo.color
                  }}>
                    {chargeInfo.shortLabel}
                  </span>
                  <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '3px' }}>{chargeInfo.detail}</div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#64748b', marginBottom: '6px' }}>
                  <span>Date: {inv.invoiceDate || inv.dueDate || '—'}</span>
                  <span style={{ fontFamily: 'monospace', fontWeight: 700, color: '#0f172a' }}>
                    {inv.vehicleRegistration || driver.vehicle?.registration || '—'}
                  </span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '8px', borderTop: '1px solid #f1f5f9', marginBottom: '10px' }}>
                  <div>
                    <span style={{ fontSize: '12px', color: '#64748b', display: 'block' }}>Payable to Sikhar</span>
                    <span style={{ fontSize: '10.5px', color: '#64748b', fontWeight: 600 }}>
                      {inv.source === 'rapido-sharing' || inv.rapidoMeta ? 'As per Slab · No Extra GST' : 'GST Added'}
                    </span>
                  </div>
                  <strong style={{ fontSize: '16px', color: '#0f172a' }}>{formatInr(total)}</strong>
                </div>

                {due > 0 && !isPaid && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#dc2626', fontWeight: 700, marginBottom: '10px' }}>
                    <span>Balance Due:</span>
                    <span>{formatInr(due)}</span>
                  </div>
                )}

                {!isPaid && due > 0 && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '8px' }}>
                    <button
                      type="button"
                      disabled={payingId === (inv.id || inv.invoiceNumber)}
                      onClick={() => handlePayFromWallet(inv)}
                      style={{
                        width: '100%',
                        padding: '10px',
                        background: '#2563eb',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: '8px',
                        fontSize: '12.5px',
                        fontWeight: 750,
                        cursor: 'pointer'
                      }}
                    >
                      Pay via Wallet
                    </button>
                    <button
                      type="button"
                      disabled={payingId === (inv.id || inv.invoiceNumber)}
                      onClick={() => { setRazorpayMode('UPI'); setRazorpayTarget(inv); }}
                      style={{
                        width: '100%',
                        padding: '10px',
                        background: '#072654',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: '8px',
                        fontSize: '12.5px',
                        fontWeight: 750,
                        cursor: 'pointer'
                      }}
                    >
                      {payingId === (inv.id || inv.invoiceNumber) ? 'Processing...' : 'Pay via Razorpay'}
                    </button>
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setSelectedInvoice(inv)}
                    style={{
                      padding: '9px',
                      background: '#eff6ff',
                      color: '#1d4ed8',
                      border: '1px solid #bfdbfe',
                      borderRadius: '8px',
                      fontSize: '12.5px',
                      fontWeight: 750,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '5px'
                    }}
                  >
                    <Eye size={13} />
                    <span>View Invoice</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadInvoicePdf(inv)}
                    style={{
                      padding: '9px',
                      background: '#f0fdf4',
                      color: '#15803d',
                      border: '1px solid #bbf7d0',
                      borderRadius: '8px',
                      fontSize: '12.5px',
                      fontWeight: 750,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '5px'
                    }}
                  >
                    <Download size={13} />
                    <span>Download PDF</span>
                  </button>
                </div>
              </div>
            );
          })}

          {invoices.length === 0 && (
            <div style={{ textAlign: 'center', padding: '24px', color: '#94a3b8', background: '#f8fafc', borderRadius: '10px' }}>
              No rental invoices recorded for this account.
            </div>
          )}
        </div>
      </div>

      {/* Razorpay Demo Checkout Modal */}
      {razorpayTarget && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(15, 23, 42, 0.72)',
          backdropFilter: 'blur(4px)',
          display: 'grid',
          placeItems: 'center',
          zIndex: 2100,
          padding: '16px'
        }}>
          <div style={{
            background: '#ffffff',
            borderRadius: '14px',
            maxWidth: '420px',
            width: '100%',
            overflow: 'hidden',
            boxShadow: '0 24px 48px rgba(0, 0, 0, 0.35)',
            border: '1px solid #cbd5e1'
          }}>
            <div style={{ background: '#072654', color: '#ffffff', padding: '18px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontSize: '10.5px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#93c5fd' }}>
                  Razorpay Secure Checkout (Demo)
                </div>
                <div style={{ fontSize: '17px', fontWeight: 850, marginTop: '2px' }}>
                  Sikhar Fleet Private Limited
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRazorpayTarget(null)}
                style={{ background: 'none', border: 'none', color: '#cbd5e1', fontSize: '18px', cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>

            <div style={{ padding: '18px 20px' }}>
              <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '12px 14px', marginBottom: '14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#64748b' }}>
                  <span>Invoice</span>
                  <strong style={{ color: '#0f172a' }}>{razorpayTarget.invoiceNumber || razorpayTarget.id}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '15px', fontWeight: 850, color: '#0f172a', marginTop: '6px' }}>
                  <span>Payable Amount</span>
                  <span style={{ color: '#1d4ed8' }}>
                    {formatInr(
                      razorpayTarget.balanceDue !== undefined
                        ? razorpayTarget.balanceDue
                        : Number(razorpayTarget.totalAmount || 0) - Number(razorpayTarget.amountPaid || 0)
                    )}
                  </span>
                </div>
              </div>

              <div style={{ fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '8px' }}>
                Select Payment Method
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', marginBottom: '16px' }}>
                {['UPI', 'Card', 'NetBanking'].map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setRazorpayMode(mode)}
                    style={{
                      padding: '9px 6px',
                      borderRadius: '8px',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      border: razorpayMode === mode ? '2px solid #2563eb' : '1px solid #cbd5e1',
                      background: razorpayMode === mode ? '#eff6ff' : '#ffffff',
                      color: razorpayMode === mode ? '#1d4ed8' : '#475569'
                    }}
                  >
                    {mode}
                  </button>
                ))}
              </div>

              <div style={{ fontSize: '11px', color: '#64748b', marginBottom: '14px', background: '#fffbeb', border: '1px solid #fde68a', padding: '8px 10px', borderRadius: '7px' }}>
                Demo mode: Simulates instant Razorpay settlement to Sikhar Admin and clears pending dues from your wallet.
              </div>

              <button
                type="button"
                disabled={payingId === (razorpayTarget.id || razorpayTarget.invoiceNumber)}
                onClick={handleConfirmRazorpayDemo}
                style={{
                  width: '100%',
                  padding: '11px',
                  background: '#2563eb',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '8px',
                  fontSize: '13.5px',
                  fontWeight: 800,
                  cursor: 'pointer'
                }}
              >
                {payingId === (razorpayTarget.id || razorpayTarget.invoiceNumber)
                  ? 'Processing Razorpay Payment...'
                  : `Pay Now via Razorpay (${razorpayMode})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Official Admin-Style Invoice View & Download Modal */}
      {selectedInvoice && (() => {
        const total = Number(selectedInvoice.totalAmount || 0);
        const paid = Number(selectedInvoice.amountPaid || 0);
        const due = Number(selectedInvoice.balanceDue !== undefined ? selectedInvoice.balanceDue : Math.max(0, total - paid));
        const isPaid = selectedInvoice.status === 'Paid' || selectedInvoice.status === 'Waived' || due <= 0;

        return (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(15, 23, 42, 0.75)',
              backdropFilter: 'blur(4px)',
              display: 'grid',
              placeItems: 'center',
              zIndex: 2000,
              padding: '16px'
            }}
            onClick={() => setSelectedInvoice(null)}
          >
            <div
              style={{
                background: '#ffffff',
                borderRadius: '14px',
                maxWidth: '680px',
                width: '100%',
                maxHeight: '90vh',
                overflowY: 'auto',
                padding: '24px',
                boxShadow: '0 24px 48px rgba(0, 0, 0, 0.35)',
                border: '1px solid #cbd5e1'
              }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Executive Corporate Letterhead */}
              <div className="si-inv-banner" style={{ margin: '-24px -24px 20px -24px', borderRadius: '14px 14px 0 0' }}>
                <div style={{ position: 'relative', zIndex: 2 }}>
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      background: '#ffffff',
                      padding: '6px 12px',
                      borderRadius: '9px',
                      boxShadow: '0 4px 12px rgba(0, 0, 0, 0.18)',
                      marginBottom: '10px'
                    }}
                  >
                    <img
                      src={sikharLogo}
                      alt="Sikhar Fleet Logo"
                      style={{ height: '30px', width: 'auto', display: 'block', objectFit: 'contain' }}
                    />
                  </div>
                  <h2 className="si-inv-corp-name">
                    SIKHAR <span style={{ color: '#38bdf8' }}>FLEET</span> PRIVATE LIMITED
                  </h2>
                  <div className="si-inv-corp-meta">
                    CIN: U60200HR2026PTC099882 · GSTIN: 06AAACS8899F1ZU<br />
                    Central Operations Hub: Sector 44, Gurgaon, Haryana - 122003<br />
                    billing@sikharfleet.com · +91 124 498 7700
                  </div>
                </div>
                <div className="si-inv-meta-right">
                  <span className="si-inv-type-pill">RENTAL INVOICE</span>
                  <div className="si-inv-number">
                    {selectedInvoice.invoiceNumber || selectedInvoice.id}
                  </div>
                  <div className="si-inv-date-line">
                    Date: {selectedInvoice.invoiceDate || selectedInvoice.date || '—'}
                  </div>
                  <div className="si-inv-date-line" style={{ color: isPaid ? '#86efac' : '#fdba74', fontWeight: 700 }}>
                    Due: {selectedInvoice.dueDate || selectedInvoice.invoiceDate || '—'}
                  </div>
                </div>
              </div>

              {/* Billed To & Vehicle Info Grid */}
              <div className="si-inv-parties" style={{ marginBottom: '16px' }}>
                <div className="si-inv-party-card">
                  <div className="si-inv-party-kicker">Billed To (Lessee / Driver)</div>
                  <div className="si-inv-party-title">{selectedInvoice.driverName || selectedInvoice.customerName || driver.name}</div>
                  <div className="si-inv-kv-list">
                    <div className="si-inv-kv-row"><span>Mobile</span><strong>{selectedInvoice.driverPhone || driver.phone || '—'}</strong></div>
                    <div className="si-inv-kv-row"><span>Driver ID</span><strong>{selectedInvoice.driverId || driver.id || '—'}</strong></div>
                    <div className="si-inv-kv-row"><span>Hub</span><strong>{driver.address || 'Delhi NCR Hub'}</strong></div>
                  </div>
                </div>

                <div className="si-inv-party-card">
                  <div className="si-inv-party-kicker">Vehicle &amp; Lease Details</div>
                  <div className="si-inv-party-title" style={{ color: '#1d4ed8', fontFamily: 'monospace' }}>
                    {selectedInvoice.vehicleRegistration || driver.vehicle?.registration || '—'}
                  </div>
                  <div className="si-inv-kv-list">
                    <div className="si-inv-kv-row"><span>Model</span><strong>{selectedInvoice.vehicleModel || driver.vehicle?.model || 'Fleet Vehicle'}</strong></div>
                    <div className="si-inv-kv-row"><span>Agreement</span><strong>{selectedInvoice.leaseNumber || 'Commercial Lease'}</strong></div>
                    <div className="si-inv-kv-row"><span>Period</span><strong>{selectedInvoice.period || selectedInvoice.invoiceDate || 'Daily'}</strong></div>
                  </div>
                </div>
              </div>

              {/* Rapido Slab Breakdown inside Driver Modal */}
              {(selectedInvoice.source === 'rapido-sharing' || selectedInvoice.rapidoMeta) && (() => {
                const rm = selectedInvoice.rapidoMeta || {};
                const gross = Number(rm.grossEarnings || 0);
                const dShare = Number(rm.driverShare || 0);
                const sShare = Number(rm.sikharShare ?? total);
                const dPct = rm.driverSharePercent ?? (gross > 0 ? Math.round((dShare / gross) * 100) : 20);
                const sPct = rm.sikharSharePercent ?? (gross > 0 ? Math.round((sShare / gross) * 100) : 80);
                const slabLabel = rm.appliedSlab?.label || `Slab (${dPct}% / ${sPct}%)`;
                const tripCount = Number(rm.tripCount || 0);

                return (
                  <div className="si-inv-slab-box" style={{ marginBottom: '16px' }}>
                    <div className="si-inv-slab-head">
                      <span className="si-inv-slab-title">Rapido Slab Settlement</span>
                      <span className="si-inv-slab-pill">{slabLabel}{tripCount > 0 ? ` · ${tripCount} Trips` : ''}</span>
                    </div>
                    <div className="si-inv-slab-grid">
                      <div className="si-inv-slab-stat">
                        <div style={{ fontSize: '10px', fontWeight: 700, color: '#64748b' }}>TOTAL GROSS FARE</div>
                        <div style={{ fontSize: '16px', fontWeight: 850, color: '#0f172a', marginTop: '3px' }}>{formatInr(gross)}</div>
                      </div>
                      <div className="si-inv-slab-stat is-driver">
                        <div style={{ fontSize: '10px', fontWeight: 700, color: '#15803d' }}>DRIVER SHARE ({dPct}%)</div>
                        <div style={{ fontSize: '16px', fontWeight: 850, color: '#15803d', marginTop: '3px' }}>{formatInr(dShare)}</div>
                      </div>
                      <div className="si-inv-slab-stat is-sikhar">
                        <div style={{ fontSize: '10px', fontWeight: 700, color: '#1d4ed8' }}>PAYABLE TO SIKHAR ({sPct}%)</div>
                        <div style={{ fontSize: '16px', fontWeight: 850, color: '#1d4ed8', marginTop: '3px' }}>{formatInr(sShare)}</div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Line Item Table (Clean - No GST Breakdown) */}
              <div style={{ border: '1px solid #e2e8f0', borderRadius: '10px', overflow: 'hidden', marginBottom: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 14px', background: '#0f172a', fontSize: '11.5px', fontWeight: 750, color: '#ffffff' }}>
                  <span>Description</span>
                  <span>Payable to Sikhar (INR)</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', padding: '14px', fontSize: '13px', borderBottom: '1px solid #f1f5f9' }}>
                  {(() => {
                    const chargeInfo = getInvoiceChargeInfo(selectedInvoice);
                    return (
                      <div>
                        <strong>{chargeInfo.title}</strong>
                        <div style={{ fontSize: '11.5px', color: '#334155', marginTop: '2px', fontWeight: 600 }}>
                          {chargeInfo.detail}
                        </div>
                        <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
                          {selectedInvoice.notes || `${selectedInvoice.vehicleRegistration || driver.vehicle?.registration || ''} · ${selectedInvoice.period || selectedInvoice.invoiceDate || ''}`}
                        </div>
                      </div>
                    );
                  })()}
                  {(() => {
                    const isRap = selectedInvoice.source === 'rapido-sharing' || Boolean(selectedInvoice.rapidoMeta);
                    const gstPct = Number(selectedInvoice.gstPercent ?? 0);
                    const gstAmt = isRap
                      ? 0
                      : selectedInvoice.gstAmount !== undefined && selectedInvoice.gstAmount !== null
                        ? Number(selectedInvoice.gstAmount)
                        : (gstPct > 0 ? Math.round((total - total / (1 + gstPct / 100)) * 100) / 100 : 0);
                    const baseAmt = isRap
                      ? total
                      : selectedInvoice.baseAmount !== undefined && selectedInvoice.baseAmount !== null
                        ? Number(selectedInvoice.baseAmount)
                        : Math.round((total - gstAmt) * 100) / 100;
                    return (
                      <>
                        <div style={{ textAlign: 'right' }}>
                          <strong style={{ color: '#0f172a', display: 'block' }}>{formatInr(total)}</strong>
                          <span style={{ fontSize: '11px', color: '#64748b', fontWeight: 600 }}>
                            {isRap
                              ? 'As per Slab · No Extra GST'
                              : `Base ${formatInr(baseAmt)} + GST (${gstPct}%) ${formatInr(gstAmt)}`}
                          </span>
                        </div>
                      </>
                    );
                  })()}
                </div>
                {(() => {
                  const isRap = selectedInvoice.source === 'rapido-sharing' || Boolean(selectedInvoice.rapidoMeta);
                  const gstPct = Number(selectedInvoice.gstPercent ?? 0);
                  const gstAmt = isRap
                    ? 0
                    : selectedInvoice.gstAmount !== undefined && selectedInvoice.gstAmount !== null
                      ? Number(selectedInvoice.gstAmount)
                      : (gstPct > 0 ? Math.round((total - total / (1 + gstPct / 100)) * 100) / 100 : 0);
                  const baseAmt = isRap
                    ? total
                    : selectedInvoice.baseAmount !== undefined && selectedInvoice.baseAmount !== null
                      ? Number(selectedInvoice.baseAmount)
                      : Math.round((total - gstAmt) * 100) / 100;
                  return !isRap ? (
                    <>
                      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 14px', fontSize: '12.5px', color: '#334155', background: '#ffffff', borderBottom: '1px solid #f1f5f9' }}>
                        <span>Rental Price (Base)</span>
                        <strong>{formatInr(baseAmt)}</strong>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 14px', fontSize: '12.5px', color: '#334155', background: '#ffffff', borderBottom: '1px solid #f1f5f9' }}>
                        <span>GST ({gstPct}% Added)</span>
                        <strong>+ {formatInr(gstAmt)}</strong>
                      </div>
                    </>
                  ) : null;
                })()}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', padding: '11px 14px', fontSize: '14px', fontWeight: 850, background: '#f8fafc' }}>
                  <div>
                    <span>{t('totalPayableSikhar')}</span>
                    <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600 }}>
                      {selectedInvoice.source === 'rapido-sharing' || selectedInvoice.rapidoMeta ? 'As per Slab · No Extra GST' : 'Total (Incl. GST Added)'}
                    </div>
                  </div>
                  <span>{formatInr(total)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 14px', fontSize: '13px', fontWeight: 750, color: '#16a34a', background: '#f0fdf4' }}>
                  <span>{t('amountPaid')}</span>
                  <span>{formatInr(paid)}</span>
                </div>
                {due > 0 && !isPaid && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 14px', fontSize: '13px', fontWeight: 750, color: '#dc2626', background: '#fef2f2' }}>
                    <span>{t('balancePayable')}</span>
                    <span>{formatInr(due)}</span>
                  </div>
                )}
              </div>

              {/* Modal Actions */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                <span style={{
                  border: `1.5px solid ${isPaid ? '#16a34a' : '#dc2626'}`,
                  color: isPaid ? '#15803d' : '#dc2626',
                  padding: '5px 12px',
                  borderRadius: '6px',
                  fontSize: '11.5px',
                  fontWeight: 800
                }}>
                  {isPaid ? `PAID & SETTLED (${selectedInvoice.paymentMethod || 'Settled'})` : 'PAYABLE TO SIKHAR'}
                </span>

                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  {!isPaid && due > 0 && (
                    <>
                      <button
                        type="button"
                        disabled={payingId === (selectedInvoice.id || selectedInvoice.invoiceNumber)}
                        onClick={() => handlePayFromWallet(selectedInvoice)}
                        style={{
                          padding: '8px 14px',
                          background: '#2563eb',
                          color: '#ffffff',
                          border: 'none',
                          borderRadius: '8px',
                          fontSize: '12.5px',
                          fontWeight: 700,
                          cursor: 'pointer'
                        }}
                      >
                        Pay via Wallet
                      </button>
                      <button
                        type="button"
                        disabled={payingId === (selectedInvoice.id || selectedInvoice.invoiceNumber)}
                        onClick={() => { setRazorpayMode('UPI'); setRazorpayTarget(selectedInvoice); }}
                        style={{
                          padding: '8px 14px',
                          background: '#072654',
                          color: '#ffffff',
                          border: 'none',
                          borderRadius: '8px',
                          fontSize: '12.5px',
                          fontWeight: 700,
                          cursor: 'pointer'
                        }}
                      >
                        Pay via Razorpay
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedInvoice(null)}
                    style={{
                      padding: '8px 14px',
                      background: '#f8fafc',
                      color: '#334155',
                      border: '1px solid #cbd5e1',
                      borderRadius: '8px',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadInvoicePdf(selectedInvoice)}
                    style={{
                      padding: '8px 16px',
                      background: '#16a34a',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: '8px',
                      fontSize: '12.5px',
                      fontWeight: 750,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px'
                    }}
                  >
                    <Printer size={14} />
                    <span>Download / Print PDF</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
