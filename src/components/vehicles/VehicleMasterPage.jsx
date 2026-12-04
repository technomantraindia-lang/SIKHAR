import React, { useState, useEffect, useCallback } from 'react';
import {
  Search,
  Plus,
  AlertTriangle,
  CheckCircle2,
  MapPin,
  ChevronRight,
  Car,
  ArrowLeftRight,
  X,
  Trash2
} from '../common/Icons';
import { fetchFleetTowerApi, deleteVehicleApi } from '../../services/api';

const PAGE_SIZE = 10;

export default function VehicleMasterPage({
  onSelectVehicle,
  onOpenAddVehicle,
  onOpenAssignment,
  onBackToDashboard
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [vehicles, setVehicles] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [toastMessage, setToastMessage] = useState(null);

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const loadVehicleData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await fetchFleetTowerApi('all', searchQuery);
      if (data && data.vehicles) {
        setVehicles(data.vehicles);
      }
    } catch (err) {
      console.error('Failed to load vehicle registry:', err);
      setError('Unable to load vehicle master records. Please verify backend connection.');
    } finally {
      setLoading(false);
    }
  }, [searchQuery]);

  useEffect(() => {
    loadVehicleData();
  }, [loadVehicleData]);

  const handleDeleteVehicle = async (veh) => {
    const isAssigned = veh.driver && veh.driver !== 'Unassigned' && veh.driver !== 'Yard Inventory';
    const confirmMsg = isAssigned
      ? `Are you sure you want to permanently delete vehicle "${veh.registration}" (${veh.model})?\n\nAssigned driver "${veh.driver}" will automatically be unassigned.`
      : `Are you sure you want to permanently delete vehicle "${veh.registration}" from the fleet registry?`;

    if (!window.confirm(confirmMsg)) return;

    try {
      const res = await deleteVehicleApi(veh.id || veh.registration);
      showToast(res.message || `Vehicle ${veh.registration} deleted successfully.`);
      loadVehicleData();
    } catch (err) {
      alert('Failed to delete vehicle: ' + (err.message || 'Unknown error'));
    }
  };

  const filteredVehicles = vehicles.filter((v) => {
    if (searchQuery.trim() !== '') {
      const q = searchQuery.toLowerCase();
      const matchSearch =
        (v.registration && v.registration.toLowerCase().includes(q)) ||
        (v.model && v.model.toLowerCase().includes(q)) ||
        (v.driver && v.driver.toLowerCase().includes(q)) ||
        (v.location && v.location.toLowerCase().includes(q)) ||
        (v.hub && v.hub.toLowerCase().includes(q));
      if (!matchSearch) return false;
    }

    if (statusFilter !== 'all') {
      const s = (v.status || '').toLowerCase();
      if (statusFilter === 'onroad' && !s.includes('road')) return false;
      if (statusFilter === 'workshop' && !s.includes('workshop') && !s.includes('maintenance')) return false;
      if (statusFilter === 'ready' && !s.includes('ready')) return false;
      if (statusFilter === 'breakdown' && !s.includes('breakdown')) return false;
      if (statusFilter === 'leave' && !s.includes('leave')) return false;
      if (statusFilter === 'nonops' && !s.includes('non-ops') && !s.includes('hold')) return false;
    }

    return true;
  });

  const counts = {
    all: vehicles.length,
    onroad: vehicles.filter((v) => (v.status || '').toLowerCase().includes('road')).length,
    workshop: vehicles.filter((v) => {
      const s = (v.status || '').toLowerCase();
      return s.includes('workshop') || s.includes('maintenance');
    }).length,
    ready: vehicles.filter((v) => (v.status || '').toLowerCase().includes('ready')).length,
    breakdown: vehicles.filter((v) => (v.status || '').toLowerCase().includes('breakdown')).length,
    leave: vehicles.filter((v) => (v.status || '').toLowerCase().includes('leave')).length,
    nonops: vehicles.filter((v) => {
      const s = (v.status || '').toLowerCase();
      return s.includes('non-ops') || s.includes('hold');
    }).length
  };

  const totalFiltered = filteredVehicles.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * PAGE_SIZE;
  const paginatedVehicles = filteredVehicles.slice(startIndex, startIndex + PAGE_SIZE);

  return (
    <div className="terminal-content vehicle-master-stage">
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

      {/* Top Header */}
      <div className="command-header">
        <div>
          <div className="breadcrumb-nav">
            <span className="breadcrumb-link" onClick={() => onBackToDashboard && onBackToDashboard()}>
              Dashboard
            </span>
            <ChevronRight size={13} className="breadcrumb-sep" />
            <span className="breadcrumb-active">Vehicles</span>
          </div>
          <h1 className="executive-greeting" style={{ marginTop: '4px' }}>
            Vehicle Master Registry
          </h1>
          <div className="executive-subline">
            Manage fleet vehicles, driver assignment status, odometer readings, and base hub locations.
          </div>
        </div>

        <div className="command-actions-row">
          <button
            type="button"
            className="btn primary"
            onClick={() => onOpenAddVehicle && onOpenAddVehicle()}
            style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <Plus size={15} />
            <span>Onboard Vehicle</span>
          </button>
        </div>
      </div>

      {/* Vehicles Sub-Navigation Tabs */}
      <div className="sikhar-vehicle-subnav-bar">
        <button type="button" className="vehicle-subnav-pill is-active">
          <Car size={16} />
          <span>All Vehicles</span>
          <span className="subnav-pill-count">{vehicles.length}</span>
        </button>

        <button
          type="button"
          className="vehicle-subnav-pill"
          onClick={() => onOpenAssignment && onOpenAssignment()}
        >
          <ArrowLeftRight size={16} />
          <span>Driver Vehicle Allocation</span>
        </button>
      </div>

      {/* Quick Summary Strip */}
      <div className="vm-summary-strip">
        <div className="vm-stat-pill">
          <span className="vm-stat-label">Total Vehicles:</span>
          <strong className="vm-stat-value">{counts.all}</strong>
        </div>
        <div className="vm-stat-divider" />
        <div className="vm-stat-pill">
          <span className="pulse-dot green" />
          <span className="vm-stat-label">On Road:</span>
          <strong className="vm-stat-value green">{counts.onroad}</strong>
        </div>
        <div className="vm-stat-divider" />
        <div className="vm-stat-pill">
          <span className="pulse-dot amber" />
          <span className="vm-stat-label">In Maintenance:</span>
          <strong className="vm-stat-value amber">{counts.workshop}</strong>
        </div>
        <div className="vm-stat-divider" />
        <div className="vm-stat-pill">
          <span className="pulse-dot cyan" />
          <span className="vm-stat-label">Ready Yard Stock:</span>
          <strong className="vm-stat-value cyan">{counts.ready}</strong>
        </div>
        <div className="vm-stat-divider" />
        <div className="vm-stat-pill">
          <span className="pulse-dot red" />
          <span className="vm-stat-label">Breakdown:</span>
          <strong className="vm-stat-value red">{counts.breakdown}</strong>
        </div>
      </div>

      {/* Filter Tabs + Compact Search Bar */}
      <div className="vm-toolbar-container">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px'
          }}
        >
          <div className="vm-status-segmented-bar" style={{ marginBottom: 0 }}>
            {[
              { id: 'all', label: 'All Fleet', count: counts.all },
              { id: 'onroad', label: 'On Road', count: counts.onroad },
              { id: 'workshop', label: 'In Maintenance', count: counts.workshop },
              { id: 'ready', label: 'Ready to Deploy', count: counts.ready },
              { id: 'breakdown', label: 'Breakdown', count: counts.breakdown },
              { id: 'leave', label: 'Driver Leave', count: counts.leave },
              { id: 'nonops', label: 'Non-Ops Hold', count: counts.nonops }
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`vm-status-tab ${statusFilter === tab.id ? 'active' : ''}`}
                onClick={() => {
                  setStatusFilter(tab.id);
                  setCurrentPage(1);
                }}
              >
                <span>{tab.label}</span>
                <span className="vm-tab-count">{tab.count}</span>
              </button>
            ))}
          </div>

          <div
            className="vm-search-input-wrap"
            style={{ width: '280px', maxWidth: '100%', flex: '0 0 auto' }}
          >
            <Search size={15} color="#94a3b8" />
            <input
              type="text"
              placeholder="Search plate, model, or hub..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
            />
            {searchQuery && (
              <button
                type="button"
                className="vm-clear-btn"
                onClick={() => {
                  setSearchQuery('');
                  setCurrentPage(1);
                }}
              >
                ✕
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Table Registry View */}
      {loading ? (
        <div className="vm-empty-state-box">
          <div className="spinner" style={{ margin: '0 auto 14px' }}></div>
          <h4>Loading Vehicle Registry...</h4>
          <p>Fetching fleet vehicle records.</p>
        </div>
      ) : error ? (
        <div className="vm-empty-state-box error">
          <AlertTriangle size={32} color="#dc2626" style={{ margin: '0 auto 10px' }} />
          <h4>{error}</h4>
          <button type="button" className="btn primary" onClick={loadVehicleData} style={{ marginTop: '12px' }}>
            Retry
          </button>
        </div>
      ) : filteredVehicles.length === 0 ? (
        <div className="vm-empty-state-box">
          <div style={{ fontSize: '32px', marginBottom: '8px' }}>🚗</div>
          <h4>No Vehicles Found</h4>
          <p>No vehicles match the selected filter criteria.</p>
          <button
            type="button"
            className="btn secondary"
            onClick={() => {
              setSearchQuery('');
              setStatusFilter('all');
              setCurrentPage(1);
            }}
            style={{ marginTop: '12px' }}
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="terminal-panel fleet-table-panel" style={{ marginTop: '0' }}>
          <div className="table-responsive">
            <table className="terminal-data-table vehicle-master-table">
              <thead>
                <tr>
                  <th>Vehicle &amp; Registration</th>
                  <th>Operational Status</th>
                  <th>Assigned Driver</th>
                  <th>Odometer &amp; Hub</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedVehicles.map((vehicle) => {
                  const statusStr = vehicle.status || 'Ready to Deploy';
                  const isMaintenance =
                    statusStr.toLowerCase().includes('workshop') ||
                    statusStr.toLowerCase().includes('maintenance');

                  let statusTheme = 'blue';
                  let statusText = statusStr;
                  if (statusStr === 'On Road') {
                    statusTheme = 'green';
                  } else if (isMaintenance) {
                    statusTheme = 'amber';
                    statusText = 'In Maintenance';
                  } else if (statusStr.includes('Breakdown')) {
                    statusTheme = 'red';
                  } else if (statusStr.includes('Leave')) {
                    statusTheme = 'purple';
                  } else if (statusStr.includes('Non-Ops')) {
                    statusTheme = 'muted';
                  }

                  const isAssigned = Boolean(
                    vehicle.driver &&
                      vehicle.driver !== 'Unassigned' &&
                      vehicle.driver !== 'Yard Inventory'
                  );

                  const hubLabel =
                    vehicle.hub ||
                    vehicle.location?.split('·')[0]?.trim() ||
                    'Central Yard';

                  return (
                    <tr
                      key={vehicle.id || vehicle.registration}
                      className="table-row-clickable"
                      onClick={() => onSelectVehicle && onSelectVehicle(vehicle.id || vehicle.registration)}
                    >
                      <td>
                        <div className="table-vehicle-cell">
                          <div className="table-hsrp-badge">
                            <div className="table-hsrp-ind">
                              <span>IND</span>
                            </div>
                            <span className="table-hsrp-number">{vehicle.registration}</span>
                          </div>
                          <span className="table-vehicle-model">{vehicle.model}</span>
                        </div>
                      </td>

                      <td>
                        <span className={`table-status-pill ${statusTheme}`}>
                          <span className={`table-status-dot ${statusTheme}`} />
                          <span>{statusText}</span>
                        </span>
                      </td>

                      <td>
                        {isAssigned ? (
                          <span className="badge-assigned-signed" style={{ fontSize: '11.5px', padding: '4px 10px' }}>
                            ✓ Assigned
                          </span>
                        ) : (
                          <span className="badge-not-assigned" style={{ fontSize: '11.5px', padding: '4px 10px' }}>
                            Not Assigned
                          </span>
                        )}
                      </td>

                      <td>
                        <div className="table-hub-cell">
                          <span className="table-odo-val">{vehicle.odometer || '0 km'}</span>
                          <div className="table-hub-sub">
                            <MapPin size={11} className="table-hub-pin" />
                            <span className="table-hub-name">{hubLabel}</span>
                          </div>
                        </div>
                      </td>

                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                          <button
                            type="button"
                            className="table-action-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (onSelectVehicle) {
                                onSelectVehicle(vehicle.id || vehicle.registration);
                              }
                            }}
                          >
                            <span>View</span>
                            <ChevronRight size={13} className="action-arrow" />
                          </button>
                          <button
                            type="button"
                            className="table-delete-btn"
                            title={`Delete vehicle ${vehicle.registration}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteVehicle(vehicle);
                            }}
                          >
                            <Trash2 size={12} />
                            <span>Delete</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="fleet-table-footer">
            <span>
              Showing <strong>{totalFiltered === 0 ? 0 : startIndex + 1}–{Math.min(startIndex + PAGE_SIZE, totalFiltered)}</strong> of{' '}
              <strong>{totalFiltered}</strong> vehicles
            </span>

            {totalPages > 1 ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <button
                  type="button"
                  className="table-action-btn"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  style={{ opacity: safePage <= 1 ? 0.5 : 1 }}
                >
                  ← Previous
                </button>
                <span style={{ fontSize: '12.5px', color: '#475569' }}>
                  Page <strong>{safePage}</strong> of <strong>{totalPages}</strong>
                </span>
                <button
                  type="button"
                  className="table-action-btn"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  style={{ opacity: safePage >= totalPages ? 0.5 : 1 }}
                >
                  Next →
                </button>
              </div>
            ) : (
              <span style={{ color: '#64748b', fontSize: '12px' }}>
                Click any row to view vehicle details
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
