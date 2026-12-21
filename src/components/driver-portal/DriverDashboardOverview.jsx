import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Car,
  CreditCard,
  FileText,
  Clock,
  Phone,
  ChevronRight,
  AlertTriangle,
  Receipt,
  RefreshCw,
  User,
  Shield,
  CheckCircle2,
  Calendar
} from '../common/Icons';
import { fetchDriverRentalSummaryApi } from '../../services/api';
import {
  cleanText,
  formatInr,
  formatShortDate,
  formatLedgerDate,
  parseDealDailyRate,
  parseEscrowAmount,
  dedupeDriverTransactions
} from './driverPortalUtils';
import './driverPortal.css';
import { useDriverLang } from './driverI18n';

export default function DriverDashboardOverview({
  driverUser,
  onNavigate,
  onToggleDuty,
  dutyStatus,
  onRefresh,
  refreshing
}) {
  const driver = driverUser || {};
  const { t } = useDriverLang();
  const todayVehicle = driver.todayVehicle;
  const isTodaySwapped = Boolean(todayVehicle && todayVehicle.registration);
  const vehicle = isTodaySwapped ? todayVehicle : (driver.vehicle || {});
  const deal = driver.deal || {};
  const wallet = driver.wallet || {};

  const [rentalSummary, setRentalSummary] = useState(null);
  const [checklistOpen, setChecklistOpen] = useState(false);
  const [checklist, setChecklist] = useState({
    tyres: true,
    brakes: true,
    lights: true,
    battery: true,
    cleanliness: true
  });

  const loadSummary = useCallback(async () => {
    if (!driver.id && !driver.phone) return;
    try {
      const res = await fetchDriverRentalSummaryApi(driver.id || '', driver.phone || '', driver.name || '');
      if (res) setRentalSummary(res);
    } catch (err) {
      console.warn('Could not load driver dashboard summary:', err);
    }
  }, [driver.id, driver.phone, driver.name]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  const handleRefreshAll = async () => {
    if (onRefresh) await onRefresh();
    await loadSummary();
  };

  const toggleCheck = (item) => {
    setChecklist((prev) => ({ ...prev, [item]: !prev[item] }));
  };

  const spendable = Number(wallet.spendableBalance || 0);
  const dailyRate = parseDealDailyRate(deal);
  const runwayDays = dailyRate > 0 && spendable > 0 ? Math.floor(spendable / dailyRate) : null;
  const escrowAmount = parseEscrowAmount(wallet, deal);

  const activeLease = rentalSummary?.activeLease || null;
  const todayInvoices = rentalSummary?.todayInvoices || [];
  const allInvoices = rentalSummary?.invoices || driver.invoices || [];
  const pendingInvoices = allInvoices.filter((i) => {
    const total = Number(i.totalAmount || 0);
    const paid = Number(i.amountPaid || 0);
    const due = Number(i.balanceDue !== undefined ? i.balanceDue : Math.max(0, total - paid));
    return i.status !== 'Paid' && i.status !== 'Waived' && due > 0;
  });
  const pendingInvoicesCount = pendingInvoices.length;
  const pendingInvoiceDue = pendingInvoices.reduce((s, inv) => {
    const due = Number(inv.balanceDue !== undefined ? inv.balanceDue : Math.max(0, Number(inv.totalAmount || 0) - Number(inv.amountPaid || 0)));
    return s + due;
  }, 0);
  const walletLeaseDues = Number(wallet.pendingLeaseDues || wallet.outstandingDues || 0);
  const pendingDepositDues = Number(wallet.pendingDepositDues ?? activeLease?.depositPending ?? 0);
  const hasEscrowPendingInv = pendingInvoices.some((inv) => inv.source === 'escrow-deposit');
  const negativeBalanceDue = spendable < 0 ? Math.abs(spendable) : 0;
  const totalPendingToAdmin =
    Math.max(walletLeaseDues, pendingInvoiceDue, negativeBalanceDue) + (hasEscrowPendingInv ? 0 : pendingDepositDues);
  const isNegativeBalance = spendable < 0;

  const recentTx = useMemo(
    () =>
      dedupeDriverTransactions({
        transactionHistory: wallet.transactionHistory,
        recentTransactions: wallet.recentTransactions
      }).slice(0, 5),
    [wallet.transactionHistory, wallet.recentTransactions]
  );

  const checklistItems = [
    { key: 'tyres', label: 'Tyres & Pressure' },
    { key: 'brakes', label: 'Brakes & Handbrake' },
    { key: 'lights', label: 'Headlights & Indicators' },
    { key: 'battery', label: 'Battery / CNG Level' },
    { key: 'cleanliness', label: 'Cabin Cleanliness' }
  ];
  const readyCount = Object.values(checklist).filter(Boolean).length;
  const readyPct = Math.round((readyCount / checklistItems.length) * 100);
  const isOnDuty = (dutyStatus || 'On Duty') === 'On Duty';

  return (
    <div className="dp-page">
      {/* 1. Executive Driver Command Hero */}
      <div className="dp-hero">
        <div style={{ position: 'relative', zIndex: 1 }}>
          <div className="dp-hero-meta">
            <span className="dp-hero-eyebrow">Sikhar Driver Console</span>
            <span className="dp-hero-chip">{driver.id || 'DRV'}</span>
            <span className="dp-hero-chip">{vehicle.registration || 'Unassigned'}</span>
            {isTodaySwapped && (
              <span style={{
                fontSize: '10.5px',
                fontWeight: 800,
                background: 'rgba(245, 158, 11, 0.22)',
                color: '#fde68a',
                border: '1px solid rgba(251, 191, 36, 0.4)',
                padding: '3px 9px',
                borderRadius: '999px'
              }}>
                TODAY&apos;S SWAP
              </span>
            )}
            {rentalSummary?.todayOnLeave && (
              <span style={{
                fontSize: '10.5px',
                fontWeight: 800,
                background: 'rgba(34, 197, 94, 0.22)',
                color: '#bbf7d0',
                border: '1px solid rgba(74, 222, 128, 0.45)',
                padding: '3px 9px',
                borderRadius: '999px'
              }}>
                ON LEAVE TODAY · NO RENT CUT
              </span>
            )}
          </div>
          <h2 className="dp-hero-title">
            {t('welcomeBack')}, {driver.name || 'Driver'}
          </h2>
          <p className="dp-hero-sub">
            {activeLease
              ? `Active ${activeLease.dealType || 'Lease'} (${activeLease.leaseNumber}) · ${formatShortDate(activeLease.startDate)} – ${formatShortDate(activeLease.endDate)}`
              : deal.type
                ? `${deal.type} · ${cleanText(deal.rate || '')}`
                : 'Live vehicle allocation, wallet ledger, and rental billing'}
          </p>
        </div>

        <div className="dp-hero-actions">
          <button
            type="button"
            onClick={onToggleDuty}
            className={`dp-btn-duty ${isOnDuty ? 'is-on' : 'is-off'}`}
          >
            <span className="dp-duty-dot" />
            <span>{dutyStatus === 'On Duty' ? t('onDuty') : t('offDuty')}</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate && onNavigate('invoices')}
            className="dp-btn-glass"
          >
            <Receipt size={14} />
            <span>{t('invoices')}{pendingInvoicesCount > 0 ? ` (${pendingInvoicesCount})` : ''}</span>
          </button>

          <button
            type="button"
            onClick={handleRefreshAll}
            disabled={refreshing}
            className="dp-btn-glass"
            style={{ background: 'transparent' }}
          >
            <RefreshCw size={14} className={refreshing ? 'spinning-icon' : ''} />
            <span>{refreshing ? 'Syncing' : 'Sync'}</span>
          </button>
        </div>
      </div>

      {/* Maintenance & Replacement Vehicle Banner */}
      {(isTodaySwapped || (driver.activeMaintenanceTickets && driver.activeMaintenanceTickets.length > 0)) && (() => {
        const maintTicket = (driver.activeMaintenanceTickets || []).find((t) => t.maintenanceState?.active || t.swapAssignment?.active) || (driver.activeMaintenanceTickets || [])[0];
        const origPlate = todayVehicle?.originalVehicle?.registration || maintTicket?.vehicle || driver.vehicle?.registration || 'Assigned Vehicle';
        const expectedDate = todayVehicle?.expectedReturnDate || maintTicket?.maintenanceState?.expectedReturnDate || todayVehicle?.endDate || '';
        const daysUsed = todayVehicle?.daysUsed || maintTicket?.swapAssignment?.daysUsed || 1;
        const durationDays = todayVehicle?.durationDays || maintTicket?.swapAssignment?.durationDays;
        const swapPlate = isTodaySwapped ? todayVehicle.registration : maintTicket?.swapAssignment?.vehicleRegistration;
        const swapModel = isTodaySwapped ? todayVehicle.model : maintTicket?.swapAssignment?.vehicleModel;
        return (
          <div style={{
            background: 'linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%)',
            border: '1px solid #f59e0b',
            borderRadius: '14px',
            padding: '14px 18px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '14px',
            flexWrap: 'wrap'
          }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
              <div style={{
                width: '36px',
                height: '36px',
                borderRadius: '10px',
                background: '#f59e0b',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}>
                <AlertTriangle size={18} />
              </div>
              <div>
                <div style={{ fontSize: '13.5px', fontWeight: 850, color: '#92400e' }}>
                  {maintTicket?.maintenanceState?.active
                    ? `Vehicle ${origPlate} is in ${maintTicket.maintenanceState.severity || ''} Maintenance${expectedDate ? ` till ${formatShortDate(expectedDate)}` : ''}`
                    : `Temporary Replacement Car Active: ${swapPlate}`}
                </div>
                <div style={{ fontSize: '12.5px', color: '#78350f', marginTop: '3px', lineHeight: 1.45 }}>
                  {swapPlate ? (
                    <>
                      You have been assigned replacement vehicle <strong>{swapPlate}</strong>
                      {swapModel ? ` (${swapModel})` : ''}
                      {durationDays ? ` · Day ${daysUsed} of ${durationDays} day(s)` : ''}.
                    </>
                  ) : (
                    <>
                      Workshop: <strong>{maintTicket?.maintenanceState?.workshop || 'Hub Workshop'}</strong> · Est. {maintTicket?.maintenanceState?.estimatedDays || 1} day(s).
                    </>
                  )}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate && onNavigate('support')}
              style={{
                padding: '8px 13px',
                borderRadius: '8px',
                border: '1px solid #d97706',
                background: '#ffffff',
                color: '#92400e',
                fontSize: '12px',
                fontWeight: 800,
                cursor: 'pointer'
              }}
            >
              {t('viewMaintenanceSos')}
            </button>
          </div>
        );
      })()}

      {/* 2. 4 Uniform Executive KPI Cards */}
      <div className="dp-kpi-grid">
        {/* KPI 1: Wallet Balance (Positive or Negative) */}
        <div
          className={`dp-kpi-card ${isNegativeBalance ? 'is-alert' : ''}`}
          onClick={() => onNavigate && onNavigate('wallet')}
        >
          <div className="dp-kpi-top">
            <span className="dp-kpi-label">{t('walletBalance')}</span>
            <div className="dp-kpi-icon" style={{ background: isNegativeBalance ? '#fee2e2' : '#eff6ff', color: isNegativeBalance ? '#dc2626' : '#1d4ed8' }}>
              <CreditCard size={16} />
            </div>
          </div>
          <div
            className="dp-kpi-value dp-tabular"
            style={{ color: isNegativeBalance ? '#dc2626' : spendable > 0 ? '#15803d' : '#0f172a' }}
          >
            {formatInr(spendable)}
          </div>
          <div className="dp-kpi-foot">
            <span style={{ color: isNegativeBalance ? '#dc2626' : '#15803d', fontWeight: 650 }}>
              {isNegativeBalance
                ? 'Negative balance — recharge due'
                : runwayDays !== null
                  ? `~${runwayDays} day${runwayDays === 1 ? '' : 's'} lease cover`
                  : 'Available wallet balance'}
            </span>
            <ChevronRight size={14} style={{ color: '#94a3b8' }} />
          </div>
        </div>

        {/* KPI 2: Pending to Admin */}
        <div
          className={`dp-kpi-card ${totalPendingToAdmin > 0 ? 'is-alert' : ''}`}
          onClick={() => onNavigate && onNavigate(pendingInvoicesCount > 0 ? 'invoices' : 'wallet')}
        >
          <div className="dp-kpi-top">
            <span className="dp-kpi-label">{t('pendingToAdmin')}</span>
            <div className="dp-kpi-icon" style={{ background: totalPendingToAdmin > 0 ? '#fee2e2' : '#dcfce7', color: totalPendingToAdmin > 0 ? '#dc2626' : '#15803d' }}>
              <AlertTriangle size={16} />
            </div>
          </div>
          <div className="dp-kpi-value dp-tabular" style={{ color: totalPendingToAdmin > 0 ? '#dc2626' : '#15803d' }}>
            {formatInr(totalPendingToAdmin)}
          </div>
          <div className="dp-kpi-foot">
            <span className={`dp-pill ${totalPendingToAdmin > 0 ? 'dp-pill-red' : 'dp-pill-green'}`}>
              {totalPendingToAdmin > 0 ? t('paymentDue') : t('allCleared')}
            </span>
            <ChevronRight size={14} style={{ color: '#94a3b8' }} />
          </div>
        </div>

        {/* KPI 3: Today's Invoices */}
        <div
          className="dp-kpi-card"
          onClick={() => onNavigate && onNavigate('invoices')}
        >
          <div className="dp-kpi-top">
            <span className="dp-kpi-label">{t('todaysInvoices')}</span>
            <div className="dp-kpi-icon" style={{ background: '#e0f2fe', color: '#0284c7' }}>
              <Receipt size={16} />
            </div>
          </div>
          <div className="dp-kpi-value dp-tabular">
            {todayInvoices.length}
          </div>
          <div className="dp-kpi-foot">
            <span className={`dp-pill ${pendingInvoicesCount > 0 ? 'dp-pill-amber' : 'dp-pill-green'}`}>
              {pendingInvoicesCount > 0 ? `${pendingInvoicesCount} Pending` : 'All Settled'}
            </span>
            <ChevronRight size={14} style={{ color: '#94a3b8' }} />
          </div>
        </div>

        {/* KPI 4: Allocated Vehicle */}
        <div
          className="dp-kpi-card"
          onClick={() => onNavigate && onNavigate('vehicle')}
        >
          <div className="dp-kpi-top">
            <span className="dp-kpi-label">Allocated Vehicle</span>
            <div className="dp-kpi-icon" style={{ background: '#dcfce7', color: '#15803d' }}>
              <Car size={16} />
            </div>
          </div>
          <div className="dp-kpi-value" style={{ fontSize: '21px', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>
            {vehicle.registration || 'Unassigned'}
          </div>
          <div className="dp-kpi-foot">
            <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {vehicle.model || 'Fleet Vehicle'}
            </span>
            <ChevronRight size={14} style={{ color: '#94a3b8', flexShrink: 0 }} />
          </div>
        </div>
      </div>

      {/* 3. Balanced 2-Column Bento Workspace */}
      <div className="dp-bento-grid">
        {/* Left Column (7 cols): Billing & Vehicle Readiness */}
        <div className="dp-col-stack">
          {/* Today's Auto-Generated Invoices */}
          <div className="dp-card">
            <div className="dp-card-header">
              <div className="dp-card-title-wrap">
                <div className="dp-card-icon-badge" style={{ background: '#eff6ff', color: '#1d4ed8' }}>
                  <FileText size={15} />
                </div>
                <div>
                  <h3 className="dp-card-title">Today&apos;s Auto-Generated Invoices</h3>
                  <div className="dp-card-subtitle">
                    Daily lease billing · {formatShortDate(rentalSummary?.todayDate) !== '—' ? formatShortDate(rentalSummary?.todayDate) : 'Today'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="dp-link-btn"
                onClick={() => onNavigate && onNavigate('invoices')}
              >
                <span>Open Invoices</span>
                <ChevronRight size={14} />
              </button>
            </div>

            {todayInvoices.length > 0 ? (
              <div className="dp-tx-list">
                {todayInvoices.map((inv) => {
                  const paid = inv.status === 'Paid' || inv.status === 'Waived';
                  return (
                    <div key={inv.id || inv.invoiceNumber} className="dp-tx-row">
                      <div className="dp-tx-left">
                        <div
                          className="dp-tx-badge"
                          style={{
                            background: paid ? '#dcfce7' : '#fef3c7',
                            color: paid ? '#15803d' : '#b45309'
                          }}
                        >
                          <Receipt size={15} />
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div className="dp-tx-title" style={{ fontFamily: 'monospace' }}>
                            {inv.invoiceNumber || inv.id}
                          </div>
                          <div className="dp-tx-meta">
                            {inv.dealType || inv.category || 'Daily Rental'} · {formatShortDate(inv.invoiceDate)}
                          </div>
                        </div>
                      </div>
                      <div className="dp-tx-right">
                        <div className="dp-tx-amount dp-tabular" style={{ color: '#0f172a' }}>
                          {formatInr(inv.totalAmount)}
                        </div>
                        <div style={{ marginTop: '3px' }}>
                          <span className={`dp-pill ${paid ? 'dp-pill-green' : 'dp-pill-red'}`}>
                            {inv.status}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div style={{ padding: '20px 16px', background: '#f8fafc', borderRadius: '10px', border: '1px dashed #cbd5e1', fontSize: '12.5px', color: '#64748b', textAlign: 'center' }}>
                No invoice generated for today ({formatShortDate(rentalSummary?.todayDate) !== '—' ? formatShortDate(rentalSummary?.todayDate) : 'Today'}) yet.
              </div>
            )}
          </div>

          {/* Pre-Trip Vehicle Readiness & Inspection */}
          <div className="dp-card">
            <div className="dp-card-header">
              <div className="dp-card-title-wrap">
                <div className="dp-card-icon-badge" style={{ background: '#dcfce7', color: '#15803d' }}>
                  <Car size={15} />
                </div>
                <div>
                  <h3 className="dp-card-title">Pre-Trip Vehicle Inspection</h3>
                  <div className="dp-card-subtitle">
                    {vehicle.registration || 'Unassigned'} · {vehicle.fuelType || 'EV / CNG'}
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span className={`dp-pill ${readyCount === checklistItems.length ? 'dp-pill-green' : 'dp-pill-amber'}`}>
                  {readyCount}/{checklistItems.length} Ready
                </span>
                <button
                  type="button"
                  onClick={() => setChecklistOpen((v) => !v)}
                  className="dp-btn-outline"
                  style={{ padding: '5px 11px', fontSize: '11.5px' }}
                >
                  {checklistOpen ? 'Hide' : 'Checklist'}
                </button>
              </div>
            </div>

            <div className="dp-progress-track">
              <div
                className="dp-progress-fill"
                style={{
                  width: `${readyPct}%`,
                  background: readyCount === checklistItems.length ? '#16a34a' : '#f59e0b'
                }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '10px', fontSize: '12px', color: '#475569' }}>
              <span>
                {readyCount === checklistItems.length
                  ? 'All safety and vehicle readiness checks verified.'
                  : `${checklistItems.length - readyCount} check(s) remaining before shift start.`}
              </span>
              <button
                type="button"
                className="dp-link-btn"
                onClick={() => onNavigate && onNavigate('vehicle')}
              >
                <span>Vehicle Details</span>
                <ChevronRight size={13} />
              </button>
            </div>

            {checklistOpen && (
              <div className="dp-check-grid">
                {checklistItems.map((item) => {
                  const checked = Boolean(checklist[item.key]);
                  return (
                    <label
                      key={item.key}
                      className={`dp-check-item ${checked ? 'is-checked' : ''}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCheck(item.key)}
                      />
                      <span>{item.label}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right Column (5 cols): Recent Wallet Activity + Lease & Hub Support */}
        <div className="dp-col-stack">
          {/* Recent Wallet Activity */}
          <div className="dp-card">
            <div className="dp-card-header">
              <div className="dp-card-title-wrap">
                <div className="dp-card-icon-badge" style={{ background: '#dcfce7', color: '#15803d' }}>
                  <Clock size={15} />
                </div>
                <div>
                  <h3 className="dp-card-title">Recent Wallet Activity</h3>
                  <div className="dp-card-subtitle">Latest settled debits &amp; top-ups</div>
                </div>
              </div>
              <button
                type="button"
                className="dp-link-btn"
                onClick={() => onNavigate && onNavigate('wallet')}
              >
                <span>Open Wallet</span>
                <ChevronRight size={14} />
              </button>
            </div>

            {recentTx.length > 0 ? (
              <div className="dp-tx-list">
                {recentTx.map((tx, idx) => {
                  const amt = cleanText(tx.amount);
                  const isCredit = amt.startsWith('+') || String(tx.category || '').toLowerCase() === 'credit';
                  return (
                    <div key={tx.id || idx} className="dp-tx-row" style={{ padding: '9px 12px' }}>
                      <div className="dp-tx-left">
                        <div className={`dp-tx-badge ${isCredit ? 'is-credit' : 'is-debit'}`} style={{ width: '30px', height: '30px', fontSize: '14px' }}>
                          {isCredit ? '+' : '−'}
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div className="dp-tx-title" style={{ fontSize: '12.5px' }}>
                            {cleanText(tx.type || 'Transaction')}
                          </div>
                          <div className="dp-tx-meta" style={{ fontSize: '11px' }}>
                            {formatLedgerDate(tx.date)}
                          </div>
                        </div>
                      </div>
                      <div className="dp-tx-right">
                        <div className="dp-tx-amount dp-tabular" style={{ fontSize: '13.5px', color: isCredit ? '#16a34a' : '#dc2626' }}>
                          {amt}
                        </div>
                        <div className="dp-tx-status">
                          <CheckCircle2 size={10} style={{ color: '#16a34a' }} />
                          <span>{cleanText(tx.status || 'Settled')}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div style={{ padding: '20px 16px', background: '#f8fafc', borderRadius: '10px', border: '1px dashed #cbd5e1', fontSize: '12.5px', color: '#64748b', textAlign: 'center' }}>
                No recent wallet transactions recorded.
              </div>
            )}
          </div>

          {/* Commercial Terms & 24/7 Hub Support */}
          <div className="dp-card">
            <div className="dp-card-header">
              <div className="dp-card-title-wrap">
                <div className="dp-card-icon-badge" style={{ background: '#eff6ff', color: '#1d4ed8' }}>
                  <Shield size={15} />
                </div>
                <div>
                  <h3 className="dp-card-title">Lease Snapshot &amp; Hub Support</h3>
                  <div className="dp-card-subtitle">KYC vault &amp; 24/7 dispatch desk</div>
                </div>
              </div>
            </div>

            <div className="dp-kv-list" style={{ marginBottom: '14px' }}>
              <div className="dp-kv-row">
                <span className="dp-kv-label">Lease Plan</span>
                <span className="dp-kv-value">
                  {deal.type || 'Fixed Lease'}{deal.rate ? ` · ${cleanText(deal.rate)}` : ''}
                </span>
              </div>
              <div className="dp-kv-row">
                <span className="dp-kv-label">Security Deposit</span>
                <span className="dp-kv-value" style={{ color: '#15803d' }}>
                  {escrowAmount > 0 ? formatInr(escrowAmount) : '—'}
                </span>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => onNavigate && onNavigate('leaves')}
                className="dp-btn-outline"
                style={{ flex: 1, justifyContent: 'center' }}
              >
                <Calendar size={14} />
                <span>Leave Request</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate && onNavigate('kyc')}
                className="dp-btn-outline"
                style={{ flex: 1, justifyContent: 'center' }}
              >
                <User size={14} />
                <span>Driver Profile</span>
              </button>
              <a
                href="tel:+919818778654"
                style={{
                  flex: 1,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  padding: '8px 14px',
                  borderRadius: '9px',
                  background: '#fef2f2',
                  border: '1px solid #fecaca',
                  color: '#dc2626',
                  fontSize: '12.5px',
                  fontWeight: 750,
                  textDecoration: 'none'
                }}
              >
                <Phone size={13} />
                <span>SOS Call</span>
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
