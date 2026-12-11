import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  CreditCard,
  Lock,
  CheckCircle2,
  Clock,
  RefreshCw,
  Receipt,
  Shield,
  Phone,
  AlertTriangle
} from '../common/Icons';
import {
  fetchDriverInvoicesApi,
  payInvoiceRazorpayDemoApi
} from '../../services/api';

const cleanText = (value = '') => String(value)
  .replaceAll('â‚¹', '₹')
  .replaceAll('âˆ’', '−')
  .replaceAll('Â·', '·')
  .replaceAll('â€¢', '•');

const formatMoney = (value) => `₹${Number(value || 0).toLocaleString('en-IN')}`;

export default function DriverWalletView({ driverUser, onRefresh, refreshing }) {
  const driver = driverUser || {};
  const wallet = driver.wallet || {};
  const vehicle = driver.vehicle || {};
  const deal = driver.deal || {};
  const [activeFilter, setActiveFilter] = useState('all');
  const [liveInvoices, setLiveInvoices] = useState([]);
  const [razorpayTarget, setRazorpayTarget] = useState(null);
  const [razorpayMode, setRazorpayMode] = useState('UPI');
  const [payingId, setPayingId] = useState(null);
  const [payNotice, setPayNotice] = useState(null);

  const loadPendingInvoices = useCallback(async () => {
    if (!driver.id && !driver.phone) return;
    try {
      const list = await fetchDriverInvoicesApi(driver.id, driver.phone);
      setLiveInvoices(Array.isArray(list) ? list : []);
    } catch (err) {
      console.warn('Could not load driver invoices in wallet:', err);
    }
  }, [driver.id, driver.phone]);

  useEffect(() => {
    loadPendingInvoices();
  }, [loadPendingInvoices]);

  const pendingInvoices = useMemo(
    () => liveInvoices.filter((inv) => {
      const total = Number(inv.totalAmount || 0);
      const paid = Number(inv.amountPaid || 0);
      const due = Number(inv.balanceDue !== undefined ? inv.balanceDue : Math.max(0, total - paid));
      return inv.status !== 'Paid' && inv.status !== 'Waived' && due > 0;
    }),
    [liveInvoices]
  );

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
      await loadPendingInvoices();
      if (onRefresh) await onRefresh();
    } catch (err) {
      setPayNotice({
        type: 'error',
        text: err.message || 'Razorpay payment failed.'
      });
    } finally {
      setPayingId(null);
    }
  };

  // Merge and deduplicate transactions by id (and drop zero-rupee onboarding noise if real transactions exist)
  const rawTransactions = useMemo(() => {
    const combined = [
      ...(Array.isArray(wallet.transactionHistory) ? wallet.transactionHistory : []),
      ...(Array.isArray(wallet.recentTransactions) ? wallet.recentTransactions : [])
    ];
    const seen = new Set();
    const deduped = [];
    for (const tx of combined) {
      if (!tx) continue;
      const key = tx.id || `${tx.date}|${tx.type}|${tx.amount}`;
      if (seen.has(key)) continue;
      seen.add(key);
      deduped.push(tx);
    }
    const nonOnboarding = deduped.filter((tx) => {
      const isOnboarding = String(tx.type || '').toLowerCase() === 'account created';
      const amtNum = Number(String(tx.amount || '').replace(/[^0-9.-]/g, '')) || 0;
      return !(isOnboarding && amtNum === 0);
    });
    return nonOnboarding.length > 0 ? nonOnboarding : deduped;
  }, [wallet.transactionHistory, wallet.recentTransactions]);

  const filteredTransactions = useMemo(() => {
    return rawTransactions.filter((tx) => {
      const amt = cleanText(tx.amount);
      if (activeFilter === 'credits') return amt.startsWith('+') || String(tx.category || '').toLowerCase() === 'credit';
      if (activeFilter === 'debits') return amt.startsWith('-') || String(tx.category || '').toLowerCase() === 'debit';
      return true;
    });
  }, [rawTransactions, activeFilter]);

  const spendableBalance = Number(wallet.spendableBalance || 0);
  const postedBalance = Number(wallet.postedBalance ?? spendableBalance);
  const activeHolds = Number(wallet.activeHolds || 0);
  const lowThreshold = Number(wallet.lowBalanceThreshold || 500);
  const pendingLeases = Array.isArray(wallet.pendingLeases) ? wallet.pendingLeases : [];
  const totalPendingInvoiceDue = pendingInvoices.reduce((s, inv) => {
    const due = Number(inv.balanceDue !== undefined ? inv.balanceDue : Math.max(0, Number(inv.totalAmount || 0) - Number(inv.amountPaid || 0)));
    return s + due;
  }, 0);
  const totalPendingLeaseDue = Math.max(Number(wallet.pendingLeaseDues || wallet.outstandingDues || 0), totalPendingInvoiceDue);
  const escrowHeld = Number(wallet.escrowHeld || 0);
  const pendingDepositDues = Number(wallet.pendingDepositDues || 0);
  const isHealthy = totalPendingLeaseDue <= 0 && pendingDepositDues <= 0 && spendableBalance >= lowThreshold;
  const isPostedHealthy = postedBalance >= lowThreshold;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {/* Header */}
      <div
        style={{
          background: '#ffffff',
          borderRadius: '14px',
          border: '1px solid #e2e8f0',
          padding: '18px 20px',
          boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px'
        }}
      >
        <div>
          <div style={{ fontSize: '11px', fontWeight: 750, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            Driver Finance &amp; Billing
          </div>
          <h2 style={{ margin: '2px 0 0', fontSize: '20px', fontWeight: 850, color: '#0f172a' }}>
            Smart Wallet &amp; Ledger
          </h2>
          <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: '#64748b' }}>
            Live spendable balance, escrow status, and your wallet transactions
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '8px 14px',
            borderRadius: '8px',
            border: '1px solid #cbd5e1',
            background: '#f8fafc',
            color: '#0f172a',
            fontSize: '12.5px',
            fontWeight: 700,
            cursor: 'pointer'
          }}
        >
          <RefreshCw size={14} className={refreshing ? 'spinning-icon' : ''} />
          <span>{refreshing ? 'Syncing...' : 'Sync Balance'}</span>
        </button>
      </div>

      {/* 3 Wallet Summary Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: '14px' }}>
        <div
          style={{
            background: 'linear-gradient(135deg, #1d4ed8, #1e40af)',
            color: '#ffffff',
            borderRadius: '14px',
            padding: '18px 20px',
            boxShadow: '0 6px 18px -4px rgba(29, 78, 216, 0.35)'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
            <span style={{ fontSize: '11px', fontWeight: 750, textTransform: 'uppercase', color: '#bfdbfe', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <CreditCard size={13} /> Spendable Wallet
            </span>
            <span style={{ fontSize: '10.5px', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', background: 'rgba(255,255,255,0.18)', color: '#ffffff' }}>
              {isHealthy ? 'Healthy' : 'Low / Due'}
            </span>
          </div>
          <div style={{ fontSize: '28px', fontWeight: 900, margin: '4px 0' }}>
            {formatMoney(spendableBalance)}
          </div>
          <div style={{ fontSize: '12px', color: '#dbeafe' }}>
            Wallet ID: <strong style={{ fontFamily: 'monospace' }}>{driver.id || 'DRV'}</strong> · Ready for lease &amp; invoice auto-debits
          </div>
        </div>

        <div
          style={{
            background: '#ffffff',
            borderRadius: '14px',
            border: '1px solid #e2e8f0',
            padding: '18px 20px',
            boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
            <span style={{ fontSize: '11px', fontWeight: 750, textTransform: 'uppercase', color: '#64748b', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <Shield size={13} /> Posted Ledger
            </span>
            <span style={{
              fontSize: '10.5px',
              fontWeight: 700,
              padding: '2px 8px',
              borderRadius: '999px',
              background: isPostedHealthy ? '#dcfce7' : '#fef3c7',
              color: isPostedHealthy ? '#15803d' : '#b45309'
            }}>
              {isPostedHealthy ? 'Good Standing' : 'Below Threshold'}
            </span>
          </div>
          <div style={{ fontSize: '28px', fontWeight: 900, color: '#0f172a', margin: '4px 0' }}>
            {formatMoney(postedBalance)}
          </div>
          <div style={{ fontSize: '12px', color: isPostedHealthy ? '#15803d' : '#b45309' }}>
            {isPostedHealthy ? `Above ₹${lowThreshold} minimum` : `Minimum threshold: ₹${lowThreshold}`}
          </div>
        </div>

        <div
          style={{
            background: '#ffffff',
            borderRadius: '14px',
            border: '1px solid #e2e8f0',
            padding: '18px 20px',
            boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
            <span style={{ fontSize: '11px', fontWeight: 750, textTransform: 'uppercase', color: '#64748b', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
              <Lock size={13} /> Escrow &amp; Holds
            </span>
            <span style={{
              fontSize: '10.5px',
              fontWeight: 700,
              padding: '2px 8px',
              borderRadius: '999px',
              background: pendingDepositDues > 0 ? '#fef3c7' : '#eff6ff',
              color: pendingDepositDues > 0 ? '#b45309' : '#1d4ed8'
            }}>
              {pendingDepositDues > 0 ? 'Escrow Pending' : activeHolds > 0 ? 'Active Hold' : 'Secured'}
            </span>
          </div>
          <div style={{ fontSize: '28px', fontWeight: 900, color: '#1d4ed8', margin: '4px 0' }}>
            {formatMoney(escrowHeld > 0 ? escrowHeld : activeHolds)}
          </div>
          <div style={{ fontSize: '12px', color: pendingDepositDues > 0 ? '#dc2626' : '#64748b', fontWeight: pendingDepositDues > 0 ? 700 : 500 }}>
            {pendingDepositDues > 0
              ? `Remaining Escrow Due: ${formatMoney(pendingDepositDues)}`
              : `Holds: ${formatMoney(activeHolds)} · Deposit held safely`}
          </div>
        </div>
      </div>

      {payNotice && (
        <div
          style={{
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
          }}
        >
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

      {/* Pending Dues Alert with Direct Razorpay Option */}
      {(totalPendingLeaseDue > 0 || pendingDepositDues > 0 || pendingInvoices.length > 0) && (
        <div
          style={{
            background: '#fffbeb',
            border: '1px solid #fde68a',
            borderRadius: '12px',
            padding: '14px 18px'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <AlertTriangle size={18} style={{ color: '#d97706', flexShrink: 0 }} />
              <div>
                <strong style={{ color: '#92400e', fontSize: '14px' }}>
                  Remaining Payment Due: {formatMoney(Math.max(totalPendingLeaseDue, pendingDepositDues))}
                </strong>
                <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#b45309' }}>
                  Your wallet did not have sufficient balance when billed. Pay directly via Razorpay below to clear your outstanding due.
                </p>
              </div>
            </div>
          </div>

          {pendingInvoices.length > 0 ? (
            <div style={{ display: 'grid', gap: '8px', marginTop: '10px' }}>
              {pendingInvoices.map((inv) => {
                const due = Number(inv.balanceDue !== undefined ? inv.balanceDue : Math.max(0, Number(inv.totalAmount || 0) - Number(inv.amountPaid || 0)));
                return (
                  <div
                    key={inv.id || inv.invoiceNumber}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '8px',
                      background: '#ffffff',
                      border: '1px solid #fed7aa',
                      borderRadius: '8px',
                      padding: '8px 12px',
                      fontSize: '12.5px'
                    }}
                  >
                    <div>
                      <strong>{inv.invoiceNumber || inv.id}</strong>
                      {inv.vehicleRegistration ? ` · ${inv.vehicleRegistration}` : ''}
                      <span style={{ color: '#64748b', marginLeft: '6px' }}>
                        ({inv.source === 'escrow-deposit' ? 'Escrow Deposit' : inv.source === 'rapido-sharing' ? 'Rapido Share' : 'Daily Lease'})
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <strong style={{ color: '#dc2626' }}>{formatMoney(due)} remaining</strong>
                      <button
                        type="button"
                        disabled={payingId === (inv.id || inv.invoiceNumber)}
                        onClick={() => { setRazorpayMode('UPI'); setRazorpayTarget(inv); }}
                        style={{
                          padding: '6px 12px',
                          background: '#072654',
                          color: '#ffffff',
                          border: 'none',
                          borderRadius: '6px',
                          fontSize: '12px',
                          fontWeight: 750,
                          cursor: 'pointer'
                        }}
                      >
                        Pay via Razorpay
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : pendingLeases.length > 0 ? (
            <div style={{ display: 'grid', gap: '6px', marginTop: '10px' }}>
              {pendingLeases.map((pl, idx) => (
                <div
                  key={pl.invoiceNumber || pl.leaseId || idx}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    background: '#ffffff',
                    border: '1px solid #fed7aa',
                    borderRadius: '8px',
                    padding: '7px 12px',
                    fontSize: '12.5px'
                  }}
                >
                  <span>
                    <strong>{pl.invoiceNumber || pl.leaseNumber || pl.leaseId}</strong>
                    {pl.vehicleRegistration ? ` · ${pl.vehicleRegistration}` : ''}
                  </span>
                  <strong style={{ color: '#dc2626' }}>{formatMoney(pl.pendingAmount)} remaining</strong>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      )}

      {/* 2-Column Main Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: '16px' }}>
        {/* Left: Lease & Top-Up Info */}
        <div
          style={{
            background: '#ffffff',
            borderRadius: '14px',
            border: '1px solid #e2e8f0',
            padding: '18px 20px',
            boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', paddingBottom: '10px', borderBottom: '1px solid #f1f5f9' }}>
            <Receipt size={16} style={{ color: '#2563eb' }} />
            <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 800, color: '#0f172a' }}>
              Commercial Lease &amp; Escrow Summary
            </h3>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '12.5px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '9px 12px', background: '#f8fafc', borderRadius: '8px' }}>
              <span style={{ color: '#64748b' }}>Deal Rate / Plan</span>
              <strong style={{ color: '#0f172a' }}>{cleanText(deal.rate || 'Not assigned')}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '9px 12px', background: '#f8fafc', borderRadius: '8px' }}>
              <span style={{ color: '#64748b' }}>Allocated Vehicle</span>
              <strong style={{ color: '#0f172a', fontFamily: 'monospace' }}>{vehicle.registration || 'Unassigned'}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '9px 12px', background: '#f8fafc', borderRadius: '8px' }}>
              <span style={{ color: '#64748b' }}>Escrow Deposit</span>
              <strong style={{ color: '#15803d' }}>{cleanText(deal.deposit || formatMoney(escrowHeld))}</strong>
            </div>
          </div>

          <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '10px', padding: '12px 14px', fontSize: '12px', color: '#1e40af', lineHeight: 1.55 }}>
            <strong style={{ display: 'block', marginBottom: '4px', color: '#1e3a8a' }}>Need to recharge or clear dues?</strong>
            Pay pending invoices directly via <strong>Razorpay</strong> on the <strong>Rental Invoices</strong> tab, or contact Hub Dispatch at{' '}
            <a href="tel:+919818778654" style={{ color: '#1d4ed8', fontWeight: 700, textDecoration: 'none' }}>
              <Phone size={11} /> +91 98187 78654
            </a>.
          </div>
        </div>

        {/* Right: Clean Transaction Ledger */}
        <div
          style={{
            background: '#ffffff',
            borderRadius: '14px',
            border: '1px solid #e2e8f0',
            padding: '18px 20px',
            boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', paddingBottom: '10px', borderBottom: '1px solid #f1f5f9' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Clock size={16} style={{ color: '#16a34a' }} />
              <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 800, color: '#0f172a' }}>
                Wallet Transactions ({rawTransactions.length})
              </h3>
            </div>

            <div style={{ display: 'inline-flex', gap: '4px', background: '#f1f5f9', padding: '3px', borderRadius: '8px' }}>
              {[
                { id: 'all', label: `All (${rawTransactions.length})` },
                { id: 'credits', label: 'Credits (+)' },
                { id: 'debits', label: 'Debits (−)' }
              ].map((tab) => {
                const active = activeFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveFilter(tab.id)}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '6px',
                      border: 'none',
                      fontSize: '11.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      background: active ? '#ffffff' : 'transparent',
                      color: active ? '#0f172a' : '#64748b',
                      boxShadow: active ? '0 1px 2px rgba(0,0,0,0.06)' : 'none'
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {filteredTransactions.map((tx, idx) => {
              const amount = cleanText(tx.amount);
              const isCredit = amount.startsWith('+') || String(tx.category || '').toLowerCase() === 'credit';
              return (
                <div
                  key={tx.id || idx}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '10px 12px',
                    borderRadius: '10px',
                    background: '#f8fafc',
                    border: '1px solid #f1f5f9'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                    <div
                      style={{
                        width: '32px',
                        height: '32px',
                        borderRadius: '8px',
                        background: isCredit ? '#dcfce7' : '#fee2e2',
                        color: isCredit ? '#15803d' : '#dc2626',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontWeight: 800,
                        fontSize: '15px',
                        flexShrink: 0
                      }}
                    >
                      {isCredit ? '+' : '−'}
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '13px', fontWeight: 750, color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {cleanText(tx.type)}
                      </div>
                      <div style={{ fontSize: '11px', color: '#64748b', marginTop: '1px' }}>
                        {cleanText(tx.date)} · {cleanText(tx.method)}
                      </div>
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    <div style={{ fontSize: '14px', fontWeight: 800, color: isCredit ? '#16a34a' : '#dc2626' }}>
                      {amount}
                    </div>
                    <div style={{ fontSize: '10.5px', color: '#64748b', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                      <CheckCircle2 size={10} style={{ color: '#16a34a' }} />
                      <span>{cleanText(tx.status || 'Settled')}</span>
                    </div>
                  </div>
                </div>
              );
            })}

            {filteredTransactions.length === 0 && (
              <div style={{ padding: '24px', textAlign: 'center', color: '#94a3b8', fontSize: '12.5px', background: '#f8fafc', borderRadius: '10px' }}>
                No wallet transactions found.
              </div>
            )}
          </div>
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
                    {formatMoney(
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
    </div>
  );
}
