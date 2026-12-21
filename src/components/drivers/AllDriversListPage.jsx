import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Search,
  Users,
  Car,
  Phone,
  ChevronRight,
  RefreshCw,
  Plus,
  CheckCircle2,
  Grid,
  List,
  Shield,
  FileText,
  Trash2
} from '../common/Icons';
import { fetchDriversApi, deleteDriverApi } from '../../services/api';

export default function AllDriversListPage({ onBack, onSelectDriver, onAddDriver }) {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState({
    summary: {},
    actionQueue: [],
    drivers: []
  });
  const [activeFilter, setActiveFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState('table'); // 'table' | 'grid'
  const [sortBy, setSortBy] = useState('default'); // 'default' | 'name' | 'gross' | 'trips' | 'wallet'
  const [sortOrder, setSortOrder] = useState('desc');
  const [toastMessage, setToastMessage] = useState(null);

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const loadAllDrivers = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetchDriversApi(activeFilter, 'all', searchQuery);
      setData(res);
    } catch (err) {
      console.error('Failed to load driver directory:', err);
    } finally {
      setLoading(false);
    }
  }, [activeFilter, searchQuery]);

  useEffect(() => {
    loadAllDrivers();
  }, [loadAllDrivers]);

  const handleDeleteDriver = async (drv, e) => {
    if (e && e.stopPropagation) e.stopPropagation();
    const hasCar = drv.vehicle && drv.vehicle.registration && drv.vehicle.registration !== 'Unassigned';
    const confirmMsg = hasCar
      ? `Are you sure you want to permanently delete driver "${drv.name}" (${drv.id})?\n\n🚗 Assigned vehicle "${drv.vehicle.registration}" will automatically be UNASSIGNED and returned to ready yard stock.`
      : `Are you sure you want to permanently delete driver "${drv.name}" (${drv.id})?`;

    if (!window.confirm(confirmMsg)) {
      return;
    }
    try {
      await deleteDriverApi(drv.id);
      showToast(`✓ Driver ${drv.name} deleted successfully${hasCar ? ` and vehicle ${drv.vehicle.registration} unassigned.` : '.'}`);
      loadAllDrivers();
    } catch (err) {
      alert('Failed to delete driver: ' + (err.message || 'Unknown error'));
    }
  };

  const { summary = {}, drivers = [] } = data;

  // Sorted drivers
  const sortedDrivers = useMemo(() => {
    if (!drivers || drivers.length === 0) return [];
    const list = [...drivers];

    if (sortBy === 'name') {
      list.sort((a, b) => {
        const cmp = (a.name || '').localeCompare(b.name || '');
        return sortOrder === 'asc' ? cmp : -cmp;
      });
    } else if (sortBy === 'gross') {
      list.sort((a, b) => {
        const valA = parseInt((a.todayGross || '0').replace(/[^0-9]/g, ''), 10) || 0;
        const valB = parseInt((b.todayGross || '0').replace(/[^0-9]/g, ''), 10) || 0;
        return sortOrder === 'asc' ? valA - valB : valB - valA;
      });
    } else if (sortBy === 'trips') {
      list.sort((a, b) => {
        const valA = a.todayTrips || 0;
        const valB = b.todayTrips || 0;
        return sortOrder === 'asc' ? valA - valB : valB - valA;
      });
    } else if (sortBy === 'wallet') {
      list.sort((a, b) => {
        const valA = a.wallet?.spendableBalance || 0;
        const valB = b.wallet?.spendableBalance || 0;
        return sortOrder === 'asc' ? valA - valB : valB - valA;
      });
    }
    return list;
  }, [drivers, sortBy, sortOrder]);

  const filterTabs = [
    { id: 'all', label: 'All Drivers', count: summary.totalDrivers || drivers.length },
    { id: 'duty', label: 'On Road', count: summary.onDuty || 0, color: 'green' },
    { id: 'leave', label: 'On Leave', count: summary.onLeave || 0, color: 'orange' },
    { id: 'suspended', label: 'Suspended', count: summary.suspended || 0, color: 'red' },
    { id: 'unassigned', label: 'Not Assigned', count: summary.unassigned || 0, color: 'purple' },
    { id: 'wallet', label: 'Wallet Alerts', count: summary.walletBreached || 0, color: 'red' }
  ];

  return (
    <div className="all-drivers-page-container">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="driver-action-toast-float">
          <CheckCircle2 size={16} className="text-green" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* 1. Executive Top Breadcrumb & Actions Bar */}
      <div className="all-drivers-top-bar">
        <div className="all-drivers-nav-left">
          <button 
            type="button" 
            className="btn-back-to-tower" 
            onClick={onBack}
            title="Return to Driver Control Tower"
          >
            <span className="back-arrow-icon">←</span>
            <span>Back to Driver Control Tower</span>
          </button>
          <div className="all-drivers-breadcrumb-trail">
            <span className="crumb-sep">/</span>
            <span className="crumb-tag">Operations Center</span>
            <span className="crumb-sep">/</span>
            <span className="crumb-active">Commercial Driver Master Directory</span>
          </div>
        </div>

        <div className="all-drivers-nav-right">
          <button 
            type="button" 
            className="btn-driver-sync" 
            onClick={() => {
              loadAllDrivers();
              showToast('Driver roster synced with server.');
            }} 
            title="Refresh Live Data"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            <span>Sync Roster</span>
          </button>
          {onAddDriver && (
            <button 
              type="button" 
              className="btn-driver-add-new" 
              onClick={onAddDriver}
            >
              <Plus size={16} />
              <span>+ Onboard New Driver</span>
            </button>
          )}
        </div>
      </div>

      {/* 2. Scenic Master Header Banner */}
      <div className="all-drivers-hero-banner">
        <div className="hero-banner-content">
          <div className="hero-badge-pill">
            <span className="live-pulsing-green-dot"></span>
            <span>CENTRAL CREW REPOSITORY • 100% VERIFIED COMMERCIAL LICENCES</span>
          </div>
          <h1 className="hero-banner-heading">Commercial Fleet Driver Directory</h1>
          <p className="hero-banner-description">
            Complete institutional view of all registered drivers across Delhi-NCR. Click any driver to inspect real-time shifts, 3-pocket wallets, vehicle telemetry, and deal terms.
          </p>
        </div>

        {/* Live Quick Counters */}
        <div className="hero-stats-capsules">
          <div className="hero-stat-cap">
            <span className="stat-cap-num">{summary.totalDrivers ?? drivers.length}</span>
            <span className="stat-cap-lbl">Total Crew</span>
          </div>
          <div className="hero-stat-cap on-duty">
            <span className="stat-cap-num text-green">{summary.onDuty ?? 0}</span>
            <span className="stat-cap-lbl">On Road</span>
          </div>
          <div className="hero-stat-cap wallet-alert">
            <span className="stat-cap-num text-red">{summary.walletBreached ?? 0}</span>
            <span className="stat-cap-lbl">Wallet Alerts</span>
          </div>
        </div>
      </div>

      {/* 3. Master Interactive Filter Toolbar */}
      <div className="all-drivers-toolbar-card">
        {/* Row 1: Search and Filter Pills */}
        <div className="toolbar-primary-row">
          <div className="driver-search-box-large">
            <Search size={17} className="search-box-icon" />
            <input
              type="text"
              placeholder="Search by driver name, mobile, vehicle plate (DL52...), DL, or PAN card..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="search-input-field"
            />
            {searchQuery && (
              <button 
                type="button" 
                className="btn-clear-search" 
                onClick={() => setSearchQuery('')}
              >
                ✕ Clear
              </button>
            )}
          </div>

          <div className="toolbar-view-controls">
            {/* View Mode Toggle: Table vs Grid */}
            <div className="view-mode-toggle-group">
              <button
                type="button"
                className={`view-mode-btn ${viewMode === 'table' ? 'is-active' : ''}`}
                onClick={() => setViewMode('table')}
                title="Table View (Data Rich)"
              >
                <List size={15} />
                <span>Table</span>
              </button>
              <button
                type="button"
                className={`view-mode-btn ${viewMode === 'grid' ? 'is-active' : ''}`}
                onClick={() => setViewMode('grid')}
                title="Card Grid View (Visual 3D)"
              >
                <Grid size={15} />
                <span>Cards</span>
              </button>
            </div>

            {/* Sort Dropdown & Order Toggle */}
            <div className="sort-selector-wrap">
              <span className="sort-label">Sort:</span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="sort-dropdown-select"
              >
                <option value="default">Default Order</option>
                <option value="name">Driver Name</option>
                <option value="gross">Today Gross</option>
                <option value="trips">Shift Trips</option>
                <option value="wallet">Spendable Wallet</option>
              </select>
              <button
                type="button"
                className="view-mode-btn"
                style={{ padding: '4px 8px', fontSize: '11px', fontWeight: '700' }}
                onClick={() => setSortOrder(prev => prev === 'desc' ? 'asc' : 'desc')}
                title={`Sort Direction: ${sortOrder.toUpperCase()}`}
              >
                {sortOrder === 'desc' ? '↓ Desc' : '↑ Asc'}
              </button>
            </div>
          </div>
        </div>

        {/* Row 2: Status Category Filter Chips */}
        <div className="toolbar-filter-chips-row">
          <div className="filter-chips-list">
            {filterTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`filter-chip-button ${activeFilter === tab.id ? 'is-active' : ''} ${tab.color || 'blue'}`}
                onClick={() => setActiveFilter(tab.id)}
              >
                <span className="chip-label">{tab.label}</span>
                <span className="chip-count-badge">{tab.count}</span>
              </button>
            ))}
          </div>

          <div className="toolbar-meta-count">
            <span>
              Showing <strong>{sortedDrivers.length}</strong> of <strong>{summary.totalDrivers || 63}</strong> commercial drivers
            </span>
          </div>
        </div>
      </div>

      {/* 4. DRIVER LIST VIEW CONTENT (TABLE OR GRID) */}
      {loading ? (
        <div className="all-drivers-loading-panel">
          <div className="luxury-spinner"></div>
          <p>Syncing verified commercial driver directory...</p>
        </div>
      ) : sortedDrivers.length === 0 ? (
        <div className="all-drivers-empty-state">
          <div className="empty-state-icon-box">
            <Users size={40} className="text-muted" />
          </div>
          <h3>No Drivers Found</h3>
          <p>
            No driver records matched your filter <strong>"{activeFilter}"</strong> or search query <strong>"{searchQuery}"</strong>.
          </p>
          <button
            type="button"
            className="btn-reset-filters"
            onClick={() => {
              setActiveFilter('all');
              setSearchQuery('');
            }}
          >
            Reset Filters & View All
          </button>
        </div>
      ) : viewMode === 'table' ? (
        /* ================= TABLE VIEW ================= */
        <div className="all-drivers-table-card">
          <div className="table-responsive-wrapper">
            <table className="luxury-driver-table">
              <thead>
                <tr>
                  <th style={{ width: '280px' }}>Commercial Driver Profile</th>
                  <th>Assigned Vehicle</th>
                  <th>Duty Shift Status</th>
                  <th>Today Gross</th>
                  <th>Trips</th>
                  <th>3-Pocket Wallet</th>
                  <th>KYC / DL Expiry</th>
                  <th>Daily Deal</th>
                  <th style={{ textAlign: 'right', paddingRight: '20px' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {sortedDrivers.map((drv) => {
                  const initials = drv.name
                    ? drv.name.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase()
                    : 'DR';

                  const hasAssignedVehicle = Boolean(
                    (drv.vehicle?.registration && drv.vehicle.registration !== 'Unassigned') ||
                    (drv.todayVehicle?.registration && drv.todayVehicle.registration !== 'Unassigned')
                  );
                  const isLeave = drv.status === 'On Leave';
                  const isSuspended = drv.status === 'Suspended';
                  const isDuty = !isLeave && !isSuspended && (hasAssignedVehicle || drv.status === 'On Duty');
                  const statusLabel = isLeave ? 'On Leave' : isSuspended ? 'Suspended' : isDuty ? 'On Road' : 'Not Assigned';

                  return (
                    <tr
                      key={drv.id}
                      className="driver-luxury-row"
                      onClick={() => onSelectDriver(drv.id)}
                      title={`Click to open full profile for ${drv.name}`}
                    >
                      {/* Driver Column */}
                      <td>
                        <div className="table-profile-cell">
                          <div className="table-avatar-wrapper">
                            <div className="table-avatar-circle">{initials}</div>
                            <span className={`table-avatar-dot ${isDuty ? 'online' : isLeave ? 'away' : isSuspended ? 'blocked' : 'standby'}`}></span>
                          </div>
                          <div className="table-profile-info">
                            <strong className="table-driver-name">{drv.name}</strong>
                            <div className="table-sub-row">
                              <span className="table-driver-phone">
                                <Phone size={11} className="inline mr-1" />
                                {drv.phone}
                              </span>
                              {drv.email && (
                                <span style={{ fontSize: '11px', color: '#64748b' }}>
                                  ✉ {drv.email}
                                </span>
                              )}
                              <span className="table-rating-pill">★ {drv.rating || '4.8'}</span>
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Vehicle Column */}
                      <td>
                        {drv.vehicle && drv.vehicle.registration && drv.vehicle.registration !== 'Unassigned' ? (
                          <div className="table-vehicle-cell">
                            <div className="plate-badge-row">
                              <span className="table-car-plate">{drv.vehicle.registration}</span>
                              <span className="badge-assigned-signed" title="Car assigned on active commercial lease">
                                ✓ ASSIGNED
                              </span>
                              <span className={`fuel-badge ${drv.vehicle.type === 'EV' ? 'ev' : 'cng'}`}>
                                {drv.vehicle.type || 'CNG'}
                              </span>
                            </div>
                            <span className="table-car-sub">{drv.vehicle.model} • {drv.deal?.rate || '₹1,000 / day'}</span>
                          </div>
                        ) : (
                          <div className="table-vehicle-cell">
                            <span className="badge-not-assigned">⚠️ NOT ASSIGNED</span>
                            <span className="table-car-sub" style={{ color: '#94a3b8' }}>Available for Vehicle Handover</span>
                          </div>
                        )}
                      </td>

                      {/* Status Column */}
                      <td>
                        <span
                          className={`table-status-badge ${
                            isDuty ? 'status-green' : isLeave ? 'status-orange' : isSuspended ? 'status-red' : 'status-blue'
                          }`}
                        >
                          <span className="status-pulsing-bullet"></span>
                          <span>{statusLabel}</span>
                        </span>
                      </td>

                      {/* Today Gross */}
                      <td>
                        <strong className="table-money-val">{drv.todayGross || '₹0'}</strong>
                      </td>

                      {/* Trips */}
                      <td>
                        <span className="table-trips-chip">{drv.todayTrips || 0} trips</span>
                      </td>

                      {/* Wallet Balance */}
                      <td>
                        <div className="table-wallet-cell">
                          {drv.wallet?.outstandingDues > 0 ? (
                            <>
                              <strong className="wallet-amt-text bad text-amber" style={{ color: '#ea580c' }}>
                                Due: ₹{drv.wallet.outstandingDues.toLocaleString('en-IN')}
                              </strong>
                              <span
                                className="table-wallet-tag"
                                style={{ background: '#fff7ed', color: '#c2410c', borderColor: '#fdba74', fontWeight: '700' }}
                              >
                                ⏳ Pending Payment
                              </span>
                            </>
                          ) : (
                            <>
                              <strong
                                className={`wallet-amt-text ${
                                  drv.wallet?.status === 'Breached'
                                    ? 'bad'
                                    : drv.wallet?.status === 'Low Balance'
                                    ? 'warn'
                                    : 'good'
                                }`}
                              >
                                ₹{drv.wallet?.spendableBalance?.toLocaleString('en-IN') || 0}
                              </strong>
                              <span
                                className={`table-wallet-tag ${
                                  drv.wallet?.status === 'Breached'
                                    ? 'bad'
                                    : drv.wallet?.status === 'Low Balance'
                                    ? 'warn'
                                    : 'good'
                                }`}
                              >
                                {drv.wallet?.status || 'Healthy'}
                              </span>
                            </>
                          )}
                        </div>
                      </td>

                      {/* DL Expiry & PAN */}
                      <td>
                        <div className="table-dl-cell">
                          <span className="dl-expiry-date">{drv.kyc?.dlExpiry || 'Valid 2029'}</span>
                          <div className="table-sub-row" style={{ marginTop: '3px' }}>
                            <span className="dl-verified-tag">✓ RTO</span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectDriver(drv.id, 'kyc');
                              }}
                              style={{
                                padding: '2px 7px',
                                borderRadius: '4px',
                                background: '#0284c7',
                                border: '1px solid #38bdf8',
                                color: '#ffffff',
                                fontSize: '10.5px',
                                fontWeight: 700,
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px'
                              }}
                              title="View and manage attached KYC documents"
                            >
                              <FileText size={10} />
                              <span>Docs ({drv.documents ? drv.documents.length : (drv.kyc?.panCard ? 3 : 2)})</span>
                            </button>
                            {drv.kyc?.panCard && (
                              <span className="dl-verified-tag" style={{ background: '#f1f5f9', color: '#475569', borderColor: '#cbd5e1' }} title={`PAN: ${drv.kyc.panCard}`}>
                                PAN: {drv.kyc.panCard}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Deal Type */}
                      <td>
                        <span className="table-deal-text">{drv.deal?.type || 'No lease assigned'}</span>
                      </td>

                      {/* Action Chevron */}
                      <td style={{ textAlign: 'right', paddingRight: '20px' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectDriver(drv.id, 'kyc');
                            }}
                            style={{
                              padding: '5px 10px',
                              borderRadius: '6px',
                              background: '#0284c7',
                              border: '1px solid #38bdf8',
                              color: '#ffffff',
                              fontSize: '11px',
                              fontWeight: 700,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px'
                            }}
                            title="Manage Driver Documents (Admin)"
                          >
                            <FileText size={12} />
                            <span>Documents</span>
                          </button>

                          <button
                            type="button"
                            className="table-action-open-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectDriver(drv.id);
                            }}
                            title="Open Driver Details"
                          >
                            <span>Profile</span>
                            <ChevronRight size={15} />
                          </button>

                          <button
                            type="button"
                            onClick={(e) => handleDeleteDriver(drv, e)}
                            style={{
                              padding: '5px 8px',
                              borderRadius: '6px',
                              background: '#fee2e2',
                              border: '1px solid #fca5a5',
                              color: '#dc2626',
                              fontSize: '11px',
                              fontWeight: 700,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '3px'
                            }}
                            title={`Delete driver ${drv.name}`}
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
        </div>
      ) : (
        /* ================= CARDS GRID VIEW ================= */
        <div className="all-drivers-grid-layout">
          {sortedDrivers.map((drv) => {
            const initials = drv.name
              ? drv.name.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase()
              : 'DR';

            const hasAssignedVehicle = Boolean(
              (drv.vehicle?.registration && drv.vehicle.registration !== 'Unassigned') ||
              (drv.todayVehicle?.registration && drv.todayVehicle.registration !== 'Unassigned')
            );
            const isLeave = drv.status === 'On Leave';
            const isSuspended = drv.status === 'Suspended';
            const isDuty = !isLeave && !isSuspended && (hasAssignedVehicle || drv.status === 'On Duty');
            const statusLabel = isLeave ? 'On Leave' : isSuspended ? 'Suspended' : isDuty ? 'On Road' : 'Not Assigned';

            return (
              <div
                key={drv.id}
                className="luxury-driver-card"
                onClick={() => onSelectDriver(drv.id)}
              >
                {/* Card Top Row: Avatar & Status */}
                <div className="driver-card-top-header">
                  <div className="card-avatar-with-dot">
                    <div className="card-avatar-circle">{initials}</div>
                    <span className={`card-avatar-pip ${isDuty ? 'online' : isLeave ? 'away' : isSuspended ? 'blocked' : 'standby'}`}></span>
                  </div>

                  <div className="card-header-headings">
                    <strong className="card-driver-name">{drv.name}</strong>
                    <span className="card-driver-phone">
                      <Phone size={11} className="inline mr-1" />
                      {drv.phone}
                    </span>
                    {drv.email && (
                      <span style={{ fontSize: '11px', color: '#64748b' }}>
                        ✉ {drv.email}
                      </span>
                    )}
                  </div>

                  <span
                    className={`card-status-pill ${
                      isDuty ? 'green' : isLeave ? 'orange' : isSuspended ? 'red' : 'blue'
                    }`}
                  >
                    {statusLabel}
                  </span>
                </div>

                {/* Assigned Vehicle Strip */}
                <div className="card-vehicle-strip">
                  {drv.vehicle && drv.vehicle.registration && drv.vehicle.registration !== 'Unassigned' ? (
                    <div className="card-veh-info">
                      <div className="veh-plate-wrap">
                        <Car size={13} className="text-muted" />
                        <strong className="veh-plate-mono">{drv.vehicle.registration}</strong>
                        <span className="badge-assigned-signed" style={{ fontSize: '9px', padding: '1px 5px' }}>✓ ASSIGNED</span>
                      </div>
                      <span className="veh-model-muted">{drv.vehicle.model} • {drv.vehicle.type} • {drv.deal?.rate || '₹1,000 / day'}</span>
                    </div>
                  ) : (
                    <div className="card-standby-info">
                      <span className="badge-not-assigned" style={{ fontSize: '9px', padding: '1px 5px' }}>⚠️ NOT ASSIGNED</span>
                      <span className="standby-text">Standby Crew (No Car Assigned)</span>
                    </div>
                  )}
                </div>

                {/* Performance Metrics Trio */}
                <div className="card-metrics-grid">
                  <div className="card-metric-cell">
                    <span className="metric-lbl">TODAY GROSS</span>
                    <strong className="metric-val text-green">{drv.todayGross || '₹0'}</strong>
                  </div>
                  <div className="card-metric-cell">
                    <span className="metric-lbl">SHIFTS / TRIPS</span>
                    <strong className="metric-val text-navy">{drv.todayTrips || 0} trips</strong>
                  </div>
                  <div className="card-metric-cell">
                    <span className="metric-lbl">
                      {drv.wallet?.outstandingDues > 0 ? 'OUTSTANDING' : 'SPENDABLE'}
                    </span>
                    <strong
                      className={`metric-val ${
                        drv.wallet?.outstandingDues > 0
                          ? 'text-amber'
                          : drv.wallet?.status === 'Breached'
                          ? 'text-red'
                          : 'text-navy'
                      }`}
                      style={drv.wallet?.outstandingDues > 0 ? { color: '#ea580c' } : {}}
                    >
                      {drv.wallet?.outstandingDues > 0
                        ? `₹${drv.wallet.outstandingDues.toLocaleString('en-IN')}`
                        : `₹${drv.wallet?.spendableBalance?.toLocaleString('en-IN') || 0}`}
                    </strong>
                  </div>
                </div>

                {/* Card Footer: Rating & Action Button */}
                <div className="card-footer-action-row" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectDriver(drv.id, 'kyc');
                    }}
                    style={{
                      padding: '5px 10px',
                      borderRadius: '6px',
                      background: '#0284c7',
                      border: '1px solid #38bdf8',
                      color: '#ffffff',
                      fontSize: '11px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px'
                    }}
                    title="View & manage driver attached documents"
                  >
                    <FileText size={12} />
                    <span>Docs ({drv.documents ? drv.documents.length : (drv.kyc?.panCard ? 3 : 2)})</span>
                  </button>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <button
                      type="button"
                      className="btn-card-open-profile"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectDriver(drv.id);
                      }}
                    >
                      <span>View Profile</span>
                      <ChevronRight size={14} />
                    </button>

                    <button
                      type="button"
                      onClick={(e) => handleDeleteDriver(drv, e)}
                      style={{
                        padding: '6px 8px',
                        borderRadius: '6px',
                        background: '#fee2e2',
                        border: '1px solid #fca5a5',
                        color: '#dc2626',
                        fontSize: '11px',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center'
                      }}
                      title={`Delete driver ${drv.name}`}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 5. Bottom Navigation Footer */}
      <div className="all-drivers-page-footer">
        <button
          type="button"
          className="btn-back-to-tower-bottom"
          onClick={onBack}
        >
          <span>← Back to Driver Control Tower</span>
        </button>

        <span className="footer-copyright-text">
          Institutional Fleet Core System • Secured Admin Session
        </span>
      </div>
    </div>
  );
}
