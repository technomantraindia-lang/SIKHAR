import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  RefreshCw,
  AlertTriangle,
  Shield,
  FileText
} from '../common/Icons';
import {
  fetchDriverRentalSummaryApi,
  createRentalLeaveApi
} from '../../services/api';
import {
  cleanText,
  formatInr,
  formatShortDate
} from './driverPortalUtils';
import './driverPortal.css';
import { useDriverLang } from './driverI18n';

const LEAVE_REASONS = [
  'Personal / Family',
  'Medical / Health',
  'Family Emergency',
  'Out of Station',
  'Other'
];

const countDaysBetween = (startStr, endStr) => {
  if (!startStr) return 0;
  const s = new Date(`${startStr}T00:00:00Z`);
  const e = new Date(`${(endStr || startStr)}T00:00:00Z`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e < s) return 0;
  return Math.floor((e - s) / (24 * 60 * 60 * 1000)) + 1;
};

export default function DriverLeavesView({ driverUser, onRefresh, refreshing }) {
  const driver = driverUser || {};
  const { t } = useDriverLang();
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState(null);
  const [statusFilter, setStatusFilter] = useState('all');

  const todayIso = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const [startDate, setStartDate] = useState(todayIso);
  const [endDate, setEndDate] = useState(todayIso);
  const [reason, setReason] = useState('Personal / Family');
  const [notes, setNotes] = useState('');

  const loadSummary = useCallback(async () => {
    if (!driver.id && !driver.phone) return;
    try {
      setLoading(true);
      const res = await fetchDriverRentalSummaryApi(driver.id || '', driver.phone || '', driver.name || '');
      setSummary(res || null);
    } catch (err) {
      console.warn('Could not load driver leave summary:', err);
    } finally {
      setLoading(false);
    }
  }, [driver.id, driver.phone, driver.name]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  const activeLease = summary?.activeLease || driver.activeLease || null;
  const isRevShare = Boolean(activeLease && String(activeLease.dealType || '').toLowerCase().includes('revenue'));
  const isFixedLease = Boolean(activeLease && !isRevShare);
  const dailyRate = Number(activeLease?.rateAmount || 0);
  const leaseMinDate = activeLease?.startDate ? String(activeLease.startDate).slice(0, 10) : '';
  const leaseMaxDate = activeLease?.endDate ? String(activeLease.endDate).slice(0, 10) : '';

  const leaves = useMemo(() => (Array.isArray(summary?.leaves) ? summary.leaves : []), [summary?.leaves]);
  const approvedLeaves = useMemo(
    () => leaves.filter((lv) => String(lv.status || '').toLowerCase() === 'approved'),
    [leaves]
  );
  const pendingLeaves = useMemo(
    () => leaves.filter((lv) => String(lv.status || '').toLowerCase() === 'pending'),
    [leaves]
  );

  const totalApprovedDays = approvedLeaves.reduce(
    (s, lv) => s + Number(lv.daysCount || (lv.dates || []).length || 0),
    0
  );
  const totalExemptedAmount = approvedLeaves.reduce(
    (s, lv) => s + Number(lv.waivedAmount || Number(lv.dailyRate || dailyRate) * Number(lv.daysCount || 0)),
    0
  );

  const filteredLeaves = useMemo(() => {
    if (statusFilter === 'all') return leaves;
    return leaves.filter((lv) => String(lv.status || '').toLowerCase() === statusFilter);
  }, [leaves, statusFilter]);

  const selectedDaysCount = countDaysBetween(startDate, endDate);
  const estimatedExempt = selectedDaysCount * dailyRate;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!isFixedLease) return;
    if (!startDate || !endDate || startDate > endDate) {
      setNotice({ type: 'error', text: 'End date must be on or after start date.' });
      return;
    }

    try {
      setSubmitting(true);
      setNotice(null);
      const res = await createRentalLeaveApi({
        leaseId: activeLease.id,
        leaseNumber: activeLease.leaseNumber,
        driverId: driver.id,
        driverPhone: driver.phone,
        driverName: driver.name,
        startDate,
        endDate,
        reason,
        notes,
        source: 'driver'
      });
      setNotice({
        type: 'success',
        text: res?.message || 'Leave request submitted for Fleet Admin approval.'
      });
      setNotes('');
      await loadSummary();
      if (onRefresh) await onRefresh();
    } catch (err) {
      setNotice({
        type: 'error',
        text: err.message || 'Could not submit leave request.'
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSync = async () => {
    await loadSummary();
    if (onRefresh) await onRefresh();
  };

  return (
    <div className="dp-page">
      {/* Header Strip */}
      <div className="dp-subpage-bar">
        <div>
          <div className="dp-eyebrow">Lease Attendance &amp; Leave Exemptions</div>
          <h2 className="dp-page-title">{t('leaves')}</h2>
          <p className="dp-page-desc">
            Request leave days on your Fixed Lease — approved leave dates are exempted from daily lease billing
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {activeLease && (
            <span className={`dp-pill ${isFixedLease ? 'dp-pill-blue' : 'dp-pill-slate'}`}>
              {activeLease.dealType || 'Fixed Lease'} · {activeLease.leaseNumber}
            </span>
          )}
          <button
            type="button"
            className="dp-btn-primary"
            onClick={handleSync}
            disabled={loading || refreshing}
          >
            <RefreshCw size={14} className={loading || refreshing ? 'spinning-icon' : ''} />
            <span>{loading || refreshing ? 'Syncing...' : 'Sync Leaves'}</span>
          </button>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="dp-wallet-cards">
        <div className="dp-wallet-stat-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="dp-kpi-label">Approved Leave Days</span>
            <span className={`dp-pill ${summary?.todayOnLeave ? 'dp-pill-amber' : 'dp-pill-green'}`}>
              {summary?.todayOnLeave ? 'On Leave Today' : 'Fixed Lease'}
            </span>
          </div>
          <div className="dp-tabular" style={{ fontSize: '30px', fontWeight: 900, color: '#0f172a' }}>
            {totalApprovedDays} <span style={{ fontSize: '14px', fontWeight: 700, color: '#64748b' }}>day{totalApprovedDays === 1 ? '' : 's'}</span>
          </div>
          <div style={{ fontSize: '12px', color: '#64748b' }}>
            No daily lease rent cut on approved leave dates
          </div>
        </div>

        <div className="dp-wallet-stat-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="dp-kpi-label">Pending Requests</span>
            <span className={`dp-pill ${pendingLeaves.length > 0 ? 'dp-pill-amber' : 'dp-pill-slate'}`}>
              {pendingLeaves.length > 0 ? 'Awaiting Admin' : 'None Pending'}
            </span>
          </div>
          <div className="dp-tabular" style={{ fontSize: '30px', fontWeight: 900, color: pendingLeaves.length > 0 ? '#b45309' : '#0f172a' }}>
            {pendingLeaves.length}
          </div>
          <div style={{ fontSize: '12px', color: '#64748b' }}>
            Sent directly to Sikhar Fleet Admin for review
          </div>
        </div>

        <div className="dp-wallet-stat-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="dp-kpi-label">Lease Rent Exempted</span>
            <span className="dp-pill dp-pill-blue">Saved</span>
          </div>
          <div className="dp-tabular" style={{ fontSize: '30px', fontWeight: 900, color: '#15803d' }}>
            {formatInr(totalExemptedAmount)}
          </div>
          <div style={{ fontSize: '12px', color: '#64748b' }}>
            {dailyRate > 0 ? `Lease rate: ${formatInr(dailyRate)} / day` : 'Auto-exempted on approved dates'}
          </div>
        </div>
      </div>

      {notice && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '11px',
            fontSize: '13px',
            fontWeight: 650,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '10px',
            background: notice.type === 'error' ? '#fef2f2' : '#f0fdf4',
            color: notice.type === 'error' ? '#b91c1c' : '#15803d',
            border: `1px solid ${notice.type === 'error' ? '#fecaca' : '#bbf7d0'}`
          }}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', fontWeight: 800 }}
          >
            ✕
          </button>
        </div>
      )}

      {/* Rapido / No Fixed Lease Notice */}
      {!loading && !isFixedLease && (
        <div
          className="dp-card"
          style={{
            background: 'linear-gradient(135deg, #eff6ff 0%, #f8fafc 100%)',
            borderColor: '#bfdbfe',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '12px'
          }}
        >
          <div className="dp-card-icon-badge" style={{ background: '#dbeafe', color: '#1d4ed8', marginTop: '2px' }}>
            <Shield size={16} />
          </div>
          <div>
            <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 800, color: '#1e3a8a' }}>
              {isRevShare
                ? 'Rapido / Revenue Share Plan — No Leave Request Required'
                : 'No Active Fixed Lease Assigned'}
            </h3>
            <p style={{ margin: '5px 0 0', fontSize: '12.5px', color: '#334155', lineHeight: 1.55 }}>
              {isRevShare
                ? 'Your vehicle is on a daily Rapido / Revenue Share plan. Billing only happens on days when you complete trips—if you take a day off, no daily rental is charged.'
                : 'Leave requests apply only to active Fixed Lease agreements. Contact Fleet Dispatch if your lease has not been activated yet.'}
            </p>
          </div>
        </div>
      )}

      {/* Main 2-Column Workspace */}
      <div className="dp-wallet-workspace">
        {/* Left: Apply for Leave Form (Fixed Lease only) */}
        <div className="dp-col-stack">
          <div className="dp-card">
            <div className="dp-card-header">
              <div className="dp-card-title-wrap">
                <div className="dp-card-icon-badge" style={{ background: '#eff6ff', color: '#1d4ed8' }}>
                  <Calendar size={15} />
                </div>
                <div>
                  <h3 className="dp-card-title">Request Lease Leave</h3>
                  <div className="dp-card-subtitle">
                    {isFixedLease
                      ? `${activeLease.leaseNumber} · ${formatShortDate(activeLease.startDate)} – ${formatShortDate(activeLease.endDate)}`
                      : 'Fixed Lease drivers only'}
                  </div>
                </div>
              </div>
            </div>

            {isFixedLease ? (
              <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#475569', marginBottom: '5px' }}>
                      From Date
                    </label>
                    <input
                      type="date"
                      value={startDate}
                      min={leaseMinDate || undefined}
                      max={leaseMaxDate || undefined}
                      onChange={(e) => {
                        const val = e.target.value;
                        setStartDate(val);
                        if (endDate < val) setEndDate(val);
                      }}
                      required
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: '1px solid #cbd5e1',
                        fontSize: '12.5px',
                        color: '#0f172a',
                        background: '#f8fafc'
                      }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#475569', marginBottom: '5px' }}>
                      To Date
                    </label>
                    <input
                      type="date"
                      value={endDate}
                      min={startDate || leaseMinDate || undefined}
                      max={leaseMaxDate || undefined}
                      onChange={(e) => setEndDate(e.target.value)}
                      required
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: '1px solid #cbd5e1',
                        fontSize: '12.5px',
                        color: '#0f172a',
                        background: '#f8fafc'
                      }}
                    />
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#475569', marginBottom: '5px' }}>
                    Leave Reason
                  </label>
                  <select
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '9px 10px',
                      borderRadius: '8px',
                      border: '1px solid #cbd5e1',
                      fontSize: '12.5px',
                      color: '#0f172a',
                      background: '#f8fafc'
                    }}
                  >
                    {LEAVE_REASONS.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '11.5px', fontWeight: 700, color: '#475569', marginBottom: '5px' }}>
                    Additional Notes (Optional)
                  </label>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Reason details for Fleet Admin..."
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      border: '1px solid #cbd5e1',
                      fontSize: '12.5px',
                      color: '#0f172a',
                      background: '#f8fafc',
                      resize: 'vertical'
                    }}
                  />
                </div>

                <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '10px', padding: '10px 12px', fontSize: '12px', color: '#166534' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 750 }}>
                    <span>Selected Leave Duration</span>
                    <span>{selectedDaysCount} day{selectedDaysCount === 1 ? '' : 's'}</span>
                  </div>
                  {dailyRate > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '4px', fontSize: '11.5px' }}>
                      <span>Lease Rent Not Cut (Once Approved)</span>
                      <strong>{formatInr(estimatedExempt)}</strong>
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  className="dp-btn-primary"
                  disabled={submitting || selectedDaysCount <= 0}
                  style={{ width: '100%', justifyContent: 'center', padding: '10px 16px' }}
                >
                  {submitting ? 'Submitting Request...' : 'Submit Leave Request to Admin'}
                </button>
              </form>
            ) : (
              <div style={{ padding: '18px 14px', background: '#f8fafc', borderRadius: '10px', fontSize: '12.5px', color: '#64748b', textAlign: 'center' }}>
                Leave application is disabled because you are not on an active Fixed Lease plan.
              </div>
            )}
          </div>
        </div>

        {/* Right: Leave History & Status */}
        <div className="dp-card">
          <div className="dp-card-header">
            <div className="dp-card-title-wrap">
              <div className="dp-card-icon-badge" style={{ background: '#dcfce7', color: '#15803d' }}>
                <FileText size={15} />
              </div>
              <div>
                <h3 className="dp-card-title">Your Leave &amp; Absence History</h3>
                <div className="dp-card-subtitle">
                  {filteredLeaves.length} record{filteredLeaves.length === 1 ? '' : 's'}
                </div>
              </div>
            </div>

            <div className="dp-segmented">
              {[
                { id: 'all', label: `All (${leaves.length})` },
                { id: 'approved', label: 'Approved' },
                { id: 'pending', label: 'Pending' },
                { id: 'rejected', label: 'Rejected' }
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`dp-seg-btn ${statusFilter === tab.id ? 'is-active' : ''}`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="dp-tx-list">
            {filteredLeaves.map((lv) => {
              const st = String(lv.status || 'Pending').toLowerCase();
              const isApproved = st === 'approved';
              const isRejected = st === 'rejected';
              const pillClass = isApproved ? 'dp-pill-green' : isRejected ? 'dp-pill-red' : 'dp-pill-amber';
              const sameDay = lv.startDate === lv.endDate;
              const dateRangeText = sameDay
                ? formatShortDate(lv.startDate)
                : `${formatShortDate(lv.startDate)} – ${formatShortDate(lv.endDate)}`;

              return (
                <div key={lv.id} className="dp-tx-row" style={{ alignItems: 'flex-start' }}>
                  <div className="dp-tx-left">
                    <div
                      className="dp-tx-badge"
                      style={{
                        background: isApproved ? '#dcfce7' : isRejected ? '#fee2e2' : '#fef3c7',
                        color: isApproved ? '#15803d' : isRejected ? '#dc2626' : '#b45309'
                      }}
                    >
                      {isApproved ? <CheckCircle2 size={16} /> : isRejected ? <AlertTriangle size={15} /> : <Clock size={15} />}
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="dp-tx-title">
                        {dateRangeText} · {lv.daysCount} day{lv.daysCount === 1 ? '' : 's'}
                      </div>
                      <div className="dp-tx-meta">
                        {cleanText(lv.reason)}
                        {lv.source === 'admin' ? ' · Marked Absent by Admin' : ''}
                        {lv.notes ? ` · "${cleanText(lv.notes)}"` : ''}
                      </div>
                      {lv.adminNote && (
                        <div style={{ fontSize: '11px', color: '#475569', marginTop: '3px' }}>
                          Admin: {cleanText(lv.adminNote)}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="dp-tx-right">
                    <span className={`dp-pill ${pillClass}`}>{lv.status}</span>
                    {isApproved && Number(lv.waivedAmount || 0) > 0 && (
                      <div style={{ fontSize: '11px', fontWeight: 700, color: '#15803d', marginTop: '4px' }}>
                        {formatInr(lv.waivedAmount)} exempted
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {filteredLeaves.length === 0 && (
              <div style={{ padding: '28px 16px', textAlign: 'center', color: '#94a3b8', fontSize: '12.5px', background: '#f8fafc', borderRadius: '10px', border: '1px dashed #cbd5e1' }}>
                No leave requests found in this filter.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
