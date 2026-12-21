import React, { useState, useEffect, useCallback } from 'react';
import {
  Receipt,
  ArrowLeft,
  Printer,
  CreditCard,
  CheckCircle2,
  AlertTriangle,
  ChevronRight,
  RefreshCw,
  FileText,
  Shield,
  Clock,
  Car,
  Users,
  Info,
  X
} from '../common/Icons';
import sikharLogo from '../../assets/image copy 4.png';
import {
  fetchInvoicesApi,
  payInvoiceWalletApi,
  payInvoiceDirectApi,
  waiveInvoiceApi
} from '../../services/api';
import AdminOptionSelect from '../common/AdminOptionSelect';
import { getInvoiceChargeInfo } from '../../utils/invoiceChargeLabel';

export default function InvoiceDetailPage({
  invoiceId,
  onBackToInvoices,
  onBackToDashboard,
  onNavigate
}) {
  const [loading, setLoading] = useState(true);
  const [invoice, setInvoice] = useState(null);
  const [toastMessage, setToastMessage] = useState(null);
  const [isProcessing, setIsProcessing] = useState(false);

  // Manual Direct Collect Modal/Form State
  const [showCollectForm, setShowCollectForm] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState('UPI');
  const [paymentRef, setPaymentRef] = useState('');
  const [collectAmount, setCollectAmount] = useState('');
  const [selectedReceipt, setSelectedReceipt] = useState(null);

  const activeId = invoiceId || localStorage.getItem('sikhar_selected_invoice_id');

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3800);
  };

  const loadInvoice = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetchInvoicesApi('all');
      if (res && res.invoices) {
        const found = res.invoices.find(inv => inv.id === activeId || inv.invoiceNumber === activeId);
        if (found) {
          setInvoice(found);
        } else if (res.invoices.length > 0) {
          // Fallback to first invoice if ID not found
          setInvoice(res.invoices[0]);
        }
      }
    } catch (err) {
      console.error('Failed to load invoice:', err);
    } finally {
      setLoading(false);
    }
  }, [activeId]);

  useEffect(() => {
    loadInvoice();
  }, [loadInvoice]);

  // Action: Pay from Driver Wallet
  const handlePayFromWallet = async () => {
    if (!invoice) return;
    try {
      setIsProcessing(true);
      const res = await payInvoiceWalletApi(invoice.id);
      showToast(`✅ ${res.message || 'Invoice paid from driver spendable wallet!'}`);
      loadInvoice();
    } catch (err) {
      alert(err.message || 'Failed to pay invoice from wallet.');
    } finally {
      setIsProcessing(false);
    }
  };

  // Action: Direct UPI / Cash Handover Collection (Supports Partial & Full)
  const handleDirectCollect = async (e) => {
    e.preventDefault();
    if (!invoice) return;
    const due = Number(invoice.balanceDue !== undefined ? invoice.balanceDue : (invoice.totalAmount - (invoice.amountPaid || 0)));
    const numericAmount = parseFloat(collectAmount) || due;
    if (!numericAmount || numericAmount <= 0) {
      alert('Please enter a valid collection amount greater than ₹0.');
      return;
    }
    if (numericAmount > due) {
      alert(`Collection amount (₹${numericAmount.toLocaleString('en-IN')}) cannot exceed outstanding balance due of ₹${due.toLocaleString('en-IN')}.`);
      return;
    }

    try {
      setIsProcessing(true);
      const ref = paymentRef || `${paymentMethod}-${Date.now().toString().slice(-6)}`;
      const res = await payInvoiceDirectApi(invoice.id, paymentMethod, ref, numericAmount);
      showToast(`✅ ${res.message || 'Payment successfully recorded!'}`);
      setShowCollectForm(false);
      setPaymentRef('');
      setCollectAmount('');
      loadInvoice();
    } catch (err) {
      alert(err.message || 'Failed to record payment.');
    } finally {
      setIsProcessing(false);
    }
  };

  // Action: Waive Invoice (Issue Credit Note)
  const handleWaiveInvoice = async () => {
    if (!invoice) return;
    const reason = prompt(
      `Waive invoice ${invoice.invoiceNumber}? Enter official business reason for waiver:`,
      'Vehicle breakdown / workshop maintenance downtime waiver'
    );
    if (!reason) return;
    try {
      setIsProcessing(true);
      const res = await waiveInvoiceApi(invoice.id, reason);
      showToast(`✅ ${res.message || 'Invoice waived and credit note issued.'}`);
      loadInvoice();
    } catch (err) {
      alert(err.message || 'Failed to waive invoice.');
    } finally {
      setIsProcessing(false);
    }
  };

  const isPaid = invoice?.status === 'Paid' && (invoice?.balanceDue === 0 || invoice?.balanceDue === undefined);
  const isWaived = invoice?.status === 'Waived';
  const isPartial = !isPaid && !isWaived && (invoice?.status === 'Partially Paid' || (invoice?.amountPaid > 0 && invoice?.balanceDue > 0));
  const isPending = !isPaid && !isWaived;

  return (
    <div className="terminal-content invoice-detail-page-stage">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="clean-toast-notification">
          <div className="clean-toast-content">
            <CheckCircle2 size={16} color="#10b981" />
            <span>{toastMessage}</span>
          </div>
          <button
            type="button"
            className="toast-dismiss-btn"
            onClick={() => setToastMessage(null)}
            title="Dismiss"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Top Header & Breadcrumb */}
      <div className="si-inv-page-header">
        <div>
          <div className="breadcrumb-nav">
            <span
              className="breadcrumb-link"
              onClick={() => onBackToDashboard && onBackToDashboard()}
            >
              Dashboard
            </span>
            <ChevronRight size={13} className="breadcrumb-sep" />
            <span
              className="breadcrumb-link"
              onClick={() => onBackToInvoices && onBackToInvoices()}
            >
              Rentals &amp; Collections
            </span>
            <ChevronRight size={13} className="breadcrumb-sep" />
            <span
              className="breadcrumb-link"
              onClick={() => onBackToInvoices && onBackToInvoices()}
            >
              Invoices
            </span>
            <ChevronRight size={13} className="breadcrumb-sep" />
            <span className="breadcrumb-active">
              Invoice {invoice?.invoiceNumber || activeId}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginTop: '6px' }}>
            <h1 className="executive-greeting" style={{ margin: 0 }}>
              Rental Invoice · {invoice?.invoiceNumber || 'INV-26-XXXX'}
            </h1>
            {invoice && (
              <span
                className={`status-pill ${isPaid ? 'good' : isWaived ? 'blue' : 'warn'}`}
                style={isPartial ? { background: '#fef3c7', color: '#b45309', border: '1px solid #fde68a' } : {}}
              >
                {isPaid ? '✓ Paid & Settled' : isWaived ? '— Waived (Credit Note)' : isPartial ? `⚡ Partially Paid (Due: ₹${invoice.balanceDue?.toLocaleString('en-IN')})` : '⏳ Payment Due'}
              </span>
            )}
          </div>
          <div className="executive-subline">
            Payable to Sikhar Fleet Private Limited · GST Added · SAC 996601
          </div>
        </div>

        <div className="si-inv-actions">
          <button
            type="button"
            className="btn secondary"
            onClick={() => onBackToInvoices ? onBackToInvoices() : (onNavigate && onNavigate('invoices'))}
          >
            <ArrowLeft size={15} />
            <span>Back to Invoices</span>
          </button>

          <button
            type="button"
            className="btn secondary"
            onClick={() => window.print()}
          >
            <Printer size={15} />
            <span>Print Invoice</span>
          </button>

          {isPending && (
            <button
              type="button"
              className="btn primary"
              onClick={handlePayFromWallet}
              disabled={isProcessing}
            >
              <CreditCard size={15} />
              <span>{isProcessing ? 'Processing...' : 'Pay from Spendable Wallet'}</span>
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="loading-state-box">
          <RefreshCw size={24} className="spin-icon" color="#1868f0" />
          <p>Loading invoice document...</p>
        </div>
      ) : !invoice ? (
        <div className="no-active-state-box">
          <AlertTriangle size={36} color="#ea580c" />
          <h3>Invoice Not Found</h3>
          <p>The requested invoice record could not be located in the fleet registry.</p>
          <button
            className="btn primary"
            onClick={() => onBackToInvoices ? onBackToInvoices() : (onNavigate && onNavigate('invoices'))}
          >
            Return to Invoices List
          </button>
        </div>
      ) : (
        /* Main Two-Column Layout */
        <div className="invoice-detail-split-stage">
          {/* LEFT COLUMN: Executive Printable Invoice Sheet */}
          <div className="invoice-paper-sheet-container">
            <div className="si-inv-sheet">
              {/* Executive Letterhead Banner */}
              <div className="si-inv-banner">
                <div style={{ position: 'relative', zIndex: 2 }}>
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      background: '#ffffff',
                      padding: '6px 14px',
                      borderRadius: '10px',
                      boxShadow: '0 4px 12px rgba(0, 0, 0, 0.18)',
                      marginBottom: '10px'
                    }}
                  >
                    <img
                      src={sikharLogo}
                      alt="Sikhar Fleet Logo"
                      style={{ height: '34px', width: 'auto', display: 'block', objectFit: 'contain' }}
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
                  <strong className="si-inv-number">{invoice.invoiceNumber}</strong>
                  <span className="si-inv-date-line">Invoice Date: {invoice.invoiceDate}</span>
                  <span
                    className="si-inv-date-line"
                    style={{ color: isPaid ? '#86efac' : '#fdba74', fontWeight: 700 }}
                  >
                    Due Date: {invoice.dueDate}
                  </span>
                </div>
              </div>

              <div className="si-inv-body">
                {/* Billed To / Asset Information Cards */}
                <div className="si-inv-parties">
                  <div className="si-inv-party-card">
                    <div className="si-inv-party-kicker">Billed To (Lessee / Driver)</div>
                    <div className="si-inv-party-title">{invoice.customerName}</div>
                    <div className="si-inv-kv-list">
                      <div className="si-inv-kv-row">
                        <span>Driver</span>
                        <strong>{invoice.driverName || invoice.customerName}</strong>
                      </div>
                      <div className="si-inv-kv-row">
                        <span>Mobile Phone</span>
                        <strong>{invoice.driverPhone || '—'}</strong>
                      </div>
                      <div className="si-inv-kv-row">
                        <span>Customer ID</span>
                        <strong>{invoice.customerId || 'CUST-26-CORP'}</strong>
                      </div>
                      <div className="si-inv-kv-row">
                        <span>Hub Location</span>
                        <strong>Gurgaon, Delhi NCR</strong>
                      </div>
                    </div>
                  </div>

                  <div className="si-inv-party-card">
                    <div className="si-inv-party-kicker">Vehicle &amp; Lease Details</div>
                    <div className="si-inv-party-title" style={{ fontFamily: 'ui-monospace, monospace', color: '#1d4ed8' }}>
                      {invoice.vehicleRegistration}
                    </div>
                    <div className="si-inv-kv-list">
                      <div className="si-inv-kv-row">
                        <span>Model</span>
                        <strong>{invoice.vehicleModel || 'Commercial Fleet'}</strong>
                      </div>
                      <div className="si-inv-kv-row">
                        <span>Billing Period</span>
                        <strong>{invoice.period}</strong>
                      </div>
                      {invoice.leaseNumber && (
                        <div className="si-inv-kv-row">
                          <span>Lease Agreement</span>
                          <span
                            style={{ color: '#2563eb', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline' }}
                            onClick={() => onNavigate && onNavigate('bookings')}
                            title="View Lease Agreement"
                          >
                            {invoice.leaseNumber}
                          </span>
                        </div>
                      )}
                      <div className="si-inv-kv-row">
                        <span>Settlement Terms</span>
                        <strong>Spendable Wallet / Razorpay UPI</strong>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Rapido Slab Settlement Breakdown (when Rapido Sharing invoice) */}
                {(invoice.source === 'rapido-sharing' || invoice.rapidoMeta) && (() => {
                  const rm = invoice.rapidoMeta || {};
                  const gross = Number(rm.grossEarnings || 0);
                  const dShare = Number(rm.driverShare || 0);
                  const sShare = Number(rm.sikharShare ?? invoice.totalAmount ?? 0);
                  const dPct = rm.driverSharePercent ?? (gross > 0 ? Math.round((dShare / gross) * 100) : 20);
                  const sPct = rm.sikharSharePercent ?? (gross > 0 ? Math.round((sShare / gross) * 100) : 80);
                  const slabLabel = rm.appliedSlab?.label || `Slab Split (${dPct}% / ${sPct}%)`;
                  const tripCount = Number(rm.tripCount || 0);

                  return (
                    <div className="si-inv-slab-box">
                      <div className="si-inv-slab-head">
                        <span className="si-inv-slab-title">
                          Rapido Sharing Slab Settlement Breakdown
                        </span>
                        <span className="si-inv-slab-pill">
                          {slabLabel}{tripCount > 0 ? ` · ${tripCount} Completed Trip${tripCount > 1 ? 's' : ''}` : ''}
                        </span>
                      </div>

                      <div className="si-inv-slab-grid">
                        <div className="si-inv-slab-stat">
                          <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
                            Total Gross Fare
                          </div>
                          <div style={{ fontSize: '18px', fontWeight: 850, color: '#0f172a', marginTop: '4px' }}>
                            ₹{gross.toLocaleString('en-IN')}
                          </div>
                          <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
                            100% Rapido Trip Collection
                          </div>
                        </div>

                        <div className="si-inv-slab-stat is-driver">
                          <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#15803d', textTransform: 'uppercase' }}>
                            Driver Share ({dPct}%)
                          </div>
                          <div style={{ fontSize: '18px', fontWeight: 850, color: '#15803d', marginTop: '4px' }}>
                            ₹{dShare.toLocaleString('en-IN')}
                          </div>
                          <div style={{ fontSize: '11px', color: '#166534', marginTop: '2px' }}>
                            Driver Earnings Retained as per Slab
                          </div>
                        </div>

                        <div className="si-inv-slab-stat is-sikhar">
                          <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#1d4ed8', textTransform: 'uppercase' }}>
                            Payable to Sikhar ({sPct}%)
                          </div>
                          <div style={{ fontSize: '18px', fontWeight: 850, color: '#1d4ed8', marginTop: '4px' }}>
                            ₹{sShare.toLocaleString('en-IN')}
                          </div>
                          <div style={{ fontSize: '11px', color: '#1e40af', marginTop: '2px', fontWeight: 600 }}>
                            Driver Pays Remaining to Sikhar
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Clean Line Items Table */}
                <div className="si-inv-table-wrap">
                  <table className="si-inv-table">
                    <thead>
                      <tr>
                        <th style={{ width: '48px' }}>#</th>
                        <th>Description of Commercial Supply</th>
                        <th style={{ width: '110px' }}>HSN / SAC</th>
                        <th style={{ textAlign: 'right', width: '175px' }}>Payable to Sikhar (₹)</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td style={{ fontWeight: 700, color: '#64748b' }}>1</td>
                        <td>
                          {(() => {
                            const info = getInvoiceChargeInfo(invoice);
                            return (
                              <>
                                <strong style={{ fontSize: '13.5px', color: '#0f172a' }}>{info.title}</strong>
                                <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '3px', fontWeight: 600 }}>
                                  {info.detail}
                                </div>
                                <div style={{ fontSize: '11px', color: '#64748b', marginTop: '3px' }}>
                                  {invoice.notes || `For ${invoice.vehicleModel} [${invoice.vehicleRegistration}] · ${invoice.period}`}
                                </div>
                              </>
                            );
                          })()}
                        </td>
                        <td style={{ fontFamily: 'ui-monospace, monospace', fontWeight: 600, color: '#475569' }}>
                          996601
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          {(() => {
                            const isRap = invoice.source === 'rapido-sharing' || Boolean(invoice.rapidoMeta);
                            const tot = Number(invoice.totalAmount || 0);
                            const gPct = Number(invoice.gstPercent ?? 0);
                            const gAmt = isRap
                              ? 0
                              : invoice.gstAmount !== undefined && invoice.gstAmount !== null
                                ? Number(invoice.gstAmount)
                                : (gPct > 0 ? Math.round((tot - tot / (1 + gPct / 100)) * 100) / 100 : 0);
                            const bAmt = isRap
                              ? tot
                              : invoice.baseAmount !== undefined && invoice.baseAmount !== null
                                ? Number(invoice.baseAmount)
                                : Math.round((tot - gAmt) * 100) / 100;
                            return (
                              <>
                                <strong style={{ fontSize: '15px', color: '#0f172a', display: 'block' }}>
                                  ₹{tot.toLocaleString('en-IN')}
                                </strong>
                                {isRap ? (
                                  <span style={{ fontSize: '11px', fontWeight: 600, color: '#64748b' }}>
                                    As per Slab · No Extra GST
                                  </span>
                                ) : (
                                  <span style={{ fontSize: '11px', fontWeight: 600, color: '#475569', display: 'block', marginTop: '2px' }}>
                                    Base ₹{bAmt.toLocaleString('en-IN')} + GST ({gPct}%) ₹{gAmt.toLocaleString('en-IN')}
                                  </span>
                                )}
                              </>
                            );
                          })()}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* Settlement Status & Totals Summary */}
                <div className="si-inv-summary-row">
                  <div
                    className={`si-inv-status-panel ${
                      isPaid ? 'paid' : isWaived ? 'waived' : isPartial ? 'partial' : 'due'
                    }`}
                  >
                    <div
                      style={{
                        fontSize: '13px',
                        fontWeight: 850,
                        letterSpacing: '0.04em',
                        textTransform: 'uppercase',
                        color: isPaid ? '#15803d' : isWaived ? '#6d28d9' : isPartial ? '#b45309' : '#c2410c'
                      }}
                    >
                      {isPaid
                        ? '✓ Paid & Settled'
                        : isWaived
                        ? 'Waived & Closed'
                        : isPartial
                        ? 'Partially Paid'
                        : 'Payment Payable to Sikhar'}
                    </div>
                    <div style={{ fontSize: '12px', color: '#475569', lineHeight: 1.5 }}>
                      {isPaid
                        ? `Settled via ${invoice.paymentMethod || 'Spendable Wallet'} · Ref: ${invoice.receiptReference || 'WTX-INV-AUTO'}`
                        : isWaived
                        ? 'Credit note issued by administrator.'
                        : isPartial
                        ? `₹${invoice.amountPaid?.toLocaleString('en-IN')} paid · Balance payable to Sikhar via Wallet or Razorpay.`
                        : `Payable by driver to Sikhar Fleet via Spendable Wallet or Razorpay · Due ${invoice.dueDate}.`}
                    </div>
                  </div>

                  <div className="si-inv-totals-card">
                    {(() => {
                      const isRap = invoice.source === 'rapido-sharing' || Boolean(invoice.rapidoMeta);
                      const totalAmt = Number(invoice.totalAmount || 0);
                      const gstPct = Number(invoice.gstPercent ?? 0);
                      const gstAmt = isRap
                        ? 0
                        : invoice.gstAmount !== undefined && invoice.gstAmount !== null
                          ? Number(invoice.gstAmount)
                          : (gstPct > 0 ? Math.round((totalAmt - totalAmt / (1 + gstPct / 100)) * 100) / 100 : 0);
                      const baseAmt = isRap
                        ? totalAmt
                        : invoice.baseAmount !== undefined && invoice.baseAmount !== null
                          ? Number(invoice.baseAmount)
                          : Math.round((totalAmt - gstAmt) * 100) / 100;
                      const paidAmt = Number(invoice.amountPaid || 0);
                      const remainingDue = isWaived
                        ? 0
                        : Math.max(0, Number(invoice.balanceDue !== undefined ? invoice.balanceDue : totalAmt - paidAmt));
                      return (
                        <>
                          {!isRap && (
                            <>
                              <div className="si-inv-total-line">
                                <span>Rental Price (Base)</span>
                                <strong>₹{baseAmt.toLocaleString('en-IN')}</strong>
                              </div>
                              <div className="si-inv-total-line">
                                <span>GST ({gstPct}% Added)</span>
                                <strong>+ ₹{gstAmt.toLocaleString('en-IN')}</strong>
                              </div>
                            </>
                          )}
                          <div className="si-inv-total-line">
                            <div>
                              <span style={{ fontWeight: 750, color: '#0f172a' }}>Total Payable to Sikhar</span>
                              <div style={{ fontSize: '11px', fontWeight: 600, color: '#64748b' }}>
                                {isRap ? 'As per Slab · No Extra GST' : 'Total (Incl. GST Added)'}
                              </div>
                            </div>
                            <strong style={{ fontSize: '15px', color: '#0f172a' }}>
                              ₹{totalAmt.toLocaleString('en-IN')}
                            </strong>
                          </div>

                          <div className="si-inv-total-line">
                            <span>Amount Paid</span>
                            <strong style={{ color: '#047857' }}>
                              ₹{paidAmt.toLocaleString('en-IN')}
                            </strong>
                          </div>

                          <div className="si-inv-total-line is-grand">
                            {isPaid ? (
                              <>
                                <div>
                                  <span style={{ color: '#047857' }}>Total Paid &amp; Settled</span>
                                  <div style={{ fontSize: '11px', fontWeight: 600, color: '#64748b' }}>
                                    Balance Due: ₹0
                                  </div>
                                </div>
                                <strong style={{ color: '#047857', fontSize: '16px' }}>
                                  ₹{(paidAmt || totalAmt).toLocaleString('en-IN')}
                                </strong>
                              </>
                            ) : isWaived ? (
                              <>
                                <span style={{ color: '#6d28d9' }}>Waived (Credit Note)</span>
                                <strong style={{ color: '#6d28d9', fontSize: '16px' }}>₹0</strong>
                              </>
                            ) : (
                              <>
                                <span>Balance Payable to Sikhar</span>
                                <strong style={{ color: '#ea580c', fontSize: '16px' }}>
                                  ₹{remainingDue.toLocaleString('en-IN')}
                                </strong>
                              </>
                            )}
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </div>

              {/* Official Payment Receipts & Part Vouchers Table */}
              {invoice.paymentHistory && invoice.paymentHistory.length > 0 && (
                <div style={{ marginTop: '24px', borderTop: '2px dashed #cbd5e1', paddingTop: '16px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <h4 style={{ margin: 0, fontSize: '13px', fontWeight: 800, color: '#0f172a', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      🧾 Official Collection Receipts &amp; Vouchers ({invoice.paymentHistory.length})
                    </h4>
                    <span style={{ fontSize: '11px', color: '#64748b' }}>
                      Audit-verified payment credits
                    </span>
                  </div>

                  <table className="tax-invoice-items-table" style={{ marginTop: '4px', fontSize: '11.5px' }}>
                    <thead>
                      <tr style={{ background: '#f1f5f9' }}>
                        <th style={{ color: '#475569', background: '#f1f5f9' }}>Receipt #</th>
                        <th style={{ color: '#475569', background: '#f1f5f9' }}>Date &amp; Time</th>
                        <th style={{ color: '#475569', background: '#f1f5f9' }}>Payment Mode</th>
                        <th style={{ color: '#475569', background: '#f1f5f9' }}>Amount Collected</th>
                        <th style={{ color: '#475569', background: '#f1f5f9' }}>Remaining Due</th>
                        <th style={{ textAlign: 'right', color: '#475569', background: '#f1f5f9' }}>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {invoice.paymentHistory.map((pmt, pIdx) => (
                        <tr key={pIdx}>
                          <td><strong className="font-mono" style={{ color: '#0284c7' }}>{pmt.receiptNumber}</strong></td>
                          <td>{new Date(pmt.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</td>
                          <td>{pmt.paymentMethod} {pmt.reference ? `(${pmt.reference})` : ''}</td>
                          <td><strong style={{ color: '#047857' }}>₹{Number(pmt.amount).toLocaleString('en-IN')}</strong></td>
                          <td><strong style={{ color: pmt.balanceRemaining > 0 ? '#ea580c' : '#047857' }}>₹{Number(pmt.balanceRemaining || 0).toLocaleString('en-IN')}</strong></td>
                          <td style={{ textAlign: 'right' }}>
                            <button
                              type="button"
                              className="receipt-print-btn"
                              onClick={() => setSelectedReceipt(pmt)}
                              title="View & Print official payment receipt voucher"
                            >
                              <Printer size={12} />
                              <span>Print Slip</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Signatory Footer */}
              <div className="si-inv-footer">
                <p style={{ margin: '0 0 4px 0' }}>
                  <strong>SAC Code 996601:</strong> Passenger Vehicle Rental &amp; Fleet Operations · Payable to Sikhar Fleet Private Limited (GST Added).
                </p>
                <span>Authorized Signatory for Sikhar Fleet Private Limited · Computer Generated Invoice</span>
              </div>
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: Operational Management & Audit Cards */}
          <div className="invoice-audit-sidebar-column">
            {/* Quick Actions Card */}
            {isPending && (
              <div className="audit-panel-card">
                <div className="audit-card-header">
                  <CreditCard size={16} color="#1868f0" />
                  <h4>Settle / Collect Payment</h4>
                </div>

                <div className="audit-card-body">
                  <div className="outstanding-balance-hero">
                    <span className="balance-label">PAYABLE TO SIKHAR (DUE)</span>
                    <div className="balance-val">₹{invoice.balanceDue?.toLocaleString('en-IN')}</div>
                  </div>

                  <div className="action-buttons-stack">
                    <button
                      className="btn primary"
                      style={{ width: '100%', justifyContent: 'center' }}
                      onClick={handlePayFromWallet}
                      disabled={isProcessing}
                    >
                      <CreditCard size={15} />
                      <span>Pay from Spendable Wallet</span>
                    </button>

                    <button
                      className="btn secondary"
                      style={{ width: '100%', justifyContent: 'center' }}
                      onClick={() => {
                        const next = !showCollectForm;
                        setShowCollectForm(next);
                        if (next) {
                          const due = Number(invoice.balanceDue !== undefined ? invoice.balanceDue : (invoice.totalAmount - (invoice.amountPaid || 0)));
                          setCollectAmount(String(due));
                          setPaymentRef(`UTR-${Date.now().toString().slice(-6)}`);
                        }
                      }}
                    >
                      <span>Collect via UPI / Cash (Full / Partial)</span>
                    </button>

                    <button
                      className="btn-action-pill ghost-waive"
                      style={{ width: '100%', justifyContent: 'center', padding: '10px' }}
                      onClick={handleWaiveInvoice}
                      disabled={isProcessing}
                    >
                      <span>Waive Invoice (Issue Credit Note)</span>
                    </button>
                  </div>

                  {/* Inline UPI/Cash Collect Form with Custom / Partial Amount */}
                  {showCollectForm && (() => {
                    const currentDue = Number(invoice.balanceDue !== undefined ? invoice.balanceDue : (invoice.totalAmount - (invoice.amountPaid || 0)));
                    const numericAmount = parseFloat(collectAmount) || 0;
                    const remainingAfter = Math.max(0, Math.round((currentDue - numericAmount) * 100) / 100);
                    const isInvalidAmount = !numericAmount || numericAmount <= 0 || numericAmount > currentDue;

                    return (
                      <form onSubmit={handleDirectCollect} className="inline-collect-form-box">
                        <div className="form-field-group">
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                            <label className="input-label" style={{ margin: 0, fontWeight: 700 }}>Amount to Collect (₹) *</label>
                            <span style={{ fontSize: '10.5px', color: '#64748b' }}>Due: ₹{currentDue.toLocaleString('en-IN')}</span>
                          </div>
                          <div className="collect-amount-input-wrap">
                            <span className="collect-amount-prefix">₹</span>
                            <input
                              type="number"
                              min="1"
                              max={currentDue}
                              step="1"
                              className="styled-input-text collect-amount-input"
                              placeholder={`e.g. ${Math.min(500, currentDue)}`}
                              value={collectAmount}
                              onChange={(e) => setCollectAmount(e.target.value)}
                              required
                            />
                          </div>

                          <div className="collect-quick-buttons">
                            <button
                              type="button"
                              className={`collect-chip-btn ${numericAmount === currentDue ? 'active' : ''}`}
                              onClick={() => setCollectAmount(String(currentDue))}
                            >
                              Full: ₹{currentDue.toLocaleString('en-IN')}
                            </button>
                            {currentDue >= 200 && (
                              <button
                                type="button"
                                className={`collect-chip-btn ${numericAmount === Math.round(currentDue / 2) ? 'active' : ''}`}
                                onClick={() => setCollectAmount(String(Math.round(currentDue / 2)))}
                              >
                                Half: ₹{Math.round(currentDue / 2).toLocaleString('en-IN')}
                              </button>
                            )}
                            {currentDue > 500 && numericAmount !== 500 && (
                              <button
                                type="button"
                                className={`collect-chip-btn ${numericAmount === 500 ? 'active' : ''}`}
                                onClick={() => setCollectAmount('500')}
                              >
                                ₹500 Part
                              </button>
                            )}
                          </div>

                          <div className="collect-calculation-card">
                            <div className="calc-stat-row">
                              <span>💵 Collecting:</span>
                              <strong style={{ color: '#047857' }}>₹{(numericAmount || 0).toLocaleString('en-IN')}</strong>
                            </div>
                            <div className="calc-stat-row">
                              <span>⏳ Remaining Due:</span>
                              <strong style={{ color: remainingAfter > 0 ? '#ea580c' : '#047857' }}>₹{remainingAfter.toLocaleString('en-IN')}</strong>
                            </div>
                          </div>
                        </div>

                        <div className="form-field-group">
                          <label className="input-label">Payment Channel</label>
                          <AdminOptionSelect
                            group="payment_method"
                            className="styled-input-select"
                            value={paymentMethod}
                            onChange={(e) => setPaymentMethod(e.target.value)}
                          >
                            <option value="UPI">UPI (Google Pay / PhonePe / Paytm)</option>
                            <option value="Cash">Cash Handover at Fleet Yard</option>
                            <option value="Bank Transfer">Bank Transfer (NEFT / IMPS)</option>
                            <option value="POS Card">POS Card Terminal</option>
                          </AdminOptionSelect>
                        </div>

                        <div className="form-field-group">
                          <label className="input-label">Transaction Ref / UTR *</label>
                          <input
                            type="text"
                            className="styled-input-text font-mono"
                            placeholder="e.g. UTR-98218731"
                            value={paymentRef}
                            onChange={(e) => setPaymentRef(e.target.value)}
                            required
                          />
                        </div>

                        <button
                          type="submit"
                          className="btn primary"
                          style={{ width: '100%', marginTop: '6px' }}
                          disabled={isProcessing || isInvalidAmount}
                        >
                          {isProcessing ? 'Recording...' : `Confirm Collection of ₹${(numericAmount || 0).toLocaleString('en-IN')}`}
                        </button>
                      </form>
                    );
                  })()}
                </div>
              </div>
            )}

            {/* Audit & Transaction Trail Card */}
            <div className="audit-panel-card">
              <div className="audit-card-header">
                <FileText size={16} color="#047857" />
                <h4>Financial Audit &amp; Ledger Trail</h4>
              </div>

              <div className="audit-card-body">
                <div className="audit-trail-timeline">
                  <div className="timeline-node">
                    <div className="node-dot green"></div>
                    <div className="node-content">
                      <div className="node-title">Invoice Generated · Payable to Sikhar</div>
                      <div className="node-sub">SAC Code 996601 · GST Added</div>
                      <span className="node-time">{invoice.invoiceDate}</span>
                    </div>
                  </div>

                  {/* Render all partial payments recorded in paymentHistory */}
                  {Array.isArray(invoice.paymentHistory) && invoice.paymentHistory.map((pmt, pIdx) => (
                    <div key={pIdx} className="timeline-node">
                      <div className="node-dot blue"></div>
                      <div className="node-content">
                        <div className="node-title">Payment Collected · ₹{Number(pmt.amount).toLocaleString('en-IN')}</div>
                        <div className="node-sub">Channel: {pmt.paymentMethod} {pmt.reference ? `(${pmt.reference})` : ''}</div>
                        <div className="node-sub font-mono" style={{ color: '#0284c7' }}>Receipt: {pmt.receiptNumber}</div>
                        <span className="node-time">
                          {new Date(pmt.date).toLocaleString('en-IN')} · Remaining Due: ₹{Number(pmt.balanceRemaining || 0).toLocaleString('en-IN')}
                        </span>
                      </div>
                    </div>
                  ))}

                  {isPaid ? (
                    <div className="timeline-node">
                      <div className="node-dot green"></div>
                      <div className="node-content">
                        <div className="node-title">Invoice Fully Paid &amp; Settled</div>
                        <div className="node-sub">Channel: {invoice.paymentMethod || 'Driver Spendable Wallet'}</div>
                        <div className="node-sub font-mono">Ref: {invoice.receiptReference || 'WTX-INV-AUTO'}</div>
                        <span className="node-time">{invoice.paidDate || invoice.invoiceDate}</span>
                      </div>
                    </div>
                  ) : isWaived ? (
                    <div className="timeline-node">
                      <div className="node-dot purple"></div>
                      <div className="node-content">
                        <div className="node-title">Invoice Waived / Credit Note Posted</div>
                        <div className="node-sub">Reason: {invoice.waiverReason || 'Administrative Concession'}</div>
                        <span className="node-time">Balance reduced to ₹0</span>
                      </div>
                    </div>
                  ) : (
                    <div className="timeline-node">
                      <div className="node-dot orange"></div>
                      <div className="node-content">
                        <div className="node-title">Awaiting Payment Collection</div>
                        <div className="node-sub">Payment due by {invoice.dueDate} · Outstanding: ₹{invoice.balanceDue?.toLocaleString('en-IN')}</div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* Official Payment Receipt Slip Modal */}
      {selectedReceipt && invoice && (
        <div className="receipt-slip-modal-backdrop" onClick={() => setSelectedReceipt(null)}>
          <div className="receipt-slip-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="receipt-slip-paper" id="printable-receipt-slip">
              {/* Header */}
              <div className="receipt-slip-header">
                <div>
                  <div className="receipt-slip-title">Sikhar Fleet Private Limited</div>
                  <div className="receipt-slip-sub">Official Commercial Passenger Vehicle Rental Receipt · SAC 996601</div>
                  <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
                    GSTIN: 07AAACS1234F1Z8 · Corporate Fleet Operations
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span className="font-mono" style={{ fontSize: '13px', fontWeight: 800, color: '#0284c7' }}>
                    {selectedReceipt.receiptNumber}
                  </span>
                  <div style={{ fontSize: '11px', color: '#64748b' }}>
                    Date: {new Date(selectedReceipt.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                  </div>
                </div>
              </div>

              {/* Customer & Asset Details Grid */}
              <div className="receipt-slip-meta-grid">
                <div>
                  <span style={{ color: '#64748b', fontSize: '11px' }}>Received From (Driver / Customer):</span>
                  <div style={{ fontWeight: 700, marginTop: '2px' }}>{invoice.customerName}</div>
                  <div style={{ color: '#475569', fontSize: '11.5px' }}>📱 {invoice.driverPhone}</div>
                </div>
                <div>
                  <span style={{ color: '#64748b', fontSize: '11px' }}>Vehicle Asset Allocated:</span>
                  <div style={{ fontWeight: 700, marginTop: '2px' }}>{invoice.vehicleRegistration}</div>
                  <div style={{ color: '#475569', fontSize: '11.5px' }}>{invoice.vehicleModel}</div>
                </div>
                <div>
                  <span style={{ color: '#64748b', fontSize: '11px' }}>Parent Invoice Reference:</span>
                  <div className="font-mono" style={{ fontWeight: 700, marginTop: '2px' }}>{invoice.invoiceNumber}</div>
                  <div style={{ color: '#64748b', fontSize: '11px' }}>Billing Period: {invoice.period}</div>
                </div>
                <div>
                  <span style={{ color: '#64748b', fontSize: '11px' }}>Payment Mode &amp; UTR:</span>
                  <div style={{ fontWeight: 700, marginTop: '2px' }}>{selectedReceipt.paymentMethod}</div>
                  <div className="font-mono" style={{ color: '#0284c7', fontSize: '11px' }}>Ref: {selectedReceipt.reference || 'DIRECT-CASH'}</div>
                </div>
              </div>

              {/* Amount Received Hero */}
              <div className="receipt-slip-amount-hero">
                <span className="hero-label">Amount Collected &amp; Credited</span>
                <div className="hero-val">₹{Number(selectedReceipt.amount).toLocaleString('en-IN')}.00</div>
                <div style={{ fontSize: '11px', color: '#065f46', marginTop: '2px' }}>
                  Amount Credited towards Daily Commercial Vehicle Rent
                </div>
              </div>

              {/* Balance Status Strip */}
              <div className="receipt-slip-balance-strip">
                <div>
                  <span style={{ fontSize: '11px', display: 'block', color: '#7c2d12' }}>Total Invoice Amount:</span>
                  <strong>₹{invoice.totalAmount?.toLocaleString('en-IN')}</strong>
                </div>
                <div style={{ textAlign: 'center' }}>
                  <span style={{ fontSize: '11px', display: 'block', color: '#7c2d12' }}>Total Paid to Date:</span>
                  <strong style={{ color: '#047857' }}>₹{invoice.amountPaid?.toLocaleString('en-IN')}</strong>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span style={{ fontSize: '11px', display: 'block', color: '#7c2d12' }}>Remaining Balance Due:</span>
                  <strong style={{ color: selectedReceipt.balanceRemaining > 0 ? '#ea580c' : '#047857', fontSize: '14px' }}>
                    ₹{Number(selectedReceipt.balanceRemaining || 0).toLocaleString('en-IN')}
                  </strong>
                </div>
              </div>

              {/* Signatures & Seal */}
              <div className="receipt-slip-signatures">
                <div>
                  <div>Payment Processed By: {selectedReceipt.collectedBy || 'Finance Desk'}</div>
                  <div style={{ fontSize: '10px', color: '#94a3b8' }}>System Generated Receipt Voucher · Valid without Physical Signature</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontWeight: 700, color: '#0f172a' }}>For Sikhar Fleet Pvt Ltd</div>
                  <div style={{ fontSize: '10px', color: '#047857', fontWeight: 600 }}>✓ Verified Authorized Voucher</div>
                </div>
              </div>
            </div>

            {/* Modal Actions */}
            <div className="clean-modal-footer" style={{ padding: '14px 24px' }}>
              <button type="button" className="btn secondary" onClick={() => setSelectedReceipt(null)}>
                Close
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={() => {
                  const printContent = document.getElementById('printable-receipt-slip');
                  if (printContent) {
                    const win = window.open('', '', 'height=650,width=800');
                    win.document.write('<html><head><title>Payment Receipt Voucher</title>');
                    win.document.write('<style>body{font-family:sans-serif;padding:30px;color:#0f172a;} .receipt-slip-header{display:flex;justify-content:space-between;border-bottom:2px solid #0f172a;padding-bottom:12px;margin-bottom:14px;} .receipt-slip-meta-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;padding:12px;background:#f8fafc;border:1px solid #e2e8f0;margin-bottom:14px;} .receipt-slip-amount-hero{border:2px solid #047857;background:#ecfdf5;padding:16px;text-align:center;margin-bottom:14px;} .hero-val{font-size:28px;font-weight:bold;color:#047857;} .receipt-slip-balance-strip{display:flex;justify-content:space-between;padding:12px;border:1px solid #fed7aa;background:#fff7ed;margin-bottom:14px;} .receipt-slip-signatures{display:flex;justify-content:space-between;margin-top:24px;border-top:1px dashed #cbd5e1;padding-top:16px;font-size:11px;}</style>');
                    win.document.write('</head><body>');
                    win.document.write(printContent.innerHTML);
                    win.document.write('</body></html>');
                    win.document.close();
                    win.focus();
                    win.print();
                    win.close();
                  }
                }}
              >
                <Printer size={14} />
                <span>Print Receipt Slip</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
