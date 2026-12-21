import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Car,
  FileText,
  CheckCircle2,
  Clock,
  RefreshCw,
  Shield,
  Calendar,
  AlertTriangle
} from '../common/Icons';
import { fetchDriverRentalSummaryApi } from '../../services/api';
import {
  cleanText,
  formatInr,
  formatShortDate
} from './driverPortalUtils';
import './driverPortal.css';
import { useDriverLang } from './driverI18n';

const mapLeaseDisplayStatus = (status = '') => {
  const s = String(status || '').toLowerCase();
  if (s === 'active') return { label: 'Ongoing', pillClass: 'dp-pill-green', key: 'ongoing' };
  if (s === 'ended' || s === 'expired' || s === 'completed') return { label: 'Completed', pillClass: 'dp-pill-blue', key: 'completed' };
  if (s === 'cancelled') return { label: 'Cancelled', pillClass: 'dp-pill-red', key: 'completed' };
  if (s.includes('pending')) return { label: 'Pending', pillClass: 'dp-pill-amber', key: 'pending' };
  return { label: status || 'Assigned', pillClass: 'dp-pill-slate', key: 'other' };
};

export default function DriverVehicleView({ driverUser, onRefresh, refreshing }) {
  const driver = driverUser || {};
  const { t } = useDriverLang();
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [leaseFilter, setLeaseFilter] = useState('all');

  const loadSummary = useCallback(async () => {
    if (!driver.id && !driver.phone) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const res = await fetchDriverRentalSummaryApi(driver.id || '', driver.phone || '', driver.name || '');
      setSummary(res || null);
    } catch (err) {
      console.warn('Could not load driver leases:', err);
    } finally {
      setLoading(false);
    }
  }, [driver.id, driver.phone, driver.name]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  const handleSync = async () => {
    await loadSummary();
    if (onRefresh) await onRefresh();
  };

  // Detect if Admin has assigned a replacement or temporary vehicle for today
  const todayVehicle = driver.todayVehicle || (driver.temporaryAssignment?.isTemporary ? {
    registration: driver.temporaryAssignment.assignedVehicle?.registration,
    model: driver.temporaryAssignment.assignedVehicle?.model,
    type: driver.temporaryAssignment.assignedVehicle?.type,
    reason: driver.temporaryAssignment.reason,
    durationDays: driver.temporaryAssignment.durationDays,
    endDate: driver.temporaryAssignment.endDate,
    expectedReturnDate: driver.temporaryAssignment.expectedReturnDate,
    assignedAt: driver.temporaryAssignment.startDate,
    originalVehicle: driver.temporaryAssignment.originalVehicle
  } : null);

  const activeMaintTicket = (driver.activeMaintenanceTickets || []).find((t) => t.maintenanceState?.active || t.swapAssignment?.active) || null;
  const isTodayChanged = Boolean(todayVehicle && todayVehicle.registration);
  const showMaintenanceNotice = isTodayChanged || Boolean(activeMaintTicket);
  const regularVehicle = driver.vehicle || {
    registration: 'Unassigned',
    model: 'Fleet Vehicle',
    type: 'EV',
    status: 'Assigned'
  };

  const activeVehicle = isTodayChanged ? {
    registration: todayVehicle.registration,
    model: todayVehicle.model || regularVehicle.model || 'Fleet Vehicle',
    type: todayVehicle.type || regularVehicle.type || 'EV',
    status: 'Today Replacement'
  } : regularVehicle;

  const summaryLeases = summary?.leases;
  const allLeases = useMemo(() => {
    const raw = Array.isArray(summaryLeases) && summaryLeases.length > 0
      ? summaryLeases
      : driver.activeLease
        ? [driver.activeLease]
        : [];
    const rank = (l) => {
      const k = mapLeaseDisplayStatus(l?.status).key;
      if (k === 'ongoing') return 0;
      if (k === 'pending') return 1;
      return 2;
    };
    return [...raw].sort((a, b) => {
      const rDiff = rank(a) - rank(b);
      if (rDiff !== 0) return rDiff;
      return String(b?.startDate || '').localeCompare(String(a?.startDate || ''));
    });
  }, [summaryLeases, driver.activeLease]);

  const ongoingLeases = useMemo(
    () => allLeases.filter((l) => mapLeaseDisplayStatus(l.status).key === 'ongoing'),
    [allLeases]
  );
  const completedLeases = useMemo(
    () => allLeases.filter((l) => mapLeaseDisplayStatus(l.status).key === 'completed'),
    [allLeases]
  );
  const pendingLeases = useMemo(
    () => allLeases.filter((l) => mapLeaseDisplayStatus(l.status).key === 'pending'),
    [allLeases]
  );

  const filteredLeases = useMemo(() => {
    if (leaseFilter === 'all') return allLeases;
    return allLeases.filter((l) => mapLeaseDisplayStatus(l.status).key === leaseFilter);
  }, [allLeases, leaseFilter]);

  const currentLease =
    ongoingLeases[0] ||
    pendingLeases[0] ||
    (summary?.activeLease && mapLeaseDisplayStatus(summary.activeLease.status).key !== 'completed'
      ? summary.activeLease
      : null) ||
    null;
  const hasAssignedRegularVehicle = Boolean(regularVehicle.registration && regularVehicle.registration !== 'Unassigned');
  const displayPrimaryVehicle = currentLease
    ? {
        registration: currentLease.vehicleRegistration || regularVehicle.registration || activeVehicle.registration,
        model: currentLease.vehicleModel || regularVehicle.model || activeVehicle.model,
        type: currentLease.vehicleType || regularVehicle.type || activeVehicle.type,
        status: mapLeaseDisplayStatus(currentLease.status).label
      }
    : hasAssignedRegularVehicle
      ? regularVehicle
      : isTodayChanged
        ? activeVehicle
        : regularVehicle;
  const approvedLeaves = Array.isArray(summary?.approvedLeaveDates) ? summary.approvedLeaveDates : [];

  return (
    <div className="dp-page">
      {/* 1. Top Page Header */}
      <div className="dp-subpage-bar">
        <div>
          <div className="dp-eyebrow">Lease Agreements &amp; Fleet Allocation</div>
          <h2 className="dp-page-title">{t('assignedLeasesHeading')}</h2>
          <p className="dp-page-desc">
            {t('assignedLeasesSub')}
          </p>
        </div>

        <button
          type="button"
          className="dp-btn-primary"
          onClick={handleSync}
          disabled={loading || refreshing}
        >
          <RefreshCw size={14} className={loading || refreshing ? 'spinning-icon' : ''} />
          <span>{loading || refreshing ? t('syncing') : t('syncLeases')}</span>
        </button>
      </div>

      {/* Maintenance & Temporary Replacement Car Banner */}
      {showMaintenanceNotice && (
        <div
          style={{
            background: '#fffbeb',
            border: '1px solid #f59e0b',
            borderRadius: '12px',
            padding: '12px 16px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '10px'
          }}
        >
          <div>
            <strong style={{ fontSize: '13.5px', color: '#92400e' }}>
              {isTodayChanged
                ? `Replacement Vehicle Assigned: ${todayVehicle.registration}${todayVehicle.model ? ` (${todayVehicle.model})` : ''}`
                : `Vehicle ${activeMaintTicket?.vehicle || regularVehicle.registration} is in ${activeMaintTicket?.maintenanceState?.severity || ''} Maintenance`}
            </strong>
            <div style={{ fontSize: '12px', color: '#b45309', marginTop: '2px' }}>
              {isTodayChanged ? (
                <>
                  Regular Lease Car: <strong>{todayVehicle.originalVehicle?.registration || regularVehicle.registration}</strong>
                  {(todayVehicle.expectedReturnDate || activeMaintTicket?.maintenanceState?.expectedReturnDate) && (
                    <> (in maintenance till {formatShortDate(todayVehicle.expectedReturnDate || activeMaintTicket?.maintenanceState?.expectedReturnDate)})</>
                  )}
                  {todayVehicle.durationDays && (
                    <> · Swap usage: <strong>Day {todayVehicle.daysUsed || 1} of {todayVehicle.durationDays}</strong></>
                  )}
                  {' · '}
                  {todayVehicle.reason || 'Temporary replacement'}
                </>
              ) : (
                <>
                  Workshop: <strong>{activeMaintTicket?.maintenanceState?.workshop || 'Hub Workshop'}</strong> · Est. {activeMaintTicket?.maintenanceState?.estimatedDays || 1} day(s)
                  {activeMaintTicket?.maintenanceState?.expectedReturnDate ? ` (expected till ${formatShortDate(activeMaintTicket.maintenanceState.expectedReturnDate)})` : ''}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2. Summary KPI Cards */}
      <div className="dp-wallet-cards">
        <div className="dp-wallet-stat-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="dp-kpi-label">{t('ongoingLease')}</span>
            <span className={`dp-pill ${ongoingLeases.length > 0 ? 'dp-pill-green' : 'dp-pill-slate'}`}>
              {ongoingLeases.length > 0 ? '● Ongoing' : 'None Active'}
            </span>
          </div>
          <div className="dp-tabular" style={{ fontSize: '28px', fontWeight: 900, color: '#0f172a' }}>
            {ongoingLeases.length}
          </div>
          <div style={{ fontSize: '12px', color: '#64748b' }}>
            {currentLease && mapLeaseDisplayStatus(currentLease.status).key === 'ongoing'
              ? `${currentLease.leaseNumber} · ${currentLease.vehicleRegistration}`
              : 'No ongoing lease right now'}
          </div>
        </div>

        <div className="dp-wallet-stat-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="dp-kpi-label">{t('completedLeases')}</span>
            <span className="dp-pill dp-pill-blue">History</span>
          </div>
          <div className="dp-tabular" style={{ fontSize: '28px', fontWeight: 900, color: '#1d4ed8' }}>
            {completedLeases.length}
          </div>
          <div style={{ fontSize: '12px', color: '#64748b' }}>
            Previously ended &amp; completed vehicle leases
          </div>
        </div>

        <div className="dp-wallet-stat-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="dp-kpi-label">Total Assigned Leases</span>
            <span className="dp-pill dp-pill-slate">All Time</span>
          </div>
          <div className="dp-tabular" style={{ fontSize: '28px', fontWeight: 900, color: '#0f172a' }}>
            {allLeases.length}
          </div>
          <div style={{ fontSize: '12px', color: '#64748b' }}>
            Current &amp; historical fleet contracts
          </div>
        </div>
      </div>

      {/* 3. Current / Allocated Vehicle & Lease Snapshot */}
      <div className="dp-card">
        <div className="dp-card-header">
          <div className="dp-card-title-wrap">
            <div className="dp-card-icon-badge" style={{ background: '#eff6ff', color: '#1d4ed8' }}>
              <Car size={15} />
            </div>
            <div>
              <h3 className="dp-card-title">
                {currentLease
                  ? `${currentLease.leaseNumber} · Allocated Vehicle Details`
                  : hasAssignedRegularVehicle
                    ? 'Current Assigned Vehicle'
                    : isTodayChanged
                      ? 'Active Replacement Vehicle'
                      : 'Allocated Vehicle Asset'}
              </h3>
              <div className="dp-card-subtitle">
                Hub: {driver.city || 'Operations Hub'}
                {currentLease
                  ? ` · ${currentLease.dealType || 'Commercial Lease'}`
                  : hasAssignedRegularVehicle
                    ? ' · Direct Driver Vehicle Allocation'
                    : isTodayChanged
                      ? ' · Temporary Swap Allocation'
                      : ' · No active vehicle assigned'}
              </div>
            </div>
          </div>

          {currentLease ? (
            <span className={`dp-pill ${mapLeaseDisplayStatus(currentLease.status).pillClass}`}>
              {mapLeaseDisplayStatus(currentLease.status).label}
            </span>
          ) : (
            <span className={`dp-pill ${hasAssignedRegularVehicle || isTodayChanged ? 'dp-pill-green' : 'dp-pill-slate'}`}>
              {hasAssignedRegularVehicle ? (driver.status || 'Assigned') : isTodayChanged ? 'Swap Active' : 'Unassigned'}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '14px', marginBottom: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px', flexWrap: 'wrap' }}>
            <div style={{ fontSize: '24px', fontWeight: 900, color: '#0f172a', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>
              {displayPrimaryVehicle.registration || 'Unassigned'}
            </div>
            <span style={{ fontSize: '14px', color: '#475569', fontWeight: 650 }}>
              {displayPrimaryVehicle.model || 'Commercial Fleet Vehicle'}
            </span>
            <span className="dp-pill dp-pill-slate">
              {displayPrimaryVehicle.type || 'EV'}
            </span>
          </div>

          {approvedLeaves.length > 0 && (
            <span className="dp-pill dp-pill-green">
              {approvedLeaves.length} Approved Leave Day{approvedLeaves.length === 1 ? '' : 's'}
            </span>
          )}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))', gap: '10px' }}>
          {[
            {
              label: 'Lease Term',
              val: currentLease
                ? `${formatShortDate(currentLease.startDate)} – ${currentLease.endDate ? formatShortDate(currentLease.endDate) : 'Open'}`
                : '—'
            },
            {
              label: 'Deal Plan / Rate',
              val: currentLease
                ? (String(currentLease.dealType || '').toLowerCase().includes('revenue')
                    ? `Share ${currentLease.driverSharePercent || 75}% / ${currentLease.sikharSharePercent || 25}%`
                    : `${formatInr(currentLease.rateAmount || currentLease.dailyRate || 0)} / ${currentLease.billingFrequency || 'Daily'}`)
                : cleanText(driver.deal?.rate || '—')
            },
            {
              label: 'Security Deposit',
              val: currentLease
                ? `${formatInr(currentLease.securityDeposit || 0)} (${cleanText(currentLease.depositStatus || 'Security Deposit Held')})`
                : cleanText(driver.deal?.deposit || '—')
            },
            {
              label: 'Powertrain & Fitness',
              val: `${(activeVehicle.type || currentLease?.vehicleType) === 'CNG' ? 'BS-VI CNG' : 'Electric Commercial'} · RTO Valid`
            }
          ].map((item) => (
            <div key={item.label} className="dp-kv-row" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: '3px' }}>
              <span className="dp-kv-label" style={{ fontSize: '10.5px', textTransform: 'uppercase' }}>{item.label}</span>
              <span className="dp-kv-value" style={{ textAlign: 'left', fontSize: '13px' }}>{item.val}</span>
            </div>
          ))}
        </div>
      </div>

      {/* 4. Complete Assigned Leases History (Ongoing + Completed/Past) */}
      <div className="dp-card">
        <div className="dp-card-header">
          <div className="dp-card-title-wrap">
            <div className="dp-card-icon-badge" style={{ background: '#dcfce7', color: '#15803d' }}>
              <FileText size={15} />
            </div>
            <div>
              <h3 className="dp-card-title">All Assigned Leases ({allLeases.length})</h3>
              <div className="dp-card-subtitle">
                Vehicle assignments with start date, end date, and status
              </div>
            </div>
          </div>

          <div className="dp-segmented">
            {[
              { id: 'all', label: `All (${allLeases.length})` },
              { id: 'ongoing', label: `Ongoing (${ongoingLeases.length})` },
              { id: 'completed', label: `Completed (${completedLeases.length})` },
              { id: 'pending', label: `Pending (${pendingLeases.length})` }
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setLeaseFilter(tab.id)}
                className={`dp-seg-btn ${leaseFilter === tab.id ? 'is-active' : ''}`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="dp-tx-list">
          {filteredLeases.map((lease) => {
            const st = mapLeaseDisplayStatus(lease.status);
            const isRev = String(lease.dealType || '').toLowerCase().includes('revenue');
            const rateText = isRev
              ? `Rapido Share (${lease.driverSharePercent || 75}% / ${lease.sikharSharePercent || 25}%)`
              : `${formatInr(lease.rateAmount || lease.dailyRate || 0)} / ${lease.billingFrequency || 'Daily'}`;

            return (
              <div
                key={lease.id || lease.leaseNumber}
                className="dp-tx-row"
                style={{ alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}
              >
                <div className="dp-tx-left" style={{ minWidth: '220px' }}>
                  <div
                    className="dp-tx-badge"
                    style={{
                      background: st.key === 'ongoing' ? '#dcfce7' : st.key === 'completed' ? '#eff6ff' : '#fef3c7',
                      color: st.key === 'ongoing' ? '#15803d' : st.key === 'completed' ? '#1d4ed8' : '#b45309'
                    }}
                  >
                    {st.key === 'ongoing' ? <CheckCircle2 size={16} /> : st.key === 'completed' ? <Shield size={15} /> : <Clock size={15} />}
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="dp-tx-title" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span style={{ fontFamily: 'monospace' }}>{lease.leaseNumber || lease.id}</span>
                      <span>·</span>
                      <span>{lease.dealType || 'Fixed Lease'}</span>
                    </div>
                    <div className="dp-tx-meta" style={{ marginTop: '4px', display: 'flex', flexWrap: 'wrap', gap: '10px', color: '#334155' }}>
                      <span>
                        <Car size={12} style={{ verticalAlign: 'text-bottom', marginRight: '4px', color: '#2563eb' }} />
                        <strong style={{ fontFamily: 'monospace' }}>{lease.vehicleRegistration || 'Unassigned'}</strong>
                        {lease.vehicleModel ? ` (${lease.vehicleModel})` : ''}
                      </span>
                      <span>
                        <Calendar size={12} style={{ verticalAlign: 'text-bottom', marginRight: '4px', color: '#64748b' }} />
                        Start: <strong>{formatShortDate(lease.startDate)}</strong> → End: <strong>{lease.endDate ? formatShortDate(lease.endDate) : 'Open'}</strong>
                      </span>
                    </div>
                    <div className="dp-tx-meta" style={{ marginTop: '3px' }}>
                      {rateText} · Deposit: {formatInr(lease.securityDeposit || 0)} ({cleanText(lease.depositStatus || 'Security Deposit Held')})
                    </div>
                  </div>
                </div>

                <div className="dp-tx-right" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px' }}>
                  <span className={`dp-pill ${st.pillClass}`}>{st.label}</span>
                  {lease.endReason && st.key === 'completed' && (
                    <span style={{ fontSize: '10.5px', color: '#64748b' }}>{cleanText(lease.endReason)}</span>
                  )}
                </div>
              </div>
            );
          })}

          {filteredLeases.length === 0 && (
            <div style={{ padding: '28px 16px', textAlign: 'center', color: '#94a3b8', fontSize: '12.5px', background: '#f8fafc', borderRadius: '10px', border: '1px dashed #cbd5e1' }}>
              <AlertTriangle size={18} style={{ marginBottom: '6px', opacity: 0.6 }} />
              <div>No {leaseFilter === 'all' ? '' : `${leaseFilter} `}lease agreements found for your profile.</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
