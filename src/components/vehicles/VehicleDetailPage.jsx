import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  ChevronRight,
  Shield,
  Wrench,
  Users,
  MapPin,
  CheckCircle2,
  AlertTriangle,
  Phone,
  Edit,
  Trash2,
  Car
} from '../common/Icons';
import {
  fetchVehicleDetailApi,
  executeVehicleActionApi,
  deleteVehicleApi
} from '../../services/api';

export default function VehicleDetailPage({
  vehicleId,
  onBack,
  onNavigateToDriver,
  onNavigateToAssignment,
  onEdit
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [vehicle, setVehicle] = useState(null);
  const [activeTab, setActiveTab] = useState('overview');
  const [toastMessage, setToastMessage] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [showActionsMenu, setShowActionsMenu] = useState(false);
  const actionsMenuRef = useRef(null);

  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (actionsMenuRef.current && !actionsMenuRef.current.contains(e.target)) {
        setShowActionsMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Modal States
  const [showWorkshopModal, setShowWorkshopModal] = useState(false);
  const [workshopReason, setWorkshopReason] = useState('Scheduled Maintenance');
  const [workshopPartner, setWorkshopPartner] = useState('Authorized Workshop Hub');

  const [showDeployModal, setShowDeployModal] = useState(false);
  const [deployDriverName, setDeployDriverName] = useState('');

  const [showRecoveryModal, setShowRecoveryModal] = useState(false);

  const loadVehicle = useCallback(async () => {
    if (!vehicleId) return;
    try {
      setLoading(true);
      setError(null);
      const data = await fetchVehicleDetailApi(vehicleId);
      setVehicle(data);
      if (data && data.driver && data.driver !== 'Unassigned' && data.driver !== 'Yard Inventory') {
        setDeployDriverName(data.driver);
      } else {
        setDeployDriverName('');
      }
    } catch (err) {
      console.error('Failed to load vehicle details:', err);
      setError('Could not retrieve vehicle details.');
    } finally {
      setLoading(false);
    }
  }, [vehicleId]);

  useEffect(() => {
    loadVehicle();
  }, [loadVehicle]);

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4000);
  };

  const handleAction = async (actionType, payload = {}) => {
    try {
      setActionLoading(true);
      await executeVehicleActionApi(vehicle.id, actionType, payload);
      showToast(`Action '${actionType.replace(/_/g, ' ')}' applied.`);
      setShowWorkshopModal(false);
      setShowDeployModal(false);
      setShowRecoveryModal(false);
      await loadVehicle();
    } catch (err) {
      alert(`Action failed: ${err.message}`);
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeleteVehicle = async () => {
    if (!vehicle) return;
    const isAssigned =
      vehicle.driver &&
      vehicle.driver !== 'Unassigned' &&
      vehicle.driver !== 'Yard Inventory';
    const confirmMsg = isAssigned
      ? `Are you sure you want to permanently delete vehicle "${vehicle.registration || vehicle.category || vehicle.id}" (${vehicle.model})?\n\nAssigned driver "${vehicle.driver}" will automatically be unassigned.`
      : `Are you sure you want to permanently delete vehicle "${vehicle.registration || vehicle.category || vehicle.id}" from the fleet registry?`;

    if (!window.confirm(confirmMsg)) return;

    try {
      setActionLoading(true);
      const res = await deleteVehicleApi(vehicle.id || vehicle.registration);
      alert(res.message || `Vehicle ${vehicle.registration} deleted successfully.`);
      onBack?.();
    } catch (err) {
      alert('Failed to delete vehicle: ' + (err.message || 'Unknown error'));
    } finally {
      setActionLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="terminal-content">
        <div className="terminal-panel loading-state" style={{ padding: '80px', textAlign: 'center' }}>
          <div className="spinner" style={{ margin: '0 auto 16px' }}></div>
          <h3 style={{ color: '#0d2140', fontSize: '16px', fontWeight: '700' }}>
            Loading Vehicle Details...
          </h3>
        </div>
      </div>
    );
  }

  if (error || !vehicle) {
    return (
      <div className="terminal-content">
        <div className="command-header">
          <button type="button" className="btn secondary" onClick={onBack}>
            ← Back to Vehicles
          </button>
        </div>
        <div
          className="terminal-panel error-state"
          style={{ padding: '40px', textAlign: 'center', background: '#fef2f2' }}
        >
          <AlertTriangle size={32} color="#ef4444" style={{ marginBottom: '12px' }} />
          <h3 style={{ color: '#991b1b', fontSize: '16px', fontWeight: '700' }}>
            {error || 'Vehicle not found.'}
          </h3>
          <button type="button" className="btn primary" onClick={loadVehicle} style={{ marginTop: '16px' }}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  const statusStr = vehicle.status || 'On Road';
  let statusColor = 'blue';
  if (statusStr === 'On Road') statusColor = 'green';
  else if (statusStr.includes('Workshop') || statusStr.includes('Maintenance')) statusColor = 'amber';
  else if (statusStr.includes('Breakdown')) statusColor = 'red';
  else if (statusStr.includes('Leave')) statusColor = 'purple';
  else if (statusStr.includes('Non-Ops')) statusColor = 'muted';

  const heroPillClass =
    statusColor === 'green'
      ? 'is-green'
      : statusColor === 'amber'
        ? 'is-amber'
        : statusColor === 'red'
          ? 'is-red'
          : 'is-blue';

  const isDriverAssigned = Boolean(
    vehicle.driver &&
      vehicle.driver !== 'Unassigned' &&
      vehicle.driver !== 'Yard Inventory'
  );
  const hubLabel =
    vehicle.hub ||
    vehicle.location?.split('·')[0]?.trim() ||
    '';

  const detailRows = [
    { label: 'Registration Plate', value: vehicle.registration || 'Pending Vehicle No.', mono: Boolean(vehicle.registration) },
    { label: 'Category / Model', value: vehicle.category || vehicle.model || '—' },
    { label: 'Fuel Type', value: vehicle.type || '—' },
    { label: 'Chassis (VIN) Number', value: vehicle.chassis || '—', mono: Boolean(vehicle.chassis) },
    ...(hubLabel ? [{ label: 'Hub / Location', value: hubLabel }] : []),
    {
      label: 'Driver Assignment',
      value: isDriverAssigned ? `Assigned (${vehicle.driver})` : 'Unassigned'
    },
    ...(vehicle.monthlyEmi ? [{ label: 'Monthly EMI', value: vehicle.monthlyEmi }] : []),
    ...(vehicle.notes ? [{ label: 'Vehicle Notes', value: vehicle.notes, fullWidth: true }] : [])
  ];

  const complianceRows = [
    { label: 'Commercial Taxi Permit', value: vehicle.permit || vehicle.permitExpiry || 'Not added' },
    { label: 'Comprehensive Insurance', value: vehicle.insurance || vehicle.insuranceExpiry || 'Not added' },
    { label: 'RTO Fitness Certificate', value: vehicle.fitness || vehicle.fitnessExpiry || 'Not added' },
    { label: 'PUC Certificate', value: vehicle.puc || vehicle.pucExpiry || 'Not added' }
  ];

  const validComplianceCount = complianceRows.filter((c) => c.value && c.value !== 'Not added').length;

  return (
    <div className="terminal-content vehicle-detail-stage">
      {/* Toast */}
      {toastMessage && (
        <div
          className="terminal-toast-banner"
          style={{
            position: 'fixed',
            top: '24px',
            right: '24px',
            zIndex: 9999,
            background: '#0f172a',
            color: '#38bdf8',
            border: '1px solid #0284c7',
            padding: '12px 20px',
            borderRadius: '8px',
            boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
            fontWeight: '600',
            display: 'flex',
            alignItems: 'center',
            gap: '10px'
          }}
        >
          <CheckCircle2 size={18} color="#38bdf8" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Clean Top Breadcrumb & Aligned Action Toolbar */}
      <div className="vd-top-bar">
        <div className="breadcrumb-nav" style={{ margin: 0 }}>
          <span className="breadcrumb-link" onClick={onBack}>
            Vehicle Master
          </span>
          <ChevronRight size={14} className="breadcrumb-sep" />
          <span className="breadcrumb-active">{vehicle.registration || vehicle.category || vehicle.model}</span>
        </div>

        <div className="vd-actions-bar">
          <button type="button" className="btn secondary" onClick={onBack}>
            ← Back to Vehicles
          </button>

          <div ref={actionsMenuRef} style={{ position: 'relative' }}>
            <button
              type="button"
              className="btn secondary"
              onClick={() => setShowActionsMenu((prev) => !prev)}
              disabled={actionLoading}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 600 }}
            >
              <span>Actions</span>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </button>

            {showActionsMenu && (
              <div
                style={{
                  position: 'absolute',
                  top: 'calc(100% + 6px)',
                  right: 0,
                  minWidth: '210px',
                  background: '#ffffff',
                  border: '1px solid #e2e8f0',
                  borderRadius: '12px',
                  boxShadow: '0 14px 32px rgba(15, 23, 42, 0.14)',
                  padding: '6px',
                  zIndex: 50,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '2px'
                }}
              >
                {(statusStr === 'Ready to Deploy' || statusStr === 'At Workshop') && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowActionsMenu(false);
                      setShowDeployModal(true);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      width: '100%',
                      textAlign: 'left',
                      padding: '9px 12px',
                      borderRadius: '8px',
                      border: 'none',
                      background: 'transparent',
                      color: '#15803d',
                      fontSize: '13px',
                      fontWeight: 650,
                      cursor: 'pointer'
                    }}
                  >
                    <CheckCircle2 size={14} />
                    <span>Deploy to Road</span>
                  </button>
                )}

                {statusStr === 'Breakdown' && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowActionsMenu(false);
                      setShowRecoveryModal(true);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      width: '100%',
                      textAlign: 'left',
                      padding: '9px 12px',
                      borderRadius: '8px',
                      border: 'none',
                      background: 'transparent',
                      color: '#b91c1c',
                      fontSize: '13px',
                      fontWeight: 650,
                      cursor: 'pointer'
                    }}
                  >
                    <AlertTriangle size={14} />
                    <span>Dispatch Recovery</span>
                  </button>
                )}

                {statusStr === 'On Road' && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowActionsMenu(false);
                      setShowWorkshopModal(true);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      width: '100%',
                      textAlign: 'left',
                      padding: '9px 12px',
                      borderRadius: '8px',
                      border: 'none',
                      background: 'transparent',
                      color: '#b45309',
                      fontSize: '13px',
                      fontWeight: 650,
                      cursor: 'pointer'
                    }}
                  >
                    <Wrench size={14} />
                    <span>Send to Workshop</span>
                  </button>
                )}

                {statusStr !== 'Ready to Deploy' && statusStr !== 'At Workshop' && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowActionsMenu(false);
                      handleAction('RETURN_TO_YARD');
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      width: '100%',
                      textAlign: 'left',
                      padding: '9px 12px',
                      borderRadius: '8px',
                      border: 'none',
                      background: 'transparent',
                      color: '#334155',
                      fontSize: '13px',
                      fontWeight: 650,
                      cursor: 'pointer'
                    }}
                  >
                    <MapPin size={14} />
                    <span>Return to Yard</span>
                  </button>
                )}

                <div style={{ height: '1px', background: '#f1f5f9', margin: '4px 0' }} />

                <button
                  type="button"
                  onClick={() => {
                    setShowActionsMenu(false);
                    handleDeleteVehicle();
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    width: '100%',
                    textAlign: 'left',
                    padding: '9px 12px',
                    borderRadius: '8px',
                    border: 'none',
                    background: 'transparent',
                    color: '#dc2626',
                    fontSize: '13px',
                    fontWeight: 650,
                    cursor: 'pointer'
                  }}
                >
                  <Trash2 size={14} />
                  <span>Delete Vehicle</span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            className="btn primary"
            onClick={() => onEdit?.(vehicle)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
          >
            <Edit size={14} />
            <span>Edit Vehicle</span>
          </button>
        </div>
      </div>

      {/* Executive Navy Vehicle Identity Banner */}
      <div className="vd-hero-card">
        <div className="vd-hero-left">
          <div className="hsrp-plate-badge" title="Registration Plate">
            <div className="hsrp-ind-strip">
              <span className="hsrp-chakra">☸</span>
              <span className="hsrp-ind-text">IND</span>
            </div>
            <div className="hsrp-plate-number">{vehicle.registration || 'PENDING'}</div>
          </div>

          <div>
            <h1 className="vd-hero-title">{vehicle.category || vehicle.model || 'Fleet Vehicle'}</h1>
            <div className="vd-hero-meta">
              <span className={`vd-hero-pill ${heroPillClass}`}>
                <span className={`pulse-dot ${statusColor}`} />
                {statusStr}
              </span>
              {vehicle.type && (
                <span className="vd-hero-pill">
                  {vehicle.type}
                </span>
              )}
              {hubLabel && (
                <span className="vd-hero-pill">
                  <MapPin size={12} />
                  {hubLabel}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="vd-hero-right">
          <div className="vd-hero-stat-box">
            <div className="vd-hero-stat-label">Driver Assigned</div>
            <div className="vd-hero-stat-val" style={{ color: isDriverAssigned ? '#86efac' : '#fde68a' }}>
              {isDriverAssigned ? `✓ ${vehicle.driver}` : 'Unassigned'}
            </div>
          </div>

          <div className="vd-hero-stat-box">
            <div className="vd-hero-stat-label">RTO Compliance</div>
            <div className="vd-hero-stat-val" style={{ color: validComplianceCount === 4 ? '#86efac' : '#f8fafc' }}>
              {validComplianceCount} / {complianceRows.length} Valid
            </div>
          </div>
        </div>
      </div>

      {/* Clean Segmented Tabs (Zero Scrollbars) */}
      <div className="vd-segmented-tabs">
        <button
          type="button"
          className={`vd-seg-tab ${activeTab === 'overview' ? 'active' : ''}`}
          onClick={() => setActiveTab('overview')}
        >
          <Car size={16} />
          <span>Vehicle Details &amp; Compliance</span>
        </button>

        <button
          type="button"
          className={`vd-seg-tab ${activeTab === 'assignment' ? 'active' : ''}`}
          onClick={() => setActiveTab('assignment')}
        >
          <Users size={16} />
          <span>Assigned Driver</span>
        </button>
      </div>

      {/* Tab Panels */}
      <div className="vd-tab-content-area">
        {/* TAB 1: CLEAN VEHICLE DETAILS & COMPLIANCE */}
        {activeTab === 'overview' && (
          <div className="vd-tab-grid" style={{ alignItems: 'stretch' }}>
            {/* Vehicle Information */}
            <div className="vd-detail-card">
              <div className="vd-detail-card-head">
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#dbeafe', color: '#1d4ed8', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Car size={19} />
                  </div>
                  <div>
                    <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#0f172a' }}>Vehicle Information</h3>
                    <div style={{ fontSize: '12.5px', color: '#64748b' }}>Registration, chassis, hub &amp; assignment details</div>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn secondary"
                  style={{ padding: '6px 13px', fontSize: '12.5px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                  onClick={() => onEdit?.(vehicle)}
                >
                  <Edit size={13} />
                  <span>Edit</span>
                </button>
              </div>

              <div className="vd-detail-card-body">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px' }}>
                  {detailRows.map((item, idx) => {
                    const nonFullItems = detailRows.filter((r) => !r.fullWidth);
                    const isOddLastItem =
                      !item.fullWidth &&
                      nonFullItems.length % 2 === 1 &&
                      nonFullItems[nonFullItems.length - 1]?.label === item.label;
                    return (
                      <div
                        key={`${item.label}-${idx}`}
                        className="vd-field-tile"
                        style={{
                          gridColumn: item.fullWidth || isOddLastItem ? '1 / -1' : undefined
                        }}
                      >
                        <div className="vd-field-label">{item.label}</div>
                        <div
                          className="vd-field-value"
                          style={{
                            color: item.label === 'Driver Assignment'
                              ? (isDriverAssigned ? '#059669' : '#d97706')
                              : '#0f172a',
                            fontFamily: item.mono ? 'ui-monospace, SFMono-Regular, Menlo, monospace' : undefined
                          }}
                        >
                          {item.value}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* RTO Compliance & Statutory Dates */}
            <div className="vd-detail-card">
              <div className="vd-detail-card-head">
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#dcfce7', color: '#15803d', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Shield size={19} />
                  </div>
                  <div>
                    <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#0f172a' }}>RTO Compliance &amp; Expiry Dates</h3>
                    <div style={{ fontSize: '12.5px', color: '#64748b' }}>Permit, insurance, fitness &amp; PUC validity</div>
                  </div>
                </div>
                <span style={{ background: '#dcfce7', color: '#166534', fontSize: '12px', fontWeight: 750, padding: '5px 12px', borderRadius: '999px' }}>
                  {validComplianceCount} / 4 Active
                </span>
              </div>

              <div className="vd-detail-card-body">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px' }}>
                  {complianceRows.map((item) => {
                    const isMissing = !item.value || item.value === 'Not added';
                    return (
                      <div
                        key={item.label}
                        style={{
                          background: isMissing ? '#f8fafc' : '#f0fdf4',
                          border: `1px solid ${isMissing ? '#e2e8f0' : '#bbf7d0'}`,
                          borderRadius: '12px',
                          padding: '15px 16px',
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'space-between',
                          gap: '8px'
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                          <span style={{ fontSize: '11.5px', fontWeight: 750, color: isMissing ? '#64748b' : '#166534', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                            {item.label}
                          </span>
                          <span style={{
                            fontSize: '11px',
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: '999px',
                            background: isMissing ? '#e2e8f0' : '#dcfce7',
                            color: isMissing ? '#475569' : '#15803d'
                          }}>
                            {isMissing ? 'Pending' : 'Valid'}
                          </span>
                        </div>
                        <div style={{ fontSize: '15px', fontWeight: 750, color: isMissing ? '#64748b' : '#0f172a' }}>
                          {item.value}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div style={{
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: '12px',
                  padding: '14px 16px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '10px',
                  fontSize: '13px',
                  color: '#475569'
                }}>
                  <span>Need to update RTO expiry dates or vehicle details?</span>
                  <button
                    type="button"
                    className="btn secondary"
                    style={{ padding: '7px 14px', fontSize: '12.5px', fontWeight: 650 }}
                    onClick={() => onEdit?.(vehicle)}
                  >
                    Update Compliance Dates →
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: DRIVER ASSIGNMENT */}
        {activeTab === 'assignment' && (
          <div className="vd-tab-grid single-col">
            <div className="terminal-panel vd-panel">
              <div className="panel-title-row">
                <div>
                  <h3>Current Driver Assignment</h3>
                  <p className="subtext">Driver allocation details for {vehicle.registration}.</p>
                </div>
                {isDriverAssigned ? (
                  <span className="badge-assigned-signed">✓ Assigned</span>
                ) : (
                  <span className="badge-not-assigned">Not Assigned</span>
                )}
              </div>

              {isDriverAssigned ? (
                <div className="driver-active-card-box">
                  <div className="dac-avatar">
                    <Users size={28} color="#0284c7" />
                  </div>
                  <div className="dac-details">
                    <h4 className="dac-name">{vehicle.driver}</h4>
                    <div className="dac-contact">
                      <Phone size={14} /> {vehicle.driverPhone || '—'}
                    </div>
                  </div>

                  <div className="dac-actions">
                    <button
                      type="button"
                      className="btn secondary"
                      onClick={() => onNavigateToDriver && onNavigateToDriver(vehicle.driver)}
                    >
                      View Driver Profile →
                    </button>
                  </div>
                </div>
              ) : (
                <div className="empty-assignment-box">
                  <div style={{ fontSize: '32px', marginBottom: '8px' }}>🚗</div>
                  <h4>Not Assigned</h4>
                  <p>No driver is currently assigned to this vehicle.</p>
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => (onNavigateToAssignment ? onNavigateToAssignment() : onEdit?.(vehicle))}
                  >
                    Create Lease / Assign Driver →
                  </button>
                </div>
              )}

              {Array.isArray(vehicle.assignmentHistory) && vehicle.assignmentHistory.length > 0 && (
                <div className="history-ledger-container" style={{ marginTop: '24px' }}>
                  <h4 className="section-title">Assignment History</h4>
                  <div className="table-responsive">
                    <table className="terminal-data-table">
                      <thead>
                        <tr>
                          <th>Driver</th>
                          <th>Shift Type</th>
                          <th>Period</th>
                          <th>Odometer</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {vehicle.assignmentHistory.map((item, idx) => (
                          <tr key={idx}>
                            <td><strong>{item.driver || '—'}</strong></td>
                            <td>{item.shiftType || '—'}</td>
                            <td>{item.fromDate || '—'} – {item.toDate || 'Present'}</td>
                            <td>{item.handoverKm || '—'}</td>
                            <td>
                              <span className={`status-pill ${item.status === 'Active' ? 'green' : 'muted'}`}>
                                {item.status || 'Recorded'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* MODAL: ISSUE WORKSHOP JOB CARD */}
      {showWorkshopModal && (
        <div className="terminal-modal-backdrop">
          <div className="terminal-modal-dialog">
            <div className="tmd-header">
              <h3>Send to Workshop · {vehicle.registration}</h3>
              <button type="button" className="tmd-close" onClick={() => setShowWorkshopModal(false)}>✕</button>
            </div>
            <div className="tmd-body">
              <div className="tmd-field">
                <label>Workshop Partner:</label>
                <input
                  type="text"
                  className="tmd-input"
                  value={workshopPartner}
                  onChange={(e) => setWorkshopPartner(e.target.value)}
                />
              </div>

              <div className="tmd-field">
                <label>Work Scope / Reason:</label>
                <textarea
                  className="tmd-input"
                  rows={3}
                  value={workshopReason}
                  onChange={(e) => setWorkshopReason(e.target.value)}
                />
              </div>
            </div>
            <div className="tmd-footer">
              <button type="button" className="btn secondary" onClick={() => setShowWorkshopModal(false)}>Cancel</button>
              <button
                type="button"
                className="btn amber"
                disabled={actionLoading}
                onClick={() => handleAction('SEND_TO_WORKSHOP', { reason: workshopReason, workshop: workshopPartner })}
              >
                {actionLoading ? 'Saving...' : 'Confirm Workshop'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: DEPLOY / PUT ON ROAD */}
      {showDeployModal && (
        <div className="terminal-modal-backdrop">
          <div className="terminal-modal-dialog">
            <div className="tmd-header">
              <h3>Deploy Vehicle to Road · {vehicle.registration}</h3>
              <button type="button" className="tmd-close" onClick={() => setShowDeployModal(false)}>✕</button>
            </div>
            <div className="tmd-body">
              <div className="tmd-field">
                <label>Driver Name (Optional):</label>
                <input
                  type="text"
                  className="tmd-input"
                  placeholder="Enter driver full name"
                  value={deployDriverName}
                  onChange={(e) => setDeployDriverName(e.target.value)}
                />
              </div>
            </div>
            <div className="tmd-footer">
              <button type="button" className="btn secondary" onClick={() => setShowDeployModal(false)}>Cancel</button>
              <button
                type="button"
                className="btn green"
                disabled={actionLoading}
                onClick={() => handleAction('PUT_ON_ROAD', { driver: deployDriverName || vehicle.driver })}
              >
                {actionLoading ? 'Deploying...' : 'Deploy to Road'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: RECOVERY */}
      {showRecoveryModal && (
        <div className="terminal-modal-backdrop">
          <div className="terminal-modal-dialog">
            <div className="tmd-header">
              <h3>Dispatch Recovery · {vehicle.registration}</h3>
              <button type="button" className="tmd-close" onClick={() => setShowRecoveryModal(false)}>✕</button>
            </div>
            <div className="tmd-body">
              <div className="recovery-location-box">
                <MapPin size={18} color="#dc2626" />
                <div>
                  <strong>Location:</strong>
                  <div>{hubLabel}</div>
                </div>
              </div>
            </div>
            <div className="tmd-footer">
              <button type="button" className="btn secondary" onClick={() => setShowRecoveryModal(false)}>Cancel</button>
              <button
                type="button"
                className="btn red"
                disabled={actionLoading}
                onClick={() => handleAction('ARRANGE_RECOVERY')}
              >
                {actionLoading ? 'Dispatching...' : 'Confirm Dispatch'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
