import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Calendar,
  Plus,
  RefreshCw,
  Search,
  CheckCircle2,
  Clock,
  Shield,
  AlertTriangle,
  ChevronRight,
  X
} from '../common/Icons';
import {
  fetchLeasesApi,
  fetchRentalLeavesApi,
  createRentalLeaveApi,
  approveRentalLeaveApi,
  rejectRentalLeaveApi,
  deleteRentalLeaveApi
} from '../../services/api';

function formatShortDate(value) {
  if (!value) return '—';
  const match = String(value).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    const dt = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  }
  return String(value);
}

function getTodayIso() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export default function DriverLeavesPage({ onBackToDashboard }) {
  const [loading, setLoading] = useState(true);
  const [leaves, setLeaves] = useState([]);
  const [summary, setSummary] = useState({});
  const [fixedLeases, setFixedLeases] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [actionId, setActionId] = useState(null);
  const [toast, setToast] = useState(null);

  const [showMarkModal, setShowMarkModal] = useState(false);
  const [selectedLeaseId, setSelectedLeaseId] = useState('');
  const [startDate, setStartDate] = useState(() => getTodayIso());
  const [endDate, setEndDate] = useState(() => getTodayIso());
  const [reason, setReason] = useState('Driver Absent');
  const [adminNote, setAdminNote] = useState('');

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const [leavesRes, leasesRes] = await Promise.all([
        fetchRentalLeavesApi({}),
        fetchLeasesApi('active', 'fixed', '')
      ]);
      if (leavesRes) {
        setLeaves(Array.isArray(leavesRes.leaves) ? leavesRes.leaves : []);
        setSummary(leavesRes.summary || {});
      }
      if (leasesRes) {
        const list = Array.isArray(leasesRes.leases) ? leasesRes.leases : [];
        setFixedLeases(
          list.filter((l) => l.status === 'Active' && !String(l.dealType || '').toLowerCase().includes('revenue'))
        );
      }
    } catch (err) {
      console.error('Failed to load driver leaves:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredLeaves = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return leaves.filter((lv) => {
      if (statusFilter !== 'all' && String(lv.status || '').toLowerCase() !== statusFilter) {
        return false;
      }
      if (dateFilter) {
        const dates = Array.isArray(lv.dates) ? lv.dates : [];
        const inRange = dates.includes(dateFilter) || (lv.startDate <= dateFilter && dateFilter <= lv.endDate);
        if (!inRange) return false;
      }
      if (q) {
        const hay = `${lv.driverName || ''} ${lv.driverPhone || ''} ${lv.leaseNumber || ''} ${lv.vehicleRegistration || ''} ${lv.reason || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [leaves, statusFilter, dateFilter, searchQuery]);

  const handleApprove = async (id) => {
    try {
      setActionId(id);
      const res = await approveRentalLeaveApi(id);
      showToast(res?.message || 'Leave approved and daily lease rent exempted.');
      await loadData();
    } catch (err) {
      alert(err.message || 'Failed to approve leave.');
    } finally {
      setActionId(null);
    }
  };

  const handleReject = async (id) => {
    const note = window.prompt('Optional rejection remark for driver:', 'Vehicle required on duty');
    if (note === null) return;
    try {
      setActionId(id);
      const res = await rejectRentalLeaveApi(id, note);
      showToast(res?.message || 'Leave request rejected.');
      await loadData();
    } catch (err) {
      alert(err.message || 'Failed to reject leave.');
    } finally {
      setActionId(null);
    }
  };

  const handleRemove = async (id) => {
    if (!window.confirm('Remove this leave record?')) return;
    try {
      setActionId(id);
      const res = await deleteRentalLeaveApi(id);
      showToast(res?.message || 'Leave record removed.');
      await loadData();
    } catch (err) {
      alert(err.message || 'Failed to remove leave.');
    } finally {
      setActionId(null);
    }
  };

  const handleMarkSubmit = async (e) => {
    e.preventDefault();
    if (!selectedLeaseId) {
      alert('Please select an active Fixed Lease driver.');
      return;
    }
    try {
      setActionId('mark-submit');
      const res = await createRentalLeaveApi({
        leaseId: selectedLeaseId,
        startDate,
        endDate: endDate || startDate,
        reason,
        notes: adminNote,
        source: 'admin'
      });
      setShowMarkModal(false);
      setAdminNote('');
      showToast(res?.message || 'Driver marked absent / on leave — lease rent exempted.');
      await loadData();
    } catch (err) {
      alert(err.message || 'Could not mark leave.');
    } finally {
      setActionId(null);
    }
  };

  const selectedLeaseObj = fixedLeases.find((l) => l.id === selectedLeaseId) || null;

  return (
    <div className="terminal-content rentals-stage-container">
      {toast && (
        <div className="clean-toast-notification">
          <div className="clean-toast-content">
            <CheckCircle2 size={16} color="#10b981" />
            <span>{toast}</span>
          </div>
          <button type="button" className="toast-dismiss-btn" onClick={() => setToast(null)}>
            <X size={14} />
          </button>
        </div>
      )}

      {/* Header */}
      <div className="command-header">
        <div>
          <div className="breadcrumb-nav">
            <span className="breadcrumb-link" onClick={() => onBackToDashboard && onBackToDashboard()}>Dashboard</span>
            <ChevronRight size={13} className="breadcrumb-sep" />
            <span className="breadcrumb-link">Operations</span>
            <ChevronRight size={13} className="breadcrumb-sep" />
            <span className="breadcrumb-active">Driver Leaves</span>
          </div>
          <h1 className="executive-greeting" style={{ marginTop: '4px' }}>
            Fixed Lease Driver Leaves &amp; Absentee Log
          </h1>
          <p style={{ margin: '4px 0 0', fontSize: '12.5px', color: '#64748b' }}>
            Approve driver leave requests or mark Fixed Lease drivers absent — lease money is automatically skipped on approved dates.
          </p>
        </div>

        <div className="command-actions-row">
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              const today = getTodayIso();
              setSelectedLeaseId(fixedLeases[0]?.id || '');
              setStartDate(today);
              setEndDate(today);
              setReason('Driver Absent');
              setAdminNote('');
              setShowMarkModal(true);
            }}
          >
            <Plus size={15} />
            <span>Mark Leave / Absent</span>
          </button>
          <button
            type="button"
            className="btn secondary"
            onClick={loadData}
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? 'spinning-icon' : ''} />
            <span>{loading ? 'Syncing...' : 'Sync'}</span>
          </button>
        </div>
      </div>

      {/* Single Clean 4-Card KPI Strip */}
      <div className="assignment-stats-strip four-col">
        <div className="assignment-stat-card">
          <div className="stat-card-top">
            <span className="stat-card-label">PENDING REQUESTS</span>
            <div className="stat-icon-bubble amber"><Clock size={16} /></div>
          </div>
          <div className="stat-card-val">{summary.pendingCount ?? 0}</div>
          <div className="stat-card-subline">Awaiting admin approval</div>
        </div>

        <div className="assignment-stat-card">
          <div className="stat-card-top">
            <span className="stat-card-label">ABSENT TODAY</span>
            <div className="stat-icon-bubble purple"><AlertTriangle size={16} /></div>
          </div>
          <div className="stat-card-val">{summary.todayAbsentCount ?? 0}</div>
          <div className="stat-card-subline">Fixed lease drivers on leave today</div>
        </div>

        <div className="assignment-stat-card">
          <div className="stat-card-top">
            <span className="stat-card-label">APPROVED LEAVE DAYS</span>
            <div className="stat-icon-bubble blue"><Calendar size={16} /></div>
          </div>
          <div className="stat-card-val">{summary.totalExemptedDays ?? 0}</div>
          <div className="stat-card-subline">Total days with no lease cut</div>
        </div>

        <div className="assignment-stat-card">
          <div className="stat-card-top">
            <span className="stat-card-label">LEASE RENT EXEMPTED</span>
            <div className="stat-icon-bubble green"><Shield size={16} /></div>
          </div>
          <div className="stat-card-val">₹{Number(summary.totalWaivedAmount || 0).toLocaleString('en-IN')}</div>
          <div className="stat-card-subline">Skipped or refunded to wallet</div>
        </div>
      </div>

      {/* Simple Filter & Table Container */}
      <div className="active-assignments-container">
        <div className="assignment-controls-bar">
          <div className="controls-search-wrap">
            <Search size={15} color="#64748b" />
            <input
              type="text"
              placeholder="Search driver, phone, lease ID, or vehicle..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="clean-search-input"
            />
          </div>

          <div className="controls-right-filters">
            <div className="pill-filter-group">
              {[
                { id: 'all', label: `All (${leaves.length})` },
                { id: 'pending', label: `Pending (${summary.pendingCount ?? 0})` },
                { id: 'approved', label: `Approved (${summary.approvedCount ?? 0})` },
                { id: 'rejected', label: `Rejected (${summary.rejectedCount ?? 0})` }
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`pill-filter-btn ${statusFilter === t.id ? 'active' : ''}`}
                  onClick={() => setStatusFilter(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <input
                type="date"
                className="styled-input-text"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                style={{ width: 'auto', padding: '6px 10px' }}
                title="Filter by absent/leave date"
              />
              {dateFilter && (
                <button
                  type="button"
                  className="btn secondary small"
                  onClick={() => setDateFilter('')}
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="driver-table-wrapper">
          <table className="driver-table">
            <thead>
              <tr>
                <th>Driver &amp; Vehicle</th>
                <th>Fixed Lease</th>
                <th>Leave / Absent Dates</th>
                <th>Reason &amp; Notes</th>
                <th>Rent Exempted</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredLeaves.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: '36px', color: '#64748b' }}>
                    {loading ? 'Loading leave records...' : 'No leave or absent records match the selected filter.'}
                  </td>
                </tr>
              ) : (
                filteredLeaves.map((lv) => {
                  const st = String(lv.status || 'Pending').toLowerCase();
                  const isPending = st === 'pending';
                  const isApproved = st === 'approved';
                  const dateLabel = lv.startDate === lv.endDate
                    ? formatShortDate(lv.startDate)
                    : `${formatShortDate(lv.startDate)} → ${formatShortDate(lv.endDate)}`;

                  return (
                    <tr key={lv.id}>
                      <td>
                        <strong>{lv.driverName}</strong>
                        <div className="sub-cell-text">
                          {lv.vehicleRegistration} · {lv.driverPhone}
                        </div>
                      </td>
                      <td>
                        <strong style={{ fontFamily: 'monospace' }}>{lv.leaseNumber}</strong>
                        <div className="sub-cell-text">
                          ₹{Number(lv.dailyRate || 0).toLocaleString('en-IN')}/day
                        </div>
                      </td>
                      <td>
                        <strong>{dateLabel}</strong>
                        <div className="sub-cell-text">
                          {lv.daysCount} day{lv.daysCount === 1 ? '' : 's'}
                        </div>
                      </td>
                      <td>
                        <strong>{lv.reason}</strong>
                        <div className="sub-cell-text">
                          {lv.source === 'admin' ? 'Marked Absent by Admin' : 'Driver Request'}
                          {lv.notes ? ` · ${lv.notes}` : ''}
                        </div>
                      </td>
                      <td>
                        <strong style={{ color: isApproved ? '#15803d' : '#475569' }}>
                          ₹{Number(lv.waivedAmount || 0).toLocaleString('en-IN')}
                        </strong>
                        <div className="sub-cell-text">
                          {isApproved ? 'No Rent Cut' : isPending ? 'On Approval' : 'Not Applied'}
                        </div>
                      </td>
                      <td>
                        <span
                          className={`status-pill ${isApproved ? 'good' : isPending ? 'warn' : ''}`}
                          style={st === 'rejected' ? { background: '#fef2f2', color: '#b91c1c', borderColor: '#fecaca' } : undefined}
                        >
                          {isApproved ? 'Approved · Absent' : lv.status}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div className="table-actions-cluster">
                          {isPending && (
                            <>
                              <button
                                type="button"
                                className="btn-action-pill primary-wallet"
                                style={{ background: '#059669', borderColor: '#059669' }}
                                disabled={actionId === lv.id}
                                onClick={() => handleApprove(lv.id)}
                              >
                                <CheckCircle2 size={12} />
                                <span>Approve</span>
                              </button>
                              <button
                                type="button"
                                className="btn-action-pill"
                                style={{ background: '#fef2f2', borderColor: '#fecaca', color: '#b91c1c' }}
                                disabled={actionId === lv.id}
                                onClick={() => handleReject(lv.id)}
                              >
                                <X size={12} />
                                <span>Reject</span>
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            className="btn-action-pill outline-collect"
                            disabled={actionId === lv.id}
                            onClick={() => handleRemove(lv.id)}
                          >
                            <span>Remove</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Clean Modal: Mark Fixed Lease Driver Absent / On Leave */}
      {showMarkModal && (
        <div className="clean-modal-backdrop">
          <div className="clean-modal-dialog" style={{ maxWidth: '480px' }}>
            <div className="clean-modal-header">
              <div className="modal-title-wrap">
                <Calendar size={18} color="#1d4ed8" />
                <h3>Mark Fixed Lease Driver Absent / Leave</h3>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setShowMarkModal(false)}>✕</button>
            </div>
            <form onSubmit={handleMarkSubmit}>
              <div className="clean-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div>
                  <label className="input-label">Active Fixed Lease Driver</label>
                  <select
                    className="styled-input-text"
                    value={selectedLeaseId}
                    onChange={(e) => setSelectedLeaseId(e.target.value)}
                    required
                  >
                    <option value="">-- Select Fixed Lease --</option>
                    {fixedLeases.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.driverName || l.customerName} · {l.leaseNumber} ({l.vehicleRegistration}) · ₹{l.rateAmount}/day
                      </option>
                    ))}
                  </select>
                </div>

                {selectedLeaseObj && (
                  <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '9px 12px', fontSize: '12px', color: '#475569' }}>
                    Term: <strong>{formatShortDate(selectedLeaseObj.startDate)}</strong> to <strong>{formatShortDate(selectedLeaseObj.endDate)}</strong> · Daily Rate: <strong>₹{Number(selectedLeaseObj.rateAmount || 0).toLocaleString('en-IN')}/day</strong>
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <div>
                    <label className="input-label">From Date</label>
                    <input
                      type="date"
                      className="styled-input-text"
                      value={startDate}
                      min={selectedLeaseObj?.startDate ? String(selectedLeaseObj.startDate).slice(0, 10) : undefined}
                      max={selectedLeaseObj?.endDate ? String(selectedLeaseObj.endDate).slice(0, 10) : undefined}
                      onChange={(e) => {
                        setStartDate(e.target.value);
                        if (endDate < e.target.value) setEndDate(e.target.value);
                      }}
                      required
                    />
                  </div>
                  <div>
                    <label className="input-label">To Date</label>
                    <input
                      type="date"
                      className="styled-input-text"
                      value={endDate}
                      min={startDate}
                      max={selectedLeaseObj?.endDate ? String(selectedLeaseObj.endDate).slice(0, 10) : undefined}
                      onChange={(e) => setEndDate(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="input-label">Reason</label>
                  <select
                    className="styled-input-text"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  >
                    <option value="Driver Absent">Driver Absent</option>
                    <option value="Personal / Family">Personal / Family</option>
                    <option value="Medical / Health">Medical / Health</option>
                    <option value="Hub Approved Off">Hub Approved Off</option>
                    <option value="Vehicle Maintenance Off">Vehicle Maintenance Off</option>
                  </select>
                </div>

                <div>
                  <label className="input-label">Note (Optional)</label>
                  <input
                    type="text"
                    className="styled-input-text"
                    value={adminNote}
                    onChange={(e) => setAdminNote(e.target.value)}
                    placeholder="e.g. Driver called in sick"
                  />
                </div>
              </div>
              <div className="clean-modal-footer">
                <button type="button" className="btn secondary" onClick={() => setShowMarkModal(false)}>Cancel</button>
                <button type="submit" className="btn primary" disabled={actionId === 'mark-submit'}>
                  {actionId === 'mark-submit' ? 'Saving...' : 'Mark Absent & Exempt Rent'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
