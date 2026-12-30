import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  CreditCard,
  CheckCircle2,
  Clock,
  RefreshCw,
  Receipt,
  Phone,
  AlertTriangle,
  Search,
  TrendingUp,
  ChevronRight,
  Car,
  Plus
} from '../common/Icons';
import {
  fetchDriverInvoicesApi,
  payInvoiceRazorpayDemoApi,
  topupDriverWalletRazorpayDemoApi
} from '../../services/api';
import {
  cleanText,
  formatInr,
  formatShortDate,
  formatLedgerDate,
  parseNumericAmount,
  parseDealDailyRate,
  parseEscrowAmount,
  dedupeDriverTransactions
} from './driverPortalUtils';
import './driverPortal.css';
import { useDriverLang } from './driverI18n';

export default function DriverWalletView({ driverUser, onNavigate, onRefresh, refreshing }) {
  const driver = driverUser || {};
  const { t } = useDriverLang();
  const wallet = driver.wallet || {};
  const vehicle = driver.vehicle || {};
  const deal = driver.deal || {};

  const [activeFilter, setActiveFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showAllTx, setShowAllTx] = useState(false);
  const [liveInvoices, setLiveInvoices] = useState([]);
  const [razorpayTarget, setRazorpayTarget] = useState(null);
  const [razorpayMode, setRazorpayMode] = useState('UPI');
  const [payingId, setPayingId] = useState(null);
  const [payNotice, setPayNotice] = useState(null);
  const [topupOpen, setTopupOpen] = useState(false);
  const [topupAmount, setTopupAmount] = useState('1000');
  const [topupMode, setTopupMode] = useState('UPI');
  const [topupUpiId, setTopupUpiId] = useState('');
  const [topupBusy, setTopupBusy] = useState(false);
  const [topupError, setTopupError] = useState('');

  const openTopupModal = (suggested = 1000) => {
    setTopupError('');
    setTopupMode('UPI');
    setTopupAmount(String(suggested > 0 ? suggested : 1000));
    setTopupOpen(true);
  };

  const handleConfirmWalletTopupDemo = async (e) => {
    if (e?.preventDefault) e.preventDefault();
    if (!driver.id) {
      setTopupError('Driver ID is missing. Please re-login and try again.');
      return;
    }
    const numAmount = Math.round(Number(topupAmount) * 100) / 100;
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      setTopupError('Please enter a valid amount greater than ₹0.');
      return;
    }
    if (numAmount > 100000) {
      setTopupError('Single wallet recharge cannot exceed ₹1,00,000.');
      return;
    }
    try {
      setTopupBusy(true);
      setTopupError('');
      setPayNotice(null);
      const res = await topupDriverWalletRazorpayDemoApi(driver.id, {
        amount: numAmount,
        paymentMode: topupMode,
        upiId: topupMode === 'UPI' ? topupUpiId : ''
      });
      setTopupOpen(false);
      setPayNotice({
        type: 'success',
        text: res?.message || `${formatInr(numAmount)} added to your wallet via ${topupMode} (Demo).`
      });
      await loadPendingInvoices();
      if (onRefresh) await onRefresh();
    } catch (err) {
      setTopupError(err.message || 'Wallet top-up failed.');
    } finally {
      setTopupBusy(false);
    }
  };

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
    () =>
      liveInvoices.filter((inv) => {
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

  const rawTransactions = useMemo(
    () =>
      dedupeDriverTransactions({
        transactionHistory: wallet.transactionHistory,
        recentTransactions: wallet.recentTransactions
      }),
    [wallet.transactionHistory, wallet.recentTransactions]
  );

  const cashflowSummary = useMemo(() => {
    let totalCredits = 0;
    let totalDebits = 0;
    let creditCount = 0;
    let debitCount = 0;

    for (const tx of rawTransactions) {
      const amtStr = cleanText(tx.amount);
      const val = Math.abs(parseNumericAmount(amtStr));
      const isCredit = amtStr.startsWith('+') || String(tx.category || '').toLowerCase() === 'credit';
      if (isCredit) {
        totalCredits += val;
        creditCount += 1;
      } else {
        totalDebits += val;
        debitCount += 1;
      }
    }

    const totalVolume = totalCredits + totalDebits;
    const creditPct = totalVolume > 0 ? Math.round((totalCredits / totalVolume) * 100) : 50;
    return { totalCredits, totalDebits, creditCount, debitCount, creditPct };
  }, [rawTransactions]);

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rawTransactions.filter((tx) => {
      const amt = cleanText(tx.amount);
      const isCredit = amt.startsWith('+') || String(tx.category || '').toLowerCase() === 'credit';
      if (activeFilter === 'credits' && !isCredit) return false;
      if (activeFilter === 'debits' && isCredit) return false;
      if (q) {
        const hay = `${tx.type || ''} ${tx.method || ''} ${tx.date || ''} ${tx.amount || ''} ${tx.status || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rawTransactions, activeFilter, searchQuery]);

  const visibleTransactions = showAllTx ? filteredTransactions : filteredTransactions.slice(0, 8);

  const spendableBalance = Number(wallet.spendableBalance || 0);
  const postedBalance = Number(wallet.postedBalance ?? spendableBalance);
  const lowThreshold = Number(wallet.lowBalanceThreshold || 500);
  const pendingLeases = Array.isArray(wallet.pendingLeases) ? wallet.pendingLeases : [];
  const totalPendingInvoiceDue = pendingInvoices.reduce((s, inv) => {
    const due = Number(inv.balanceDue !== undefined ? inv.balanceDue : Math.max(0, Number(inv.totalAmount || 0) - Number(inv.amountPaid || 0)));
    return s + due;
  }, 0);
  const walletLeaseDues = Number(wallet.pendingLeaseDues || wallet.outstandingDues || 0);
  const totalPendingLeaseDue = Math.max(walletLeaseDues, totalPendingInvoiceDue);
  const escrowAmount = parseEscrowAmount(wallet, deal);
  const pendingDepositDues = Number(wallet.pendingDepositDues || 0);
  const hasEscrowPendingInv = pendingInvoices.some((inv) => inv.source === 'escrow-deposit');
  const negativeBalanceDue = spendableBalance < 0 ? Math.abs(spendableBalance) : 0;
  const totalPendingToAdmin =
    Math.max(totalPendingLeaseDue, negativeBalanceDue) + (hasEscrowPendingInv ? 0 : pendingDepositDues);

  const dailyRate = parseDealDailyRate(deal);
  const runwayDays = dailyRate > 0 && spendableBalance > 0 ? Math.floor(spendableBalance / dailyRate) : null;

  const isNegative = spendableBalance < 0;
  const isHealthy = !isNegative && totalPendingToAdmin <= 0 && spendableBalance >= lowThreshold;
  const spentSharePct =
    cashflowSummary.totalCredits > 0
      ? Math.min(100, Math.round((cashflowSummary.totalDebits / cashflowSummary.totalCredits) * 100))
      : cashflowSummary.totalDebits > 0
        ? 100
        : 0;

  return (
    <div className="dp-page">
      {/* 1. Top Finance Control Bar */}
      <div className="dp-subpage-bar">
        <div>
          <div className="dp-eyebrow">Driver Finance &amp; Billing</div>
          <h2 className="dp-page-title">{t('wallet')}</h2>
          <p className="dp-page-desc">
            Real-time spendable funds, security escrow coverage, and automated lease settlement ledger
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '9px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="dp-btn-primary"
            style={{ background: 'linear-gradient(135deg, #059669, #10b981)', borderColor: '#059669' }}
            onClick={() => openTopupModal(totalPendingToAdmin > 0 ? Math.ceil(totalPendingToAdmin) : 1000)}
          >
            <Plus size={14} />
            <span>Add Money (UPI / Razorpay)</span>
          </button>
          {onNavigate && (
            <button
              type="button"
              className="dp-btn-outline"
              onClick={() => onNavigate('invoices')}
            >
              <Receipt size={14} />
              <span>Rental Invoices{pendingInvoices.length > 0 ? ` (${pendingInvoices.length})` : ''}</span>
            </button>
          )}
          <button
            type="button"
            className="dp-btn-primary"
            onClick={onRefresh}
            disabled={refreshing}
          >
            <RefreshCw size={14} className={refreshing ? 'spinning-icon' : ''} />
            <span>{refreshing ? 'Syncing...' : 'Sync Balance'}</span>
          </button>
        </div>
      </div>

      {/* 2. Three Financial Summary Cards */}
      <div className="dp-wallet-cards">
        {/* Card 1: Available Wallet Balance (Positive or Negative) */}
        <div className={`dp-wallet-hero-card ${isNegative ? 'is-negative' : ''}`}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', position: 'relative', zIndex: 1 }}>
            <span style={{ fontSize: '11px', fontWeight: 750, textTransform: 'uppercase', letterSpacing: '0.06em', color: isNegative ? '#fecaca' : '#bfdbfe', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <CreditCard size={14} /> {t('walletBalance')}
            </span>
            <span style={{
              fontSize: '11px',
              fontWeight: 750,
              padding: '3px 10px',
              borderRadius: '999px',
              background: isNegative
                ? 'rgba(255, 255, 255, 0.18)'
                : isHealthy
                  ? 'rgba(34, 197, 94, 0.22)'
                  : 'rgba(245, 158, 11, 0.24)',
              border: `1px solid ${
                isNegative
                  ? 'rgba(254, 202, 202, 0.5)'
                  : isHealthy
                    ? 'rgba(74, 222, 128, 0.45)'
                    : 'rgba(251, 191, 36, 0.45)'
              }`,
              color: '#ffffff'
            }}>
              {isNegative ? '● Negative Balance' : isHealthy ? '● Positive Balance' : '● Low Balance'}
            </span>
          </div>

          <div style={{ position: 'relative', zIndex: 1 }}>
            <div className="dp-tabular" style={{ fontSize: '34px', fontWeight: 900, letterSpacing: '-0.03em', lineHeight: 1.1 }}>
              {formatInr(spendableBalance)}
            </div>
            <div style={{ fontSize: '12px', color: isNegative ? '#fee2e2' : '#dbeafe', marginTop: '6px' }}>
              {isNegative
                ? 'Wallet is in deficit — recharge to clear negative balance'
                : spendableBalance === 0
                  ? 'Zero available wallet balance'
                  : 'Total available balance in your wallet'}
            </div>
          </div>

          <div style={{
            position: 'relative',
            zIndex: 1,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            paddingTop: '10px',
            borderTop: '1px solid rgba(255, 255, 255, 0.16)',
            fontSize: '11.5px',
            color: isNegative ? '#fee2e2' : '#e0f2fe'
          }}>
            <span>
              ID: <strong style={{ fontFamily: 'monospace', color: '#ffffff' }}>{driver.id || 'DRV'}</strong>
            </span>
            {runwayDays !== null ? (
              <span style={{ background: 'rgba(255, 255, 255, 0.15)', padding: '2px 8px', borderRadius: '999px', fontWeight: 700 }}>
                ~{runwayDays} day{runwayDays === 1 ? '' : 's'} lease cover
              </span>
            ) : (
              <span>Posted: <strong style={{ color: '#ffffff' }}>{formatInr(postedBalance)}</strong></span>
            )}
          </div>
        </div>

        {/* Card 2: Total Money Spent from Wallet */}
        <div className="dp-wallet-stat-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '11px', fontWeight: 750, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#64748b', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <TrendingUp size={14} style={{ color: '#2563eb' }} /> Total Spent from Wallet
            </span>
            <span className="dp-pill dp-pill-slate">
              {cashflowSummary.debitCount} Debit{cashflowSummary.debitCount === 1 ? '' : 's'}
            </span>
          </div>

          <div>
            <div className="dp-tabular" style={{ fontSize: '30px', fontWeight: 900, letterSpacing: '-0.02em', color: '#0f172a', lineHeight: 1.1 }}>
              {formatInr(cashflowSummary.totalDebits)}
            </div>
            <div style={{ fontSize: '12px', color: '#475569', fontWeight: 550, marginTop: '5px' }}>
              Total money debited for lease, escrow &amp; invoices
            </div>
          </div>

          <div>
            <div className="dp-progress-track">
              <div
                className="dp-progress-fill"
                style={{
                  width: `${Math.max(6, spentSharePct)}%`,
                  background: 'linear-gradient(90deg, #2563eb, #3b82f6)'
                }}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: '#64748b', marginTop: '6px' }}>
              <span>Added: <strong style={{ color: '#15803d' }}>+{formatInr(cashflowSummary.totalCredits)}</strong></span>
              <span>{spentSharePct}% utilized</span>
            </div>
          </div>
        </div>

        {/* Card 3: Pending Amount to Give to Admin */}
        <div
          className="dp-wallet-stat-card"
          style={totalPendingToAdmin > 0 ? { borderColor: '#fca5a5', background: 'linear-gradient(180deg, #ffffff 0%, #fffafb 100%)' } : undefined}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '11px', fontWeight: 750, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#64748b', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <AlertTriangle size={14} style={{ color: totalPendingToAdmin > 0 ? '#dc2626' : '#16a34a' }} /> Pending to Admin
            </span>
            <span className={`dp-pill ${totalPendingToAdmin > 0 ? 'dp-pill-red' : 'dp-pill-green'}`}>
              {totalPendingToAdmin > 0 ? 'Payment Due' : 'All Cleared'}
            </span>
          </div>

          <div>
            <div
              className="dp-tabular"
              style={{
                fontSize: '30px',
                fontWeight: 900,
                letterSpacing: '-0.02em',
                color: totalPendingToAdmin > 0 ? '#dc2626' : '#15803d',
                lineHeight: 1.1
              }}
            >
              {formatInr(totalPendingToAdmin)}
            </div>
            <div style={{ fontSize: '12px', color: totalPendingToAdmin > 0 ? '#b91c1c' : '#64748b', fontWeight: totalPendingToAdmin > 0 ? 700 : 550, marginTop: '5px' }}>
              {totalPendingToAdmin > 0
                ? `${pendingInvoices.length > 0 ? `${pendingInvoices.length} unpaid invoice(s)` : 'Outstanding due'} payable to Sikhar Admin`
                : 'No pending dues payable to Sikhar Admin'}
            </div>
          </div>

          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingTop: '10px',
            borderTop: '1px solid #f1f5f9',
            fontSize: '11.5px',
            color: '#475569'
          }}>
            <span>Security Deposit: <strong style={{ color: '#0f172a' }}>{formatInr(escrowAmount)}</strong></span>
            <span>Min. Reserve: <strong style={{ color: '#0f172a' }}>{formatInr(lowThreshold)}</strong></span>
          </div>
        </div>
      </div>

      {/* Payment Feedback Toast */}
      {payNotice && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '11px',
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
            borderRadius: '14px',
            padding: '16px 18px'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <AlertTriangle size={18} style={{ color: '#d97706', flexShrink: 0 }} />
              <div>
                <strong style={{ color: '#92400e', fontSize: '14px' }}>
                  Remaining Payment Due: {formatInr(Math.max(totalPendingLeaseDue, pendingDepositDues))}
                </strong>
                <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#b45309' }}>
                  Your wallet did not have sufficient balance when billed. Pay directly via Razorpay below to clear your outstanding due.
                </p>
              </div>
            </div>
          </div>

          {pendingInvoices.length > 0 ? (
            <div style={{ display: 'grid', gap: '8px', marginTop: '12px' }}>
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
                      borderRadius: '9px',
                      padding: '10px 14px',
                      fontSize: '12.5px'
                    }}
                  >
                    <div>
                      <strong>{inv.invoiceNumber || inv.id}</strong>
                      {inv.vehicleRegistration ? ` · ${inv.vehicleRegistration}` : ''}
                      <span style={{ color: '#64748b', marginLeft: '6px' }}>
                        ({inv.source === 'escrow-deposit' ? 'Security Deposit' : inv.source === 'rapido-sharing' ? 'Rapido Share' : 'Daily Lease'})
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <strong className="dp-tabular" style={{ color: '#dc2626' }}>{formatInr(due)} remaining</strong>
                      <button
                        type="button"
                        disabled={payingId === (inv.id || inv.invoiceNumber)}
                        onClick={() => { setRazorpayMode('UPI'); setRazorpayTarget(inv); }}
                        style={{
                          padding: '6px 13px',
                          background: '#072654',
                          color: '#ffffff',
                          border: 'none',
                          borderRadius: '7px',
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
                    padding: '8px 12px',
                    fontSize: '12.5px'
                  }}
                >
                  <span>
                    <strong>{pl.invoiceNumber || pl.leaseNumber || pl.leaseId}</strong>
                    {pl.vehicleRegistration ? ` · ${pl.vehicleRegistration}` : ''}
                  </span>
                  <strong className="dp-tabular" style={{ color: '#dc2626' }}>{formatInr(pl.pendingAmount)} remaining</strong>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      )}

      {/* 3. Balanced 2-Column Workspace: Left Insights Rail + Right Ledger */}
      <div className="dp-wallet-workspace">
        {/* Left Column: Cashflow + Lease Terms + Dispatch Support */}
        <div className="dp-col-stack">
          {/* Cashflow Breakdown */}
          <div className="dp-card">
            <div className="dp-card-header">
              <div className="dp-card-title-wrap">
                <div className="dp-card-icon-badge" style={{ background: '#eff6ff', color: '#1d4ed8' }}>
                  <TrendingUp size={15} />
                </div>
                <div>
                  <h3 className="dp-card-title">Ledger Cashflow</h3>
                  <div className="dp-card-subtitle">{rawTransactions.length} verified entries</div>
                </div>
              </div>
              <span className="dp-pill dp-pill-slate">INR (₹)</span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '12px' }}>
              <div style={{ background: '#f0fdf4', border: '1px solid #dcfce7', borderRadius: '10px', padding: '11px 12px' }}>
                <div style={{ fontSize: '11px', fontWeight: 700, color: '#15803d', textTransform: 'uppercase' }}>
                  Credits ({cashflowSummary.creditCount})
                </div>
                <div className="dp-tabular" style={{ fontSize: '18px', fontWeight: 850, color: '#166534', marginTop: '3px' }}>
                  +{formatInr(cashflowSummary.totalCredits)}
                </div>
              </div>
              <div style={{ background: '#fef2f2', border: '1px solid #fee2e2', borderRadius: '10px', padding: '11px 12px' }}>
                <div style={{ fontSize: '11px', fontWeight: 700, color: '#b91c1c', textTransform: 'uppercase' }}>
                  Debits ({cashflowSummary.debitCount})
                </div>
                <div className="dp-tabular" style={{ fontSize: '18px', fontWeight: 850, color: '#991b1b', marginTop: '3px' }}>
                  −{formatInr(cashflowSummary.totalDebits)}
                </div>
              </div>
            </div>

            <div className="dp-progress-track" style={{ background: '#fee2e2' }}>
              <div
                className="dp-progress-fill"
                style={{ width: `${cashflowSummary.creditPct}%`, background: '#16a34a' }}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: '#64748b', marginTop: '6px' }}>
              <span>Inflow {cashflowSummary.creditPct}%</span>
              <span>Outflow {100 - cashflowSummary.creditPct}%</span>
            </div>
          </div>

          {/* Commercial Lease & Security Deposit Terms */}
          <div className="dp-card">
            <div className="dp-card-header">
              <div className="dp-card-title-wrap">
                <div className="dp-card-icon-badge" style={{ background: '#f0fdf4', color: '#15803d' }}>
                  <Receipt size={15} />
                </div>
                <div>
                  <h3 className="dp-card-title">Lease &amp; Security Deposit Summary</h3>
                  <div className="dp-card-subtitle">Active billing agreement</div>
                </div>
              </div>
              {deal.leaseStatus && (
                <span className="dp-pill dp-pill-green">{deal.leaseStatus}</span>
              )}
            </div>

            <div className="dp-kv-list">
              <div className="dp-kv-row">
                <span className="dp-kv-label">Plan &amp; Rate</span>
                <span className="dp-kv-value">
                  {deal.type ? `${deal.type} · ` : ''}{cleanText(deal.rate || 'Not assigned')}
                </span>
              </div>
              <div className="dp-kv-row">
                <span className="dp-kv-label">Allocated Vehicle</span>
                <span className="dp-kv-value" style={{ fontFamily: 'monospace', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  <Car size={13} style={{ color: '#2563eb' }} />
                  {vehicle.registration || 'Unassigned'}
                </span>
              </div>
              {(deal.startDate || deal.endDate) && (
                <div className="dp-kv-row">
                  <span className="dp-kv-label">Contract Term</span>
                  <span className="dp-kv-value">
                    {formatShortDate(deal.startDate)} – {formatShortDate(deal.endDate)}
                  </span>
                </div>
              )}
              <div className="dp-kv-row">
                <span className="dp-kv-label">Security Deposit</span>
                <span className="dp-kv-value" style={{ color: '#15803d' }}>
                  {cleanText(deal.deposit || formatInr(escrowAmount))}
                </span>
              </div>
              <div className="dp-kv-row">
                <span className="dp-kv-label">Auto-Debit Reserve</span>
                <span className="dp-kv-value">{formatInr(lowThreshold)}</span>
              </div>
            </div>
          </div>

          {/* Recharge & Support Card */}
          <div
            className="dp-card"
            style={{
              background: 'linear-gradient(135deg, #eff6ff 0%, #f8fafc 100%)',
              borderColor: '#bfdbfe'
            }}
          >
            <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#1e3a8a', marginBottom: '5px' }}>
              Add money or settle dues
            </div>
            <p style={{ margin: '0 0 12px', fontSize: '12px', color: '#334155', lineHeight: 1.5 }}>
              Add money directly to your wallet via <strong>UPI / Razorpay (Demo)</strong>, pay pending invoices online, or contact Hub Dispatch for assistance.
            </p>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="dp-btn-primary"
                onClick={() => openTopupModal(totalPendingToAdmin > 0 ? Math.ceil(totalPendingToAdmin) : 1000)}
                style={{ flex: 1, justifyContent: 'center', background: '#059669', borderColor: '#059669' }}
              >
                <Plus size={14} />
                <span>Add Money</span>
              </button>
              {onNavigate && (
                <button
                  type="button"
                  className="dp-btn-primary"
                  onClick={() => onNavigate('invoices')}
                  style={{ flex: 1, justifyContent: 'center' }}
                >
                  <span>Open Invoices</span>
                  <ChevronRight size={14} />
                </button>
              )}
              <a
                href="tel:+919818778654"
                className="dp-btn-outline"
                style={{ flex: 1, justifyContent: 'center', textDecoration: 'none', color: '#1d4ed8', borderColor: '#93c5fd' }}
              >
                <Phone size={13} />
                <span>+91 98187 78654</span>
              </a>
            </div>
          </div>
        </div>

        {/* Right Column: Clean Interactive Wallet Ledger */}
        <div className="dp-card">
          <div className="dp-card-header">
            <div className="dp-card-title-wrap">
              <div className="dp-card-icon-badge" style={{ background: '#dcfce7', color: '#15803d' }}>
                <Clock size={15} />
              </div>
              <div>
                <h3 className="dp-card-title">Wallet Transactions</h3>
                <div className="dp-card-subtitle">
                  Showing {visibleTransactions.length} of {filteredTransactions.length} entries
                </div>
              </div>
            </div>
          </div>

          {/* Search & Filter Toolbar */}
          <div className="dp-ledger-controls">
            <div className="dp-search-box">
              <Search size={14} className="dp-search-icon" />
              <input
                type="text"
                className="dp-search-input"
                placeholder="Search invoice, vehicle, UPI ref..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <div className="dp-segmented">
              {[
                { id: 'all', label: `All (${rawTransactions.length})` },
                { id: 'credits', label: `Credits (${cashflowSummary.creditCount})` },
                { id: 'debits', label: `Debits (${cashflowSummary.debitCount})` }
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveFilter(tab.id)}
                  className={`dp-seg-btn ${activeFilter === tab.id ? 'is-active' : ''}`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="dp-tx-list">
            {visibleTransactions.map((tx, idx) => {
              const amount = cleanText(tx.amount);
              const isCredit = amount.startsWith('+') || String(tx.category || '').toLowerCase() === 'credit';
              const formattedDate = formatLedgerDate(tx.date);
              const methodText = cleanText(tx.method);
              return (
                <div key={tx.id || `${idx}-${tx.date}`} className="dp-tx-row">
                  <div className="dp-tx-left">
                    <div className={`dp-tx-badge ${isCredit ? 'is-credit' : 'is-debit'}`}>
                      {isCredit ? '+' : '−'}
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="dp-tx-title">{cleanText(tx.type || 'Wallet Entry')}</div>
                      <div className="dp-tx-meta">
                        {formattedDate}{methodText ? ` · ${methodText}` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="dp-tx-right">
                    <div className="dp-tx-amount dp-tabular" style={{ color: isCredit ? '#16a34a' : '#dc2626' }}>
                      {amount}
                    </div>
                    <div className="dp-tx-status">
                      <CheckCircle2 size={11} style={{ color: '#16a34a' }} />
                      <span>{cleanText(tx.status || 'Settled')}</span>
                    </div>
                  </div>
                </div>
              );
            })}

            {filteredTransactions.length === 0 && (
              <div style={{ padding: '28px 16px', textAlign: 'center', color: '#94a3b8', fontSize: '12.5px', background: '#f8fafc', borderRadius: '10px', border: '1px dashed #cbd5e1' }}>
                No matching wallet transactions found.
              </div>
            )}
          </div>

          {filteredTransactions.length > 8 && (
            <div style={{ marginTop: '12px', display: 'flex', justifyContent: 'center' }}>
              <button
                type="button"
                className="dp-btn-outline"
                onClick={() => setShowAllTx((prev) => !prev)}
                style={{ width: '100%', justifyContent: 'center' }}
              >
                {showAllTx
                  ? 'Show Recent 8 Transactions'
                  : `View All ${filteredTransactions.length} Transactions`}
              </button>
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

      {/* Wallet Top-Up via UPI / Razorpay (Demo) Modal */}
      {topupOpen && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(15, 23, 42, 0.58)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1200,
          padding: '16px'
        }}>
          <div style={{
            background: '#ffffff',
            borderRadius: '14px',
            maxWidth: '440px',
            width: '100%',
            overflow: 'hidden',
            boxShadow: '0 24px 48px rgba(0, 0, 0, 0.35)',
            border: '1px solid #cbd5e1'
          }}>
            <div style={{ background: '#072654', color: '#ffffff', padding: '18px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontSize: '10.5px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#93c5fd' }}>
                  UPI / Razorpay Secure Checkout (Demo)
                </div>
                <div style={{ fontSize: '17px', fontWeight: 850, marginTop: '2px' }}>
                  Add Money to Wallet
                </div>
              </div>
              <button
                type="button"
                disabled={topupBusy}
                onClick={() => setTopupOpen(false)}
                style={{ background: 'none', border: 'none', color: '#cbd5e1', fontSize: '18px', cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleConfirmWalletTopupDemo} style={{ padding: '18px 20px' }}>
              <div style={{
                background: '#fffbeb',
                border: '1px solid #fde68a',
                borderRadius: '10px',
                padding: '10px 12px',
                fontSize: '11.5px',
                color: '#92400e',
                lineHeight: 1.45,
                marginBottom: '14px'
              }}>
                <strong>Demo Gateway:</strong> No real money is debited right now. Once the live gateway is linked, real UPI / Razorpay payments will work here seamlessly.
              </div>

              <div style={{
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: '10px',
                padding: '10px 14px',
                marginBottom: '14px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                fontSize: '12.5px'
              }}>
                <span style={{ color: '#64748b' }}>Current Wallet Balance</span>
                <strong style={{ color: isNegative ? '#dc2626' : '#0f172a' }}>{formatInr(spendableBalance)}</strong>
              </div>

              <div style={{ fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '7px' }}>
                Quick Amount Select
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '7px', marginBottom: '12px' }}>
                {[500, 1000, 2000, 5000].map((preset) => {
                  const selected = Number(topupAmount) === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => { setTopupAmount(String(preset)); setTopupError(''); }}
                      style={{
                        padding: '6px 12px',
                        borderRadius: '999px',
                        fontSize: '12px',
                        fontWeight: 750,
                        cursor: 'pointer',
                        border: selected ? '1.5px solid #2563eb' : '1px solid #cbd5e1',
                        background: selected ? '#eff6ff' : '#ffffff',
                        color: selected ? '#1d4ed8' : '#334155'
                      }}
                    >
                      +{formatInr(preset, { maximumFractionDigits: 0 })}
                    </button>
                  );
                })}
                {totalPendingToAdmin > 0 && (
                  <button
                    type="button"
                    onClick={() => { setTopupAmount(String(Math.ceil(totalPendingToAdmin))); setTopupError(''); }}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '999px',
                      fontSize: '12px',
                      fontWeight: 750,
                      cursor: 'pointer',
                      border: Number(topupAmount) === Math.ceil(totalPendingToAdmin) ? '1.5px solid #dc2626' : '1px solid #fca5a5',
                      background: '#fef2f2',
                      color: '#b91c1c'
                    }}
                  >
                    Clear Dues ({formatInr(Math.ceil(totalPendingToAdmin), { maximumFractionDigits: 0 })})
                  </button>
                )}
              </div>

              <div style={{ marginBottom: '12px' }}>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '5px' }}>
                  Enter Amount (₹)
                </label>
                <input
                  type="number"
                  min="1"
                  max="100000"
                  step="any"
                  value={topupAmount}
                  onChange={(e) => { setTopupAmount(e.target.value); setTopupError(''); }}
                  placeholder="1000"
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    fontSize: '15px',
                    fontWeight: 700,
                    boxSizing: 'border-box'
                  }}
                />
              </div>

              <div style={{ fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '7px' }}>
                Select Payment Method
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', marginBottom: '12px' }}>
                {['UPI', 'Card', 'NetBanking'].map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setTopupMode(mode)}
                    style={{
                      padding: '9px 6px',
                      borderRadius: '8px',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      border: topupMode === mode ? '2px solid #2563eb' : '1px solid #cbd5e1',
                      background: topupMode === mode ? '#eff6ff' : '#ffffff',
                      color: topupMode === mode ? '#1d4ed8' : '#475569'
                    }}
                  >
                    {mode}
                  </button>
                ))}
              </div>

              {topupMode === 'UPI' && (
                <div style={{ marginBottom: '12px' }}>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '5px' }}>
                    UPI ID (Optional)
                  </label>
                  <input
                    type="text"
                    value={topupUpiId}
                    onChange={(e) => setTopupUpiId(e.target.value)}
                    placeholder="example@okaxis or mobile@paytm"
                    style={{
                      width: '100%',
                      padding: '9px 12px',
                      borderRadius: '8px',
                      border: '1px solid #cbd5e1',
                      fontSize: '13px',
                      boxSizing: 'border-box'
                    }}
                  />
                </div>
              )}

              {topupError && (
                <div style={{
                  background: '#fef2f2',
                  border: '1px solid #fecaca',
                  color: '#b91c1c',
                  borderRadius: '8px',
                  padding: '8px 11px',
                  fontSize: '12px',
                  fontWeight: 600,
                  marginBottom: '12px'
                }}>
                  {topupError}
                </div>
              )}

              <button
                type="submit"
                disabled={topupBusy}
                style={{
                  width: '100%',
                  padding: '11px',
                  background: '#059669',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '8px',
                  fontSize: '13.5px',
                  fontWeight: 800,
                  cursor: topupBusy ? 'wait' : 'pointer'
                }}
              >
                {topupBusy
                  ? 'Processing Wallet Top-Up...'
                  : `Add ${Number(topupAmount) > 0 ? formatInr(Number(topupAmount)) : '₹0'} via ${topupMode} (Demo)`}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
