import React, { useState, useEffect, useCallback } from 'react';
import {
  Car,
  CreditCard,
  FileText,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Phone,
  ChevronRight,
  TrendingUp,
  Receipt,
  RefreshCw,
  User
} from '../common/Icons';
import { fetchDriverRentalSummaryApi } from '../../services/api';

const formatInr = (num) => `₹${(Number(num) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export default function DriverDashboardOverview({
  driverUser,
  onNavigate,
  onToggleDuty,
  dutyStatus,
  onRefresh,
  refreshing
}) {
  const driver = driverUser || {};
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
  const outstanding = Number(wallet.outstandingDues || wallet.pendingLeaseDues || 0);
  const todayRapido = rentalSummary?.rapidoSummary?.today || { tripCount: 0, grossEarnings: 0, driverShare: 0, sikharShare: 0 };
  const activeLease = rentalSummary?.activeLease || null;
  const todayInvoices = rentalSummary?.todayInvoices || [];
  const allInvoices = rentalSummary?.invoices || driver.invoices || [];
  const pendingInvoicesCount = allInvoices.filter((i) => i.status !== 'Paid' && i.status !== 'Waived').length;
  const recentTx = Array.isArray(wallet.transactionHistory)
    ? wallet.transactionHistory.slice(0, 4)
    : Array.isArray(wallet.recentTransactions)
      ? wallet.recentTransactions.slice(0, 4)
      : [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {/* 1. Clean Hero Greeting Banner */}
      <div
        style={{
          background: 'linear-gradient(135deg, #07132e 0%, #0c204c 65%, #102a63 100%)',
          borderRadius: '16px',
          padding: '22px 24px',
          color: '#ffffff',
          border: '1px solid rgba(56, 189, 248, 0.25)',
          boxShadow: '0 8px 20px -6px rgba(2, 6, 23, 0.35)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '16px'
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '6px' }}>
            <span style={{ fontSize: '11px', fontWeight: 800, color: '#38bdf8', letterSpacing: '0.06em', textTransform: 'uppercase', background: 'rgba(56, 189, 248, 0.14)', padding: '3px 9px', borderRadius: '999px' }}>
              Sikhar Driver Console
            </span>
            <span style={{ fontSize: '11.5px', color: '#cbd5e1', fontFamily: 'monospace' }}>
              ID: {driver.id || 'DRV'} · {vehicle.registration || 'Unassigned'}
            </span>
          </div>
          <h2 style={{ margin: 0, fontSize: '22px', fontWeight: 850, color: '#ffffff' }}>
            Welcome back, {driver.name || 'Driver'}
          </h2>
          <p style={{ margin: '4px 0 0', fontSize: '13px', color: '#94a3b8' }}>
            {activeLease
              ? `Active ${activeLease.dealType || 'Lease'} (${activeLease.leaseNumber}) · Term: ${activeLease.startDate || '—'} to ${activeLease.endDate || 'Open'}`
              : deal.type
                ? `Plan: ${deal.type} · ${deal.rate || ''}`
                : 'Your live vehicle, earnings, wallet and rental invoices'}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={onToggleDuty}
            style={{
              padding: '8px 14px',
              borderRadius: '8px',
              border: 'none',
              background: dutyStatus === 'On Duty' ? '#16a34a' : '#f59e0b',
              color: '#ffffff',
              fontSize: '12.5px',
              fontWeight: 750,
              cursor: 'pointer'
            }}
          >
            {dutyStatus || 'On Duty'}
          </button>
          <button
            type="button"
            onClick={() => onNavigate && onNavigate('invoices')}
            style={{
              padding: '8px 14px',
              borderRadius: '8px',
              border: '1px solid rgba(255,255,255,0.22)',
              background: 'rgba(255,255,255,0.1)',
              color: '#ffffff',
              fontSize: '12.5px',
              fontWeight: 700,
              cursor: 'pointer'
            }}
          >
            Rental Invoices {pendingInvoicesCount > 0 ? `(${pendingInvoicesCount} Due)` : ''}
          </button>
          <button
            type="button"
            onClick={handleRefreshAll}
            disabled={refreshing}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '8px 12px',
              borderRadius: '8px',
              border: '1px solid rgba(255,255,255,0.2)',
              background: 'transparent',
              color: '#e2e8f0',
              fontSize: '12.5px',
              fontWeight: 650,
              cursor: 'pointer'
            }}
          >
            <RefreshCw size={13} className={refreshing ? 'spinning-icon' : ''} />
            <span>Sync</span>
          </button>
        </div>
      </div>

      {/* 2. 4 Clean KPI Cards */}
      <div className="driver-kpis-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))', gap: '14px' }}>
        <div
          onClick={() => onNavigate && onNavigate('invoices')}
          style={{
            background: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: '14px',
            padding: '16px 18px',
            cursor: 'pointer',
            boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
            <span style={{ fontSize: '11px', fontWeight: 750, color: '#64748b', textTransform: 'uppercase' }}>
              Today&apos;s Rapido Earnings
            </span>
            <TrendingUp size={16} style={{ color: '#7c3aed' }} />
          </div>
          <div style={{ fontSize: '24px', fontWeight: 850, color: '#0f172a' }}>
            {formatInr(todayRapido.driverShare)}
          </div>
          <div style={{ fontSize: '12px', color: '#64748b', marginTop: '3px' }}>
            {todayRapido.tripCount} trip{todayRapido.tripCount === 1 ? '' : 's'} · Gross {formatInr(todayRapido.grossEarnings)}
          </div>
        </div>

        <div
          onClick={() => onNavigate && onNavigate('wallet')}
          style={{
            background: '#ffffff',
            border: outstanding > 0 ? '1.5px solid #fecaca' : '1px solid #e2e8f0',
            borderRadius: '14px',
            padding: '16px 18px',
            cursor: 'pointer',
            boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
            <span style={{ fontSize: '11px', fontWeight: 750, color: '#64748b', textTransform: 'uppercase' }}>
              Spendable Wallet
            </span>
            <CreditCard size={16} style={{ color: '#2563eb' }} />
          </div>
          <div style={{ fontSize: '24px', fontWeight: 850, color: spendable > 0 ? '#16a34a' : '#0f172a' }}>
            {formatInr(spendable)}
          </div>
          <div style={{ fontSize: '12px', color: outstanding > 0 ? '#dc2626' : '#64748b', fontWeight: outstanding > 0 ? 700 : 500, marginTop: '3px' }}>
            {outstanding > 0 ? `Pending Dues: ${formatInr(outstanding)}` : 'No pending dues'}
          </div>
        </div>

        <div
          onClick={() => onNavigate && onNavigate('invoices')}
          style={{
            background: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: '14px',
            padding: '16px 18px',
            cursor: 'pointer',
            boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
            <span style={{ fontSize: '11px', fontWeight: 750, color: '#64748b', textTransform: 'uppercase' }}>
              Today&apos;s Invoices
            </span>
            <Receipt size={16} style={{ color: '#0284c7' }} />
          </div>
          <div style={{ fontSize: '24px', fontWeight: 850, color: '#0f172a' }}>
            {todayInvoices.length}
          </div>
          <div style={{ fontSize: '12px', color: '#64748b', marginTop: '3px' }}>
            {pendingInvoicesCount > 0 ? `${pendingInvoicesCount} pending payment` : 'All invoices settled'}
          </div>
        </div>

        <div
          onClick={() => onNavigate && onNavigate('vehicle')}
          style={{
            background: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: '14px',
            padding: '16px 18px',
            cursor: 'pointer',
            boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
            <span style={{ fontSize: '11px', fontWeight: 750, color: '#64748b', textTransform: 'uppercase' }}>
              Allocated Vehicle
            </span>
            <Car size={16} style={{ color: '#16a34a' }} />
          </div>
          <div style={{ fontSize: '20px', fontWeight: 850, color: '#0f172a', fontFamily: 'monospace' }}>
            {vehicle.registration || 'Unassigned'}
          </div>
          <div style={{ fontSize: '12px', color: '#64748b', marginTop: '4px' }}>
            {vehicle.model || 'Fleet Vehicle'}
          </div>
        </div>
      </div>

      {/* 3. Clean 2-Column Operational Grid */}
      <div className="driver-two-col-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: '16px' }}>
        {/* Left Column: Today's Auto-Generated Invoices + Vehicle Check */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ background: '#ffffff', borderRadius: '14px', border: '1px solid #e2e8f0', padding: '18px 20px', boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <FileText size={16} style={{ color: '#2563eb' }} />
                <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 800, color: '#0f172a' }}>
                  Today&apos;s Auto-Generated Invoices
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate && onNavigate('invoices')}
                style={{ background: 'none', border: 'none', color: '#2563eb', fontSize: '12px', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '3px' }}
              >
                <span>Open Invoices</span>
                <ChevronRight size={14} />
              </button>
            </div>

            {todayInvoices.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {todayInvoices.map((inv) => {
                  const paid = inv.status === 'Paid' || inv.status === 'Waived';
                  return (
                    <div
                      key={inv.id || inv.invoiceNumber}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '10px 12px',
                        borderRadius: '10px',
                        background: '#f8fafc',
                        border: '1px solid #e2e8f0'
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 750, fontSize: '13px', color: '#0f172a', fontFamily: 'monospace' }}>
                          {inv.invoiceNumber || inv.id}
                        </div>
                        <div style={{ fontSize: '11.5px', color: '#64748b' }}>
                          {inv.dealType || inv.category || 'Daily Rental'} · {inv.invoiceDate}
                        </div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div style={{ fontWeight: 800, fontSize: '13.5px', color: '#0f172a' }}>
                          {formatInr(inv.totalAmount)}
                        </div>
                        <span style={{
                          fontSize: '11px',
                          fontWeight: 700,
                          padding: '2px 8px',
                          borderRadius: '999px',
                          background: paid ? '#dcfce7' : '#fee2e2',
                          color: paid ? '#15803d' : '#dc2626'
                        }}>
                          {inv.status}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div style={{ padding: '16px', background: '#f8fafc', borderRadius: '10px', fontSize: '12.5px', color: '#64748b', textAlign: 'center' }}>
                No invoice generated for today ({rentalSummary?.todayDate || 'Today'}) yet.
              </div>
            )}
          </div>

          {/* Compact Vehicle & Pre-Trip Check */}
          <div style={{ background: '#ffffff', borderRadius: '14px', border: '1px solid #e2e8f0', padding: '18px 20px', boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Car size={16} style={{ color: '#16a34a' }} />
                <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 800, color: '#0f172a' }}>
                  Pre-Trip Vehicle Inspection
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setChecklistOpen((v) => !v)}
                style={{ background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1d4ed8', padding: '4px 10px', borderRadius: '6px', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer' }}
              >
                {checklistOpen ? 'Hide' : 'Checklist'}
              </button>
            </div>
            <div style={{ fontSize: '12.5px', color: '#475569' }}>
              Vehicle <strong>{vehicle.registration || 'Unassigned'}</strong> · {vehicle.fuelType || 'EV / CNG'} · {Object.values(checklist).filter(Boolean).length}/5 checks ready
            </div>
            {checklistOpen && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px', marginTop: '12px' }}>
                {[
                  { key: 'tyres', label: 'Tyres & Pressure' },
                  { key: 'brakes', label: 'Brakes & Handbrake' },
                  { key: 'lights', label: 'Headlights & Indicators' },
                  { key: 'battery', label: 'Battery / CNG Level' },
                  { key: 'cleanliness', label: 'Cabin Cleanliness' }
                ].map((item) => (
                  <label
                    key={item.key}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '7px',
                      fontSize: '12px',
                      fontWeight: 600,
                      color: '#0f172a',
                      background: '#f8fafc',
                      padding: '7px 10px',
                      borderRadius: '8px',
                      cursor: 'pointer'
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checklist[item.key]}
                      onChange={() => toggleCheck(item.key)}
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Recent Wallet Activity + Profile & Support */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ background: '#ffffff', borderRadius: '14px', border: '1px solid #e2e8f0', padding: '18px 20px', boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Clock size={16} style={{ color: '#16a34a' }} />
                <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 800, color: '#0f172a' }}>
                  Recent Wallet Activity
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate && onNavigate('wallet')}
                style={{ background: 'none', border: 'none', color: '#2563eb', fontSize: '12px', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '3px' }}
              >
                <span>Open Wallet</span>
                <ChevronRight size={14} />
              </button>
            </div>

            {recentTx.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {recentTx.map((tx, idx) => {
                  const amt = String(tx.amount || '');
                  const isCredit = amt.startsWith('+');
                  return (
                    <div
                      key={tx.id || idx}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '9px 12px',
                        borderRadius: '9px',
                        background: '#f8fafc',
                        border: '1px solid #f1f5f9',
                        fontSize: '12.5px'
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 700, color: '#0f172a' }}>{tx.type || 'Transaction'}</div>
                        <div style={{ fontSize: '11px', color: '#64748b' }}>{tx.date || '—'}</div>
                      </div>
                      <strong style={{ color: isCredit ? '#16a34a' : '#dc2626' }}>{amt}</strong>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div style={{ padding: '16px', background: '#f8fafc', borderRadius: '10px', fontSize: '12.5px', color: '#64748b', textAlign: 'center' }}>
                No recent wallet transactions recorded.
              </div>
            )}
          </div>

          <div style={{ background: '#ffffff', borderRadius: '14px', border: '1px solid #e2e8f0', padding: '18px 20px', boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '7px', fontSize: '14px', fontWeight: 800, color: '#0f172a' }}>
                <User size={15} style={{ color: '#2563eb' }} />
                <span>Driver Profile &amp; 24/7 Hub Support</span>
              </div>
              <div style={{ fontSize: '12px', color: '#64748b', marginTop: '3px' }}>
                View your KYC photos or contact Dispatch at +91 98187 78654
              </div>
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                onClick={() => onNavigate && onNavigate('kyc')}
                style={{ padding: '7px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#f8fafc', color: '#0f172a', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
              >
                Driver Profile
              </button>
              <a
                href="tel:+919818778654"
                style={{ padding: '7px 12px', borderRadius: '8px', background: '#fef2f2', border: '1px solid #fecaca', color: '#dc2626', fontSize: '12px', fontWeight: 750, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
              >
                <Phone size={12} />
                <span>SOS Call</span>
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
