import React, { useState, useEffect, useCallback } from 'react';
import {
  Search,
  Users,
  UserCheck,
  Clock,
  Car,
  Phone,
  CreditCard,
  AlertTriangle,
  ChevronRight,
  Plus,
  RefreshCw,
  Trash2
} from '../common/Icons';
import { fetchDriversApi, deleteDriverApi } from '../../services/api';
import DriverDetailPage from './DriverDetailPage';
import AddDriverPage from './AddDriverPage';
import AllDriversListPage from './AllDriversListPage';

export default function DriverControlTower({ onNavigate }) {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState({
    summary: {},
    actionQueue: [],
    drivers: []
  });
  const [activeFilter, setActiveFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 10;

  // Persisted view states across browser refreshes
  const [selectedDriverId, setSelectedDriverId] = useState(() => {
    try {
      return localStorage.getItem('sikhar_driver_selected_id') || null;
    } catch {
      return null;
    }
  });

  const [showAddPage, setShowAddPage] = useState(() => {
    try {
      return localStorage.getItem('sikhar_driver_view_mode') === 'add';
    } catch {
      return false;
    }
  });

  const [showAllDriversPage, setShowAllDriversPage] = useState(() => {
    try {
      return localStorage.getItem('sikhar_driver_view_mode') === 'all';
    } catch {
      return false;
    }
  });

  const [selectedDriverTab, setSelectedDriverTab] = useState('overview');
  const [editingDriver, setEditingDriver] = useState(null);

  const [actionToast, setActionToast] = useState(null);

  // Load Driver Data
  const loadDrivers = useCallback(async () => {
    try {
      setLoading(true);
      const statusParam = activeFilter === 'wallet' ? 'all' : activeFilter;
      const walletParam = activeFilter === 'wallet' ? 'breached' : 'all';
      const res = await fetchDriversApi(statusParam, walletParam, searchQuery);
      setData(res);
    } catch (err) {
      console.error('Failed to load drivers:', err);
    } finally {
      setLoading(false);
    }
  }, [activeFilter, searchQuery]);

  useEffect(() => {
    loadDrivers();
  }, [loadDrivers]);

  // Show temporary action toast
  const triggerToast = (msg) => {
    setActionToast(msg);
    setTimeout(() => setActionToast(null), 3000);
  };

  const handleSelectDriver = (id, tab = 'overview') => {
    setEditingDriver(null);
    setShowAllDriversPage(false);
    setShowAddPage(false);
    setSelectedDriverId(id);
    setSelectedDriverTab(tab || 'overview');
    try {
      localStorage.setItem('sikhar_driver_selected_id', id);
      localStorage.removeItem('sikhar_driver_view_mode');
    } catch {
      // ignore
    }
  };

  const handleBackToTower = () => {
    setEditingDriver(null);
    setSelectedDriverId(null);
    setSelectedDriverTab('overview');
    setShowAllDriversPage(false);
    setShowAddPage(false);
    try {
      localStorage.removeItem('sikhar_driver_selected_id');
      localStorage.removeItem('sikhar_driver_view_mode');
    } catch {
      // ignore
    }
  };

  const handleDeleteDriver = async (drv) => {
    const hasCar = drv.vehicle && drv.vehicle.registration && drv.vehicle.registration !== 'Unassigned';
    const confirmMsg = hasCar
      ? `Are you sure you want to permanently delete driver "${drv.name}" (${drv.id})?\n\n🚗 Assigned vehicle "${drv.vehicle.registration}" will automatically be UNASSIGNED and returned to available yard stock.`
      : `Are you sure you want to permanently delete driver "${drv.name}" (${drv.id})?`;

    if (!window.confirm(confirmMsg)) return;

    try {
      await deleteDriverApi(drv.id);
      triggerToast(`✓ Driver ${drv.name} deleted${hasCar ? ` and vehicle ${drv.vehicle.registration} unassigned.` : '.'}`);
      loadDrivers();
    } catch (err) {
      alert('Failed to delete driver: ' + (err.message || 'Unknown error'));
    }
  };

  const handleOpenAddDriver = () => {
    setEditingDriver(null);
    setSelectedDriverId(null);
    setShowAllDriversPage(false);
    setShowAddPage(true);
    try {
      localStorage.setItem('sikhar_driver_view_mode', 'add');
      localStorage.removeItem('sikhar_driver_selected_id');
    } catch {
      // ignore
    }
  };

  const handleOpenEditDriver = (driver) => {
    setEditingDriver(driver);
    setSelectedDriverId(null);
    setShowAllDriversPage(false);
    setShowAddPage(true);
    try {
      localStorage.setItem('sikhar_driver_view_mode', 'add');
      localStorage.removeItem('sikhar_driver_selected_id');
    } catch {
      // ignore
    }
  };

  const { summary = {}, drivers = [] } = data;

  const selectFilter = (nextFilter) => {
    setActiveFilter(nextFilter);
    setCurrentPage(1);
  };

  const totalFilteredDrivers = drivers.length;
  const totalPages = Math.max(1, Math.ceil(totalFilteredDrivers / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * PAGE_SIZE;
  const paginatedDrivers = drivers.slice(startIndex, startIndex + PAGE_SIZE);

  const getDriverStatusDisplay = (status, drv = null) => {
    const hasAssignedVehicle = Boolean(
      (drv?.vehicle?.registration && drv.vehicle.registration !== 'Unassigned') ||
      (drv?.todayVehicle?.registration && drv.todayVehicle.registration !== 'Unassigned')
    );
    if (status === 'On Leave') return { label: 'On Leave', cls: 'status-orange' };
    if (status === 'Suspended') return { label: 'Suspended', cls: 'status-red' };
    if (hasAssignedVehicle || status === 'On Duty') return { label: 'On Road', cls: 'status-green' };
    return { label: 'Not Assigned', cls: 'status-blue' };
  };

  // Dedicated Full Driver Page View
  if (selectedDriverId) {
    return (
      <DriverDetailPage
        driverId={selectedDriverId}
        initialTab={selectedDriverTab}
        onBack={handleBackToTower}
        onStatusUpdated={loadDrivers}
        onNavigate={onNavigate}
        onEdit={handleOpenEditDriver}
      />
    );
  }

  // Dedicated Full Driver Directory Page View
  if (showAllDriversPage) {
    return (
      <AllDriversListPage
        onBack={handleBackToTower}
        onSelectDriver={handleSelectDriver}
        onAddDriver={handleOpenAddDriver}
      />
    );
  }

  // Dedicated Onboard Driver Page View
  if (showAddPage) {
    return (
      <AddDriverPage
        key={editingDriver?.id || 'new-driver'}
        onBack={handleBackToTower}
        driver={editingDriver}
        onDriverUpdated={(updatedDriver) => {
          setEditingDriver(null);
          setShowAddPage(false);
          try {
            localStorage.removeItem('sikhar_driver_view_mode');
          } catch {
            // ignore
          }
          handleSelectDriver(updatedDriver.id);
          triggerToast(`Driver ${updatedDriver.name} profile updated successfully!`);
          loadDrivers();
        }}
        onDriverCreated={(newDriver) => {
          setEditingDriver(null);
          setShowAddPage(false);
          try {
            localStorage.removeItem('sikhar_driver_view_mode');
          } catch {
            // ignore
          }
          handleSelectDriver(newDriver.id);
          triggerToast(`Driver ${newDriver.name} successfully onboarded!`);
          loadDrivers();
        }}
      />
    );
  }

  const totalDriversCount = summary.totalDrivers ?? 0;
  const onDutyCount = summary.onDuty ?? 0;
  const onDutyPct = totalDriversCount > 0 ? ((onDutyCount / totalDriversCount) * 100).toFixed(1) : '0.0';

  return (
    <div className="driver-control-tower-viewport">
      {/* Toast Notification */}
      {actionToast && (
        <div className="driver-action-toast">
          <span>✓</span> {actionToast}
        </div>
      )}

      {/* 1. Header Banner & Actions */}
      <div className="driver-scenic-banner">
        <div className="driver-banner-left">
          <div className="driver-banner-badge">
            <span className="live-pulsing-dot"></span>
            <span>DRIVER CONTROL TOWER • REAL-TIME FLEET CREW</span>
          </div>
          <h1 className="driver-banner-title">Driver Operations & Performance Centre</h1>
          <p className="driver-banner-sub">
            Monitor {totalDriversCount} commercial drivers, shift availability, smart wallet health, and licence compliance.
          </p>
        </div>

        <div className="driver-banner-actions">
          <button className="btn-driver-secondary" onClick={loadDrivers} title="Refresh Live Data">
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            <span>Sync</span>
          </button>
          <button className="btn-driver-primary" onClick={handleOpenAddDriver}>
            <Plus size={16} />
            <span>Add Driver</span>
          </button>
        </div>
      </div>

      {/* 2. Top 6 Precision KPI Cards */}
      <div className="driver-kpi-grid">
        <div 
          className={`driver-kpi-card ${activeFilter === 'all' ? 'is-selected' : ''}`}
          onClick={() => selectFilter('all')}
        >
          <div className="driver-kpi-top">
            <span className="driver-kpi-label">TOTAL DRIVERS</span>
            <div className="driver-kpi-icon-box dark">
              <Users size={16} />
            </div>
          </div>
          <div className="driver-kpi-num">{totalDriversCount}</div>
          <div className="driver-kpi-foot">
            <span className="text-muted">{summary.activeContracts ?? 0} active profiles</span>
          </div>
        </div>

        <div 
          className={`driver-kpi-card ${activeFilter === 'duty' ? 'is-selected' : ''}`}
          onClick={() => selectFilter(activeFilter === 'duty' ? 'all' : 'duty')}
        >
          <div className="driver-kpi-top">
            <span className="driver-kpi-label">ON ROAD</span>
            <div className="driver-kpi-icon-box green">
              <UserCheck size={16} />
            </div>
          </div>
          <div className="driver-kpi-num text-green">{onDutyCount}</div>
          <div className="driver-kpi-foot text-muted">
            <span>{onDutyPct}% assigned &amp; on road</span>
          </div>
        </div>

        <div 
          className={`driver-kpi-card ${activeFilter === 'leave' ? 'is-selected' : ''}`}
          onClick={() => selectFilter(activeFilter === 'leave' ? 'all' : 'leave')}
        >
          <div className="driver-kpi-top">
            <span className="driver-kpi-label">ON LEAVE</span>
            <div className="driver-kpi-icon-box orange">
              <Clock size={16} />
            </div>
          </div>
          <div className="driver-kpi-num text-orange">{summary.onLeave ?? 0}</div>
          <div className="driver-kpi-foot text-muted">
            <span>Approved family leave</span>
          </div>
        </div>

        <div 
          className={`driver-kpi-card ${activeFilter === 'suspended' ? 'is-selected' : ''}`}
          onClick={() => selectFilter(activeFilter === 'suspended' ? 'all' : 'suspended')}
        >
          <div className="driver-kpi-top">
            <span className="driver-kpi-label">SUSPENDED</span>
            <div className="driver-kpi-icon-box red">
              <AlertTriangle size={16} />
            </div>
          </div>
          <div className="driver-kpi-num text-red">{summary.suspended ?? 0}</div>
          <div className="driver-kpi-foot text-red">
            <span>Incident / breach block</span>
          </div>
        </div>

        <div 
          className={`driver-kpi-card ${activeFilter === 'unassigned' ? 'is-selected' : ''}`}
          onClick={() => selectFilter(activeFilter === 'unassigned' ? 'all' : 'unassigned')}
        >
          <div className="driver-kpi-top">
            <span className="driver-kpi-label">NOT ASSIGNED</span>
            <div className="driver-kpi-icon-box orange">
              <Car size={16} />
            </div>
          </div>
          <div className="driver-kpi-num text-orange">{summary.unassigned ?? 0}</div>
          <div className="driver-kpi-foot text-muted">
            <span>Without assigned car</span>
          </div>
        </div>

        <div 
          className={`driver-kpi-card ${activeFilter === 'wallet' ? 'is-selected' : ''}`}
          onClick={() => selectFilter(activeFilter === 'wallet' ? 'all' : 'wallet')}
        >
          <div className="driver-kpi-top">
            <span className="driver-kpi-label">WALLET BREACHED</span>
            <div className="driver-kpi-icon-box red">
              <CreditCard size={16} />
            </div>
          </div>
          <div className="driver-kpi-num text-red">{summary.walletBreached ?? 0}</div>
          <div className="driver-kpi-foot text-red">
            <span>Negative balance dues</span>
          </div>
        </div>
      </div>

      {/* 3. Main Split Architecture */}
      <div className="driver-main-split">
        
        {/* Left Column (65%): Driver Operational Registry Table */}
        <div className="driver-registry-card">
          <div className="driver-table-header-row">
            <div className="driver-header-title-box">
              <div className="driver-title-badge-row">
                <h2 className="driver-section-heading">Live Driver Directory</h2>
                <span className="live-pulsing-green-dot ml-2"></span>
              </div>
              <p className="driver-section-sub">
                Click any driver row to inspect their profile, KYC, and smart wallet.
              </p>
            </div>

            <div className="driver-header-actions-group" style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              {/* Compact Search Bar */}
              <div className="driver-search-bar-wrap">
                <Search size={15} className="driver-search-icon" />
                <input
                  type="text"
                  placeholder="Search driver or phone..."
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="driver-search-input"
                />
                {searchQuery && (
                  <button
                    className="driver-clear-search-btn"
                    onClick={() => {
                      setSearchQuery('');
                      setCurrentPage(1);
                    }}
                  >
                    Clear
                  </button>
                )}
              </div>

              {activeFilter !== 'all' && (
                <button
                  type="button"
                  className="driver-filter-pill-btn"
                  onClick={() => selectFilter('all')}
                >
                  Show All Drivers
                </button>
              )}
            </div>
          </div>

          {/* Driver Directory Table */}
          <div className="driver-table-wrapper">
            <table className="driver-table">
              <thead>
                <tr>
                  <th>Driver Profile</th>
                  <th>Driver Status</th>
                  <th>3-Pocket Wallet</th>
                  <th>DL Expiry</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {paginatedDrivers.map((drv) => {
                  const initials = drv.name
                    ? drv.name.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase()
                    : 'DR';
                  const statusInfo = getDriverStatusDisplay(drv.status, drv);

                  return (
                    <tr
                      key={drv.id}
                      className="driver-table-row"
                      onClick={() => handleSelectDriver(drv.id)}
                    >
                      {/* Driver Column */}
                      <td>
                        <div className="driver-cell-profile">
                          <div className="driver-round-avatar">
                            {initials}
                          </div>
                          <div className="driver-profile-text">
                            <strong className="driver-name">{drv.name}</strong>
                            <span className="driver-phone">
                              <Phone size={11} className="inline" />
                              <span>{drv.phone}</span>
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* Driver Availability Status */}
                      <td>
                        <span className={`driver-status-badge ${statusInfo.cls}`}>
                          <span className="status-bullet"></span>
                          <span>{statusInfo.label}</span>
                        </span>
                      </td>

                      {/* Wallet Balance */}
                      <td>
                        <div className="driver-wallet-cell">
                          <strong
                            className={
                              drv.wallet?.status === 'Breached'
                                ? 'text-red'
                                : drv.wallet?.status === 'Low Balance'
                                ? 'text-orange'
                                : 'text-green'
                            }
                          >
                            ₹{drv.wallet?.spendableBalance?.toLocaleString('en-IN') || 0}
                          </strong>
                          <span
                            className={`wallet-mini-tag ${
                              drv.wallet?.status === 'Breached'
                                ? 'bad'
                                : drv.wallet?.status === 'Low Balance'
                                ? 'warn'
                                : 'good'
                            }`}
                          >
                            {drv.wallet?.status}
                          </span>
                        </div>
                      </td>

                      {/* DL Expiry */}
                      <td>
                        <span className="driver-dl-expiry">{drv.kyc?.dlExpiry || '—'}</span>
                      </td>

                      {/* Actions */}
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', justifyContent: 'flex-end' }}>
                          <button
                            className="driver-row-open-btn"
                            title="Open Full Driver Profile Page"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSelectDriver(drv.id);
                            }}
                          >
                            <ChevronRight size={16} />
                          </button>
                          <button
                            type="button"
                            className="driver-row-delete-btn"
                            title={`Delete driver ${drv.name} (Unassigns vehicle)`}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteDriver(drv);
                            }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}

                {paginatedDrivers.length === 0 && !loading && (
                  <tr>
                    <td colSpan="5" className="driver-empty-state">
                      <div className="empty-wrap">
                        <Users size={32} className="text-muted mb-2" />
                        <p>No drivers matched the active filters.</p>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="driver-table-footer">
            <span className="driver-footer-muted">
              Showing <strong>{totalFilteredDrivers === 0 ? 0 : startIndex + 1}–{Math.min(startIndex + PAGE_SIZE, totalFilteredDrivers)}</strong> of <strong>{totalFilteredDrivers}</strong> drivers
            </span>

            {totalPages > 1 && (
              <div className="driver-pagination-controls">
                <button
                  type="button"
                  className="driver-page-btn"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                >
                  ← Previous
                </button>
                <span className="driver-page-indicator">
                  Page <strong>{safePage}</strong> of <strong>{totalPages}</strong>
                </span>
                <button
                  type="button"
                  className="driver-page-btn"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next →
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
