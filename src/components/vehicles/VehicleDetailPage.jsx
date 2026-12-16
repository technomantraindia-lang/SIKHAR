import React, { useState, useEffect, useCallback } from 'react';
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

  const statusStr = vehicle.status || '';
  let statusColor = 'blue';
  if (statusStr === 'On Road') statusColor = 'green';
  else if (statusStr.includes('Workshop') || statusStr.includes('Maintenance')) statusColor = 'amber';
  else if (statusStr.includes('Breakdown')) statusColor = 'red';
  else if (statusStr.includes('Leave')) statusColor = 'purple';
  else if (statusStr.includes('Non-Ops')) statusColor = 'muted';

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
      label: 'Driver Status',
      value: isDriverAssigned ? `Assigned (${vehicle.driver})` : 'Not Assigned'
    },
    ...(vehicle.monthlyEmi ? [{ label: 'Monthly EMI', value: vehicle.monthlyEmi }] : []),
    ...(vehicle.notes ? [{ label: 'Notes', value: vehicle.notes, fullWidth: true }] : [])
  ];

  const complianceRows = [
    { label: 'Commercial Taxi Permit', value: vehicle.permit || vehicle.permitExpiry || 'Not added' },
    { label: 'Comprehensive Insurance', value: vehicle.insurance || vehicle.insuranceExpiry || 'Not added' },
    { label: 'RTO Fitness Certificate', value: vehicle.fitness || vehicle.fitnessExpiry || 'Not added' },
    { label: 'PUC Certificate', value: vehicle.puc || vehicle.pucExpiry || 'Not added' }
  ];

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

      {/* Top Breadcrumb & Action Row */}
      <div className="command-header" style={{ marginBottom: '16px' }}>
        <div>
          <div className="breadcrumb-nav">
            <span className="breadcrumb-link" onClick={onBack}>
              Vehicle Master
            </span>
            <ChevronRight size={14} className="breadcrumb-sep" />
            <span className="breadcrumb-active">{vehicle.registration || vehicle.category || vehicle.model}</span>
          </div>

          <div
            className="vd-title-row"
            style={{ display: 'flex', alignItems: 'center', gap: '16px', marginTop: '6px' }}
          >
            <div className="hsrp-plate-badge large" title="Registration Plate">
              <div className="hsrp-ind-strip">
                <span className="hsrp-chakra">☸</span>
                <span className="hsrp-ind-text">IND</span>
              </div>
              <div className="hsrp-plate-number">{vehicle.registration || 'PENDING'}</div>
            </div>

            <div>
              <h1 className="executive-greeting" style={{ margin: 0, fontSize: '22px' }}>
                {vehicle.category || vehicle.model}
              </h1>
              <div className="executive-subline">
                {vehicle.type ? <>Fuel: <strong>{vehicle.type}</strong></> : null}
                {hubLabel ? <> · Hub: <strong>{hubLabel}</strong></> : null}
              </div>
            </div>
          </div>
        </div>

        <div className="command-actions-row">
          <button type="button" className="btn secondary" onClick={onBack}>
            ← Back to Vehicles
          </button>

          <button
            type="button"
            className="btn secondary"
            onClick={() => onEdit?.(vehicle)}
            title="Edit Vehicle"
          >
            <Edit size={14} />
            <span>Edit Vehicle</span>
          </button>

          <button
            type="button"
            className="btn secondary"
            onClick={handleDeleteVehicle}
            disabled={actionLoading}
            style={{
              background: '#fee2e2',
              color: '#dc2626',
              borderColor: '#fca5a5',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px'
            }}
          >
            <Trash2 size={13} />
            <span>Delete</span>
          </button>

          {statusStr === 'Ready to Deploy' && (
            <button
              type="button"
              className="btn primary"
              onClick={() => setShowDeployModal(true)}
              style={{ background: '#16a34a', borderColor: '#16a34a' }}
            >
              Deploy to Road →
            </button>
          )}

          {statusStr === 'Breakdown' && (
            <button
              type="button"
              className="btn red"
              onClick={() => setShowRecoveryModal(true)}
              style={{ background: '#dc2626', color: '#ffffff' }}
            >
              Dispatch Recovery →
            </button>
          )}

          {statusStr === 'On Road' && (
            <button
              type="button"
              className="btn secondary"
              onClick={() => setShowWorkshopModal(true)}
            >
              <Wrench size={14} />
              <span>Send to Workshop</span>
            </button>
          )}

          {statusStr === 'At Workshop' && (
            <button
              type="button"
              className="btn primary"
              onClick={() => setShowDeployModal(true)}
              style={{ background: '#16a34a', borderColor: '#16a34a' }}
            >
              Deploy to Road →
            </button>
          )}

          {statusStr !== 'Ready to Deploy' && statusStr !== 'At Workshop' && (
            <button
              type="button"
              className="btn secondary"
              onClick={() => handleAction('RETURN_TO_YARD')}
            >
              Return to Yard
            </button>
          )}
        </div>
      </div>

      {/* Clean Status Ribbon Bar (No Health / No Powertrain / No Service Clutter) */}
      <div className="vd-status-bar">
        <div className="vd-status-chip">
          <span className="vd-chip-label">Operational State:</span>
          <span className={`status-pill ${statusColor}`}>
            <span className={`pulse-dot ${statusColor}`} />
            {statusStr}
          </span>
        </div>

        <div className="vd-status-chip">
          <span className="vd-chip-label">Driver Assignment:</span>
          {isDriverAssigned ? (
            <span className="badge-assigned-signed" style={{ fontSize: '11.5px', padding: '3px 10px' }}>
              ✓ Assigned ({vehicle.driver})
            </span>
          ) : (
            <span className="badge-not-assigned" style={{ fontSize: '11.5px', padding: '3px 10px' }}>
              Not Assigned
            </span>
          )}
        </div>

        <div className="vd-status-chip">
          <span className="vd-chip-label">Base Hub:</span>
          <strong style={{ color: '#0f172a' }}>{hubLabel}</strong>
        </div>
      </div>

      {/* Simple 2-Tab Navigation */}
      <div className="vd-tabs-nav">
        <button
          type="button"
          className={`vd-tab-btn ${activeTab === 'overview' ? 'active' : ''}`}
          onClick={() => setActiveTab('overview')}
        >
          <Car size={16} />
          <span>1 · Vehicle Details &amp; Compliance</span>
        </button>

        <button
          type="button"
          className={`vd-tab-btn ${activeTab === 'assignment' ? 'active' : ''}`}
          onClick={() => setActiveTab('assignment')}
        >
          <Users size={16} />
          <span>2 · Assigned Driver</span>
        </button>
      </div>

      {/* Tab Panels */}
      <div className="vd-tab-content-area">
        {/* TAB 1: CLEAN VEHICLE DETAILS & COMPLIANCE */}
        {activeTab === 'overview' && (
          <div className="vd-tab-grid" style={{ alignItems: 'stretch' }}>
            {/* Vehicle Information */}
            <div className="terminal-panel vd-panel" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingBottom: '12px', borderBottom: '1px solid #f1f5f9' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{ width: '34px', height: '34px', borderRadius: '9px', background: '#eff6ff', color: '#2563eb', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Car size={17} />
                  </div>
                  <div>
                    <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 800, color: '#0f172a' }}>Vehicle Information</h3>
                    <div style={{ fontSize: '12px', color: '#64748b' }}>Registration, chassis, hub &amp; assignment details</div>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn secondary"
                  style={{ padding: '5px 12px', fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                  onClick={() => onEdit?.(vehicle)}
                >
                  <Edit size={12} />
                  <span>Edit</span>
                </button>
              </div>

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
                      style={{
                        gridColumn: item.fullWidth || isOddLastItem ? '1 / -1' : undefined,
                        background: '#f8fafc',
                        border: '1px solid #e2e8f0',
                        borderRadius: '10px',
                        padding: '11px 14px'
                      }}
                    >
                      <div style={{ fontSize: '10.5px', fontWeight: 750, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '4px' }}>
                        {item.label}
                      </div>
                      <div style={{
                        fontSize: '13.5px',
                        fontWeight: 700,
                        color: item.label === 'Driver Status'
                          ? (isDriverAssigned ? '#059669' : '#d97706')
                          : '#0f172a',
                        fontFamily: item.mono ? 'monospace' : undefined,
                        wordBreak: 'break-word'
                      }}>
                        {item.value}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* RTO Compliance & Statutory Dates */}
            <div className="terminal-panel vd-panel" style={{ display: 'flex', flexDirection: 'column', gap: '16px', justifyContent: 'space-between' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingBottom: '12px', borderBottom: '1px solid #f1f5f9', marginBottom: '16px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div style={{ width: '34px', height: '34px', borderRadius: '9px', background: '#ecfdf5', color: '#059669', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <Shield size={17} />
                    </div>
                    <div>
                      <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 800, color: '#0f172a' }}>RTO Compliance &amp; Expiry Dates</h3>
                      <div style={{ fontSize: '12px', color: '#64748b' }}>Permit, insurance, fitness &amp; PUC validity</div>
                    </div>
                  </div>
                  <span style={{ background: '#dcfce7', color: '#166534', fontSize: '11px', fontWeight: 700, padding: '4px 10px', borderRadius: '999px' }}>
                    Statutory Records
                  </span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px' }}>
                  {complianceRows.map((item) => {
                    const isMissing = !item.value || item.value === 'Not added';
                    return (
                      <div
                        key={item.label}
                        style={{
                          background: isMissing ? '#f8fafc' : '#f0fdf4',
                          border: `1px solid ${isMissing ? '#e2e8f0' : '#bbf7d0'}`,
                          borderRadius: '10px',
                          padding: '13px 14px'
                        }}
                      >
                        <div style={{ fontSize: '10.5px', fontWeight: 750, color: isMissing ? '#64748b' : '#166534', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '5px' }}>
                          {item.label}
                        </div>
                        <div style={{ fontSize: '13.5px', fontWeight: 700, color: isMissing ? '#64748b' : '#0f172a' }}>
                          {item.value}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div style={{
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: '10px',
                padding: '12px 14px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '10px',
                fontSize: '12.5px',
                color: '#475569'
              }}>
                <span>Need to update RTO expiry dates or vehicle details?</span>
                <button
                  type="button"
                  className="btn secondary"
                  style={{ padding: '5px 12px', fontSize: '12px' }}
                  onClick={() => onEdit?.(vehicle)}
                >
                  Update Compliance Dates →
                </button>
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
                    onClick={() => onNavigateToAssignment && onNavigateToAssignment()}
                  >
                    Assign Driver →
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
