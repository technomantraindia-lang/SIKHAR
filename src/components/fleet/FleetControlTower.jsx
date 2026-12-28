import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Search,
  MapPin,
  Car,
  Cpu,
  Calendar,
  Tag,
  Gauge,
  Fuel,
  Shield,
  Phone,
  CreditCard,
  CheckCircle2,
  FileText,
  Layout,
  User,
  Users,
  Wrench,
  AlertTriangle,
  IndianRupee,
  TrendingUp,
  Truck,
  Eye,
  ChevronRight,
  RefreshCw
} from '../common/Icons';
import { fetchFleetTowerApi, executeVehicleActionApi, assignDriverVehicleApi } from '../../services/api';

const PAGE_SIZE = 10;

function renderStatusDotPill(status = '') {
  const s = String(status || '').trim();
  const cfg =
    s === 'On Road'
      ? { cls: 'status-green', dot: '#10b981', label: 'On Road' }
      : s === 'Ready to Deploy'
        ? { cls: 'status-blue', dot: '#2563eb', label: 'Ready to Deploy' }
        : s === 'At Workshop'
          ? { cls: 'status-amber', dot: '#d97706', label: 'At Workshop' }
          : s === 'Breakdown'
            ? { cls: 'status-red', dot: '#dc2626', label: 'Breakdown' }
            : s === 'Driver On Leave'
              ? { cls: 'status-purple', dot: '#7c3aed', label: 'Driver Leave' }
              : { cls: 'status-slate', dot: '#64748b', label: s || 'Idle' };

  return (
    <span className={`status-badge-pill fleet-dot-pill ${cfg.cls}`}>
      <span className="fleet-status-dot" style={{ background: cfg.dot }} />
      <span>{cfg.label}</span>
    </span>
  );
}

function DriverAvailabilityDonut({ total, onDuty, onLeave, suspended, standby }) {
  const safeTotal = Math.max(0, Number(total) || 0);
  const size = 96;
  const stroke = 12;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;

  const segments = [
    { key: 'duty', val: onDuty, color: '#10b981' },
    { key: 'leave', val: onLeave, color: '#3b82f6' },
    { key: 'susp', val: suspended, color: '#f59e0b' },
    { key: 'standby', val: standby, color: '#cbd5e1' }
  ];

  const arcs = [];
  if (safeTotal > 0) {
    let offset = 0;
    for (const seg of segments) {
      if (seg.val <= 0) continue;
      const len = (seg.val / safeTotal) * circumference;
      arcs.push({ ...seg, dasharray: `${len} ${circumference - len}`, dashoffset: -offset });
      offset += len;
    }
  }

  return (
    <div style={{ position: 'relative', width: `${size}px`, height: `${size}px`, flexShrink: 0 }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="#f1f5f9" strokeWidth={stroke} />
        {arcs.map((arc) => (
          <circle
            key={arc.key}
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={arc.color}
            strokeWidth={stroke}
            strokeDasharray={arc.dasharray}
            strokeDashoffset={arc.dashoffset}
          />
        ))}
      </svg>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
          pointerEvents: 'none'
        }}
      >
        <strong style={{ fontSize: '18px', fontWeight: 850, color: '#0f172a', lineHeight: 1.05 }}>{safeTotal}</strong>
        <span style={{ fontSize: '10.5px', fontWeight: 600, color: '#64748b' }}>Drivers</span>
      </div>
    </div>
  );
}

export default function FleetControlTower({ onNavigate, initialSearch = '' }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeFilter, setActiveFilter] = useState('all');
  const [vehicleTypeFilter, setVehicleTypeFilter] = useState('all');
  const [locationFilter, setLocationFilter] = useState('all');
  const [searchTerm, setSearchTerm] = useState(initialSearch);
  const [currentPage, setCurrentPage] = useState(1);
  const [openMenuId, setOpenMenuId] = useState(null);
  const [assignModalVehicle, setAssignModalVehicle] = useState(null);
  const [assignDriverId, setAssignDriverId] = useState('');
  const [assignDriverSearch, setAssignDriverSearch] = useState('');
  const [assigningDriver, setAssigningDriver] = useState(false);
  const [selectedVehicle, setSelectedVehicle] = useState(null);
  const [activeModalTab, setActiveModalTab] = useState('overview');
  const [actionNotice, setActionNotice] = useState(null);

  // Load live data from Node.js Express backend (/api/fleet)
  const loadFleetData = useCallback(
    async (filter = activeFilter, query = searchTerm, vType = vehicleTypeFilter, loc = locationFilter) => {
      try {
        setLoading(true);
        const result = await fetchFleetTowerApi(filter, query, { vehicleType: vType, location: loc });
        setData(result);
      } catch (err) {
        console.error('Failed to load fleet data:', err);
      } finally {
        setLoading(false);
      }
    },
    [activeFilter, searchTerm, vehicleTypeFilter, locationFilter]
  );

  // Lock background scroll when modal is open
  useEffect(() => {
    if (selectedVehicle) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = 'unset';
    }
    return () => {
      document.body.style.overflow = 'unset';
    };
  }, [selectedVehicle]);

  useEffect(() => {
    const closeMenu = () => setOpenMenuId(null);
    window.addEventListener('click', closeMenu);
    return () => window.removeEventListener('click', closeMenu);
  }, []);

  useEffect(() => {
    loadFleetData();
  }, [loadFleetData]);

  const handleSelectStatusFilter = (nextFilter) => {
    setActiveFilter(nextFilter);
    setCurrentPage(1);
  };

  const handleExecuteAction = async (vehicleId, actionType, payload = {}) => {
    try {
      await executeVehicleActionApi(vehicleId, actionType, payload);
      setActionNotice(`Action executed: ${actionType.replace(/_/g, ' ')} on ${vehicleId}`);
      setTimeout(() => setActionNotice(null), 4000);
      setOpenMenuId(null);
      loadFleetData(activeFilter, searchTerm, vehicleTypeFilter, locationFilter);
      if (selectedVehicle && selectedVehicle.id === vehicleId) {
        setSelectedVehicle(null);
      }
    } catch (err) {
      alert(`Action failed: ${err.message}`);
    }
  };

  const handleAssignDriverSubmit = async (e) => {
    e.preventDefault();
    if (!assignModalVehicle || !assignDriverId) return;
    try {
      setAssigningDriver(true);
      await assignDriverVehicleApi(
        assignDriverId,
        assignModalVehicle.registration,
        assignModalVehicle.model || 'Fleet Vehicle',
        assignModalVehicle.type || 'CNG'
      );
      setActionNotice(`Assigned vehicle ${assignModalVehicle.registration} to driver successfully`);
      setTimeout(() => setActionNotice(null), 4000);
      setAssignModalVehicle(null);
      setAssignDriverId('');
      setAssignDriverSearch('');
      loadFleetData(activeFilter, searchTerm, vehicleTypeFilter, locationFilter);
    } catch (err) {
      alert(`Failed to assign driver: ${err.message}`);
    } finally {
      setAssigningDriver(false);
    }
  };

  const { summary, vehicles = [], actionRequired = [], driverStatus = {}, fleetHealth = {}, locations = [], availableDrivers = [] } = data || {};
  const metrics = summary?.metrics || {};
  const totalCount = Number(metrics.totalFleet?.value ?? vehicles.length ?? 0);
  const onRoadCount = Number(metrics.onRoad?.value ?? 0);
  const atWorkshopCount = Number(metrics.atWorkshop?.value ?? 0);
  const readyCount = Number(metrics.readyToDeploy?.value ?? 0);
  const idleCount = Number(metrics.idle?.value ?? 0);
  const breakdownCount = Number(metrics.breakdown?.value ?? 0);
  const leaveCount = Number(metrics.driverOnLeave?.value ?? 0);
  const utilizationNum = totalCount > 0 ? Math.round((onRoadCount / totalCount) * 1000) / 10 : 0;
  const utilizationStr = `${utilizationNum}%`;
  const [todayLabel] = useState(() => new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }));

  const drvTotal = Number(driverStatus?.total ?? 0);
  const drvOnDuty = Number(driverStatus?.onDuty ?? 0);
  const drvOnLeave = Number(driverStatus?.onLeave ?? 0);
  const drvSuspended = Number(driverStatus?.suspended ?? 0);
  const drvStandby = Number(driverStatus?.unassigned ?? 0);
  const pct = (n) => (drvTotal > 0 ? `${Math.round((n / drvTotal) * 1000) / 10}%` : '0%');
  const fleetPct = (n) => (totalCount > 0 ? `${Math.round((n / totalCount) * 1000) / 10}% of total` : '0% of total');

  const totalPages = Math.max(1, Math.ceil(vehicles.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const pagedVehicles = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return vehicles.slice(start, start + PAGE_SIZE);
  }, [vehicles, safePage]);

  const pageStart = vehicles.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const pageEnd = Math.min(safePage * PAGE_SIZE, vehicles.length);

  if (loading && !data) {
    return (
      <div className="fleet-loading-container">
        <div className="terminal-spinner"></div>
        <p>Loading live fleet records from Node.js backend...</p>
      </div>
    );
  }

  return (
    <div className="fleet-control-tower-viewport">
      {/* 1. Clean Scenic Header Banner */}
      <div className="fleet-scenic-greeting-banner" style={{ marginBottom: '18px' }}>
        <div className="banner-left-greeting">
          <h1 className="banner-greeting-title">Fleet Control Tower</h1>
          <p className="banner-greeting-sub">Live fleet status, dispatch readiness, and driver availability.</p>
        </div>

        <div className="banner-actions-right">
          <div className="banner-date-pill">
            <Calendar size={15} className="banner-calendar-icon" />
            <span>{todayLabel}</span>
          </div>
          <button
            className="banner-export-button"
            onClick={() => {
              const headers = 'Registration,Model,Type,Driver,Status,Location,Next Action\n';
              const rows = vehicles
                .map((v) => `"${v.registration}","${v.model || ''}","${v.type || ''}","${v.driver || ''}","${v.status || ''}","${v.location || ''}","${v.nextAction || ''}"`)
                .join('\n');
              const blob = new Blob([headers + rows], { type: 'text/csv;charset=utf-8;' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `Sikhar_Fleet_Tower_${new Date().toISOString().slice(0, 10)}.csv`;
              a.click();
            }}
          >
            <span>Export Report ▾</span>
          </button>
        </div>
      </div>

      {/* Action Notification Toast */}
      {actionNotice && (
        <div className="fleet-action-toast">
          <span>✓</span> {actionNotice}
        </div>
      )}

      {/* 2. Executive 5-Card KPI Hero Strip */}
      <div className="fleet-kpi-strip-v2">
        <div
          className={`fleet-hero-card ${activeFilter === 'all' ? 'is-selected' : ''}`}
          onClick={() => handleSelectStatusFilter('all')}
        >
          <div className="fleet-kpi-split-row">
            <div className="hero-card-icon-circle blue" style={{ width: '40px', height: '40px', borderRadius: '11px' }}>
              <Truck size={19} />
            </div>
            <div className="fleet-kpi-right-meta">
              <span className="hero-card-label" style={{ textTransform: 'none', fontSize: '12px' }}>Total Fleet</span>
              <div className="hero-card-val" style={{ margin: '2px 0' }}>{totalCount}</div>
              <span className="hero-card-sub">All registered vehicles</span>
            </div>
          </div>
        </div>

        <div
          className={`fleet-hero-card ${activeFilter === 'onroad' ? 'is-selected' : ''}`}
          onClick={() => handleSelectStatusFilter('onroad')}
        >
          <div className="fleet-kpi-split-row">
            <div className="hero-card-icon-circle green" style={{ width: '40px', height: '40px', borderRadius: '11px' }}>
              <Car size={19} />
            </div>
            <div className="fleet-kpi-right-meta">
              <span className="hero-card-label" style={{ textTransform: 'none', fontSize: '12px' }}>Active Vehicles</span>
              <div className="hero-card-val" style={{ margin: '2px 0' }}>{onRoadCount}</div>
              <span className="hero-card-sub">{fleetPct(onRoadCount)}</span>
            </div>
          </div>
          <div className="fleet-mini-progress-track">
            <div className="fleet-mini-progress-fill" style={{ width: `${Math.min(100, utilizationNum)}%` }} />
          </div>
        </div>

        <div
          className={`fleet-hero-card ${activeFilter === 'breakdown' ? 'is-selected' : ''} ${breakdownCount > 0 ? 'is-warm-alert' : ''}`}
          onClick={() => handleSelectStatusFilter('breakdown')}
        >
          <div className="fleet-kpi-split-row">
            <div className="hero-card-icon-circle red" style={{ width: '40px', height: '40px', borderRadius: '11px' }}>
              <AlertTriangle size={19} />
            </div>
            <div className="fleet-kpi-right-meta">
              <span className="hero-card-label" style={{ textTransform: 'none', fontSize: '12px' }}>Breakdown</span>
              <div className="hero-card-val" style={{ margin: '2px 0' }}>{breakdownCount}</div>
              <span className="hero-card-sub">{fleetPct(breakdownCount)}</span>
            </div>
          </div>
        </div>

        <div
          className={`fleet-hero-card ${activeFilter === 'leave' ? 'is-selected' : ''}`}
          onClick={() => handleSelectStatusFilter('leave')}
        >
          <div className="fleet-kpi-split-row">
            <div className="hero-card-icon-circle purple" style={{ width: '40px', height: '40px', borderRadius: '11px' }}>
              <Users size={19} />
            </div>
            <div className="fleet-kpi-right-meta">
              <span className="hero-card-label" style={{ textTransform: 'none', fontSize: '12px' }}>Drivers on Leave</span>
              <div className="hero-card-val" style={{ margin: '2px 0' }}>{leaveCount}</div>
              <span className="hero-card-sub">{fleetPct(leaveCount)}</span>
            </div>
          </div>
        </div>

        <div className="fleet-hero-card" onClick={() => handleSelectStatusFilter('all')}>
          <div className="fleet-kpi-split-row">
            <div className="hero-card-icon-circle green" style={{ width: '40px', height: '40px', borderRadius: '11px' }}>
              <TrendingUp size={19} />
            </div>
            <div className="fleet-kpi-right-meta">
              <span className="hero-card-label" style={{ textTransform: 'none', fontSize: '12px' }}>Fleet Utilization</span>
              <div className="hero-card-val" style={{ margin: '2px 0' }}>{utilizationStr}</div>
              <span className="hero-card-sub text-green">{onRoadCount} of {totalCount} deployed</span>
            </div>
          </div>
        </div>
      </div>

      {/* 3. Main Operational Split */}
      <div className="fleet-main-split-grid">
        {/* Left Section: Live Fleet Table Card */}
        <div className="fleet-card-container table-card-flex" style={{ padding: '18px 20px' }}>
          {/* Clean Underline Tabs */}
          <div className="fleet-tabs-underline">
            {[
              { id: 'all', label: `Monitored Vehicles (${totalCount})` },
              { id: 'onroad', label: `On Road (${onRoadCount})` },
              { id: 'workshop', label: `At Workshop (${atWorkshopCount})` },
              { id: 'ready', label: `Ready to Deploy (${readyCount})` },
              { id: 'idle', label: `Idle (${idleCount})` },
              { id: 'breakdown', label: `Breakdown (${breakdownCount})` },
              { id: 'leave', label: `Driver Leave (${leaveCount})` }
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`fleet-underline-tab ${activeFilter === tab.id ? 'is-active' : ''}`}
                onClick={() => handleSelectStatusFilter(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Filter & Search Toolbar */}
          <div className="fleet-toolbar-controls">
            <div className="fleet-search-input-box">
              <Search size={14} className="search-icon-muted" />
              <input
                type="text"
                placeholder="Search by vehicle no., driver, or location..."
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setCurrentPage(1);
                }}
              />
            </div>

            <select
              className="fleet-toolbar-select"
              value={activeFilter}
              onChange={(e) => handleSelectStatusFilter(e.target.value)}
            >
              <option value="all">All Status</option>
              <option value="onroad">On Road</option>
              <option value="ready">Ready to Deploy</option>
              <option value="idle">Idle</option>
              <option value="workshop">At Workshop</option>
              <option value="breakdown">Breakdown</option>
              <option value="leave">Driver Leave</option>
            </select>

            <select
              className="fleet-toolbar-select"
              value={vehicleTypeFilter}
              onChange={(e) => {
                setVehicleTypeFilter(e.target.value);
                setCurrentPage(1);
              }}
            >
              <option value="all">All Vehicle Type</option>
              <option value="EV">EV</option>
              <option value="CNG">CNG</option>
            </select>

            <select
              className="fleet-toolbar-select"
              value={locationFilter}
              onChange={(e) => {
                setLocationFilter(e.target.value);
                setCurrentPage(1);
              }}
            >
              <option value="all">All Location</option>
              {locations.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>

            <button
              type="button"
              className="fleet-toolbar-refresh-btn"
              title="Refresh live fleet data"
              onClick={() => loadFleetData(activeFilter, searchTerm, vehicleTypeFilter, locationFilter)}
            >
              <RefreshCw size={14} className={loading ? 'spinning-icon' : ''} />
            </button>
          </div>

          {/* Vehicles Table */}
          <div className="fleet-table-wrapper">
            <table className="fleet-table">
              <thead>
                <tr>
                  <th>Vehicle No.</th>
                  <th>Assigned Driver</th>
                  <th>Status</th>
                  <th>Location</th>
                  <th>Next Action</th>
                  <th>Last Updated</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {pagedVehicles.length > 0 ? (
                  pagedVehicles.map((v) => (
                    <tr
                      key={v.id || v.registration}
                      className="fleet-table-row"
                      onClick={() => {
                        setSelectedVehicle(v);
                        setActiveModalTab('overview');
                      }}
                    >
                      <td>
                        <div className="veh-reg-cell">
                          <strong>{v.registration}</strong>
                          <span className={`veh-type-tag ${v.type === 'EV' ? 'tag-ev' : 'tag-cng'}`}>{v.type}</span>
                        </div>
                      </td>
                      <td>
                        <div className="fleet-driver-inline">
                          <User size={13} style={{ color: v.driver === 'Unassigned' ? '#94a3b8' : '#2563eb', flexShrink: 0 }} />
                          <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                            <span style={{ fontWeight: v.driver === 'Unassigned' ? 500 : 700, color: v.driver === 'Unassigned' ? '#64748b' : '#0f172a', fontSize: '12.5px' }}>
                              {v.driver}
                            </span>
                            {v.driver !== 'Unassigned' && v.driverPhone && v.driverPhone !== '—' && (
                              <span style={{ fontSize: '10.5px', color: '#64748b' }}>{v.driverPhone}</span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td>{renderStatusDotPill(v.status)}</td>
                      <td>
                        <div className="location-text-cell">
                          <MapPin size={13} className="loc-pin-icon" />
                          <span>{v.location}</span>
                        </div>
                      </td>
                      <td>
                        <span className="next-action-text">{v.nextAction || '—'}</span>
                      </td>
                      <td>
                        <span style={{ color: '#64748b', fontSize: '12px' }}>{v.since || 'Updated just now'}</span>
                      </td>
                      <td style={{ textAlign: 'right', position: 'relative' }} onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <button
                            type="button"
                            className="fleet-icon-action-btn"
                            title="Inspect Vehicle Details"
                            onClick={() => {
                              setSelectedVehicle(v);
                              setActiveModalTab('overview');
                            }}
                          >
                            <Eye size={14} />
                          </button>
                          <button
                            type="button"
                            className="fleet-icon-action-btn"
                            title="Quick Actions"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenMenuId(openMenuId === v.id ? null : v.id);
                            }}
                          >
                            ⋯
                          </button>
                        </div>

                        {openMenuId === v.id && (
                          <div className="fleet-row-action-menu" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                setAssignModalVehicle(v);
                                setAssignDriverId('');
                                setAssignDriverSearch('');
                              }}
                            >
                              Assign Driver
                            </button>
                            <button type="button" onClick={() => handleExecuteAction(v.id, 'PUT_ON_ROAD')}>
                              Put on Road
                            </button>
                            <button type="button" onClick={() => handleExecuteAction(v.id, 'SEND_TO_WORKSHOP')}>
                              Send to Workshop
                            </button>
                            <button type="button" onClick={() => handleExecuteAction(v.id, 'RETURN_TO_YARD')}>
                              Return to Yard (Ready)
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                if (onNavigate) onNavigate('vehicles');
                              }}
                            >
                              Open Vehicle Master →
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan="7" style={{ textAlign: 'center', padding: '36px', color: '#64748b' }}>
                      No vehicles found matching current filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          <div className="fleet-pagination-bar">
            <span style={{ fontSize: '12px', color: '#64748b' }}>
              Showing <strong>{pageStart}–{pageEnd}</strong> of <strong>{vehicles.length}</strong> vehicles
            </span>
            <div className="fleet-pagination-controls">
              <button
                type="button"
                className="fleet-page-btn"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              >
                <ChevronRight size={13} style={{ transform: 'rotate(180deg)' }} />
              </button>
              {Array.from({ length: totalPages }, (_, idx) => idx + 1)
                .filter((p) => p === 1 || p === totalPages || Math.abs(p - safePage) <= 1)
                .reduce((acc, p, idx, arr) => {
                  if (idx > 0 && p - arr[idx - 1] > 1) acc.push(`dots-${p}`);
                  acc.push(p);
                  return acc;
                }, [])
                .map((item) =>
                  typeof item === 'string' ? (
                    <span key={item} style={{ padding: '0 4px', color: '#94a3b8', fontSize: '12px' }}>
                      …
                    </span>
                  ) : (
                    <button
                      key={item}
                      type="button"
                      className={`fleet-page-btn ${safePage === item ? 'is-active' : ''}`}
                      onClick={() => setCurrentPage(item)}
                    >
                      {item}
                    </button>
                  )
                )}
              <button
                type="button"
                className="fleet-page-btn"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              >
                <ChevronRight size={13} />
              </button>
            </div>
          </div>
        </div>

        {/* Right Section: 3 Stacked Live Cards */}
        <div className="fleet-side-col">
          {/* 1. Urgent Actions */}
          <div className="fleet-card-container" style={{ padding: '16px 18px' }}>
            <div className="panel-title-row" style={{ marginBottom: '10px' }}>
              <div className="panel-title-with-badge">
                <AlertTriangle size={15} color="#ef4444" />
                <h3 style={{ fontSize: '14px', textTransform: 'none', letterSpacing: 0 }}>Urgent Actions</h3>
              </div>
              <button type="button" className="fleet-link-btn" onClick={() => onNavigate && onNavigate('maintenance')}>
                View All
              </button>
            </div>

            <div className="action-items-list">
              {actionRequired.map((item) => (
                <div
                  key={item.id}
                  className="action-queue-item"
                  onClick={() => {
                    if (item.targetRoute && onNavigate) onNavigate(item.targetRoute);
                  }}
                >
                  <div className="action-item-left">
                    <span className="action-item-icon">
                      {item.type === 'service-due' ? (
                        <AlertTriangle size={14} color="#dc2626" />
                      ) : item.type === 'offroad' ? (
                        <Wrench size={14} color="#d97706" />
                      ) : item.type === 'compliance-ins' ? (
                        <Shield size={14} color="#d97706" />
                      ) : item.type === 'compliance-permit' ? (
                        <FileText size={14} color="#2563eb" />
                      ) : (
                        <AlertTriangle size={14} color="#ef4444" />
                      )}
                    </span>
                    <span className="action-item-label">{item.label}</span>
                  </div>
                  <span className={`fleet-urgent-count-pill ${item.count > 0 ? (item.status === 'bad' ? 'is-red' : 'is-amber') : 'is-slate'}`}>
                    {item.count}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* 2. Driver Availability + Live SVG Donut */}
          <div className="fleet-card-container" style={{ padding: '16px 18px' }}>
            <div className="panel-title-row" style={{ marginBottom: '12px' }}>
              <div className="panel-title-with-badge">
                <Users size={15} color="#2563eb" />
                <h3 style={{ fontSize: '14px', textTransform: 'none', letterSpacing: 0 }}>Driver Availability</h3>
              </div>
              <span className="sub-text" style={{ fontWeight: 700, color: '#334155' }}>{drvTotal} Drivers</span>
            </div>

            <div className="fleet-donut-layout">
              <DriverAvailabilityDonut
                total={drvTotal}
                onDuty={drvOnDuty}
                onLeave={drvOnLeave}
                suspended={drvSuspended}
                standby={drvStandby}
              />

              <div className="driver-status-rows" style={{ flex: 1 }}>
                <div className="driver-stat-row">
                  <span className="driver-stat-left">
                    <span className="dot-indicator dot-green"></span>
                    <span>On Duty</span>
                  </span>
                  <strong>{drvOnDuty} <span className="stat-pct">({pct(drvOnDuty)})</span></strong>
                </div>
                <div className="driver-stat-row">
                  <span className="driver-stat-left">
                    <span className="dot-indicator" style={{ background: '#3b82f6' }}></span>
                    <span>On Leave</span>
                  </span>
                  <strong>{drvOnLeave} <span className="stat-pct">({pct(drvOnLeave)})</span></strong>
                </div>
                <div className="driver-stat-row">
                  <span className="driver-stat-left">
                    <span className="dot-indicator dot-orange"></span>
                    <span>Suspended</span>
                  </span>
                  <strong>{drvSuspended} <span className="stat-pct">({pct(drvSuspended)})</span></strong>
                </div>
                <div className="driver-stat-row">
                  <span className="driver-stat-left">
                    <span className="dot-indicator" style={{ background: '#cbd5e1' }}></span>
                    <span>Standby / Unassigned</span>
                  </span>
                  <strong>{drvStandby} <span className="stat-pct">({pct(drvStandby)})</span></strong>
                </div>
              </div>
            </div>
          </div>

          {/* 3. Fleet Health */}
          <div className="fleet-card-container" style={{ padding: '16px 18px' }}>
            <div className="panel-title-row" style={{ marginBottom: '12px' }}>
              <div className="panel-title-with-badge">
                <Gauge size={15} color="#2563eb" />
                <h3 style={{ fontSize: '14px', textTransform: 'none', letterSpacing: 0 }}>Fleet Health</h3>
              </div>
              <button type="button" className="fleet-link-btn" onClick={() => onNavigate && onNavigate('maintenance')}>
                View Details
              </button>
            </div>

            <div className="fleet-health-tiles">
              <div className="fleet-health-tile" onClick={() => handleSelectStatusFilter('all')}>
                <div className="fleet-health-icon is-green">
                  <Shield size={15} />
                </div>
                <div>
                  <strong style={{ fontSize: '17px', color: '#0f172a', display: 'block', lineHeight: 1.1 }}>
                    {Number(fleetHealth?.healthy ?? Math.max(0, totalCount - breakdownCount - atWorkshopCount))}
                  </strong>
                  <span style={{ fontSize: '11px', color: '#64748b' }}>Healthy</span>
                </div>
              </div>

              <div className="fleet-health-tile" onClick={() => handleSelectStatusFilter('workshop')}>
                <div className="fleet-health-icon is-amber">
                  <AlertTriangle size={15} />
                </div>
                <div>
                  <strong style={{ fontSize: '17px', color: '#0f172a', display: 'block', lineHeight: 1.1 }}>
                    {Number(fleetHealth?.needsAttention ?? breakdownCount + atWorkshopCount)}
                  </strong>
                  <span style={{ fontSize: '11px', color: '#64748b' }}>Needs Attention</span>
                </div>
              </div>

              <div className="fleet-health-tile" onClick={() => onNavigate && onNavigate('maintenance')}>
                <div className="fleet-health-icon is-blue">
                  <Wrench size={15} />
                </div>
                <div>
                  <strong style={{ fontSize: '17px', color: '#0f172a', display: 'block', lineHeight: 1.1 }}>
                    {Number(fleetHealth?.upcomingService ?? 0)}
                  </strong>
                  <span style={{ fontSize: '11px', color: '#64748b' }}>Upcoming Service</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Assign Driver Modal */}
      {assignModalVehicle && typeof document !== 'undefined' && createPortal(
        <div className="modal-overlay-backdrop" onClick={() => setAssignModalVehicle(null)}>
          <div
            style={{
              background: '#ffffff',
              borderRadius: '14px',
              padding: '20px 22px',
              width: 'min(440px, 92vw)',
              boxShadow: '0 20px 50px rgba(15, 23, 42, 0.25)'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#0f172a' }}>
                  Assign Driver to {assignModalVehicle.registration}
                </h3>
                <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#64748b' }}>
                  {assignModalVehicle.model} ({assignModalVehicle.type})
                </p>
              </div>
              <button type="button" className="veh-modal-round-close" onClick={() => setAssignModalVehicle(null)}>
                ×
              </button>
            </div>

            <form onSubmit={handleAssignDriverSubmit}>
              <div style={{ marginBottom: '10px' }}>
                <input
                  type="text"
                  placeholder="Search driver by name or phone..."
                  value={assignDriverSearch}
                  onChange={(e) => setAssignDriverSearch(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    fontSize: '12.5px',
                    boxSizing: 'border-box'
                  }}
                />
              </div>

              <div style={{ maxHeight: '220px', overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: '10px', marginBottom: '14px' }}>
                {availableDrivers
                  .filter((d) => {
                    const q = assignDriverSearch.trim().toLowerCase();
                    if (!q) return true;
                    return String(d.name || '').toLowerCase().includes(q) || String(d.phone || '').includes(q);
                  })
                  .map((d) => {
                    const selected = assignDriverId === d.id;
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => setAssignDriverId(d.id)}
                        style={{
                          width: '100%',
                          textAlign: 'left',
                          padding: '9px 12px',
                          border: 'none',
                          borderBottom: '1px solid #f1f5f9',
                          background: selected ? '#eff6ff' : '#ffffff',
                          cursor: 'pointer',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center'
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 750, fontSize: '13px', color: selected ? '#1d4ed8' : '#0f172a' }}>{d.name}</div>
                          <div style={{ fontSize: '11px', color: '#64748b' }}>
                            {d.phone || '—'} {d.assignedVehicle ? `· Currently: ${d.assignedVehicle}` : '· Unassigned'}
                          </div>
                        </div>
                        {selected && <span style={{ fontSize: '11px', fontWeight: 800, color: '#1d4ed8' }}>✓ Selected</span>}
                      </button>
                    );
                  })}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button type="button" className="btn-tower-secondary" onClick={() => setAssignModalVehicle(null)}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-tower-primary"
                  disabled={!assignDriverId || assigningDriver}
                >
                  {assigningDriver ? 'Assigning...' : 'Confirm Driver Assignment'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* 4. PERFECT PIXEL-ACCURATE VEHICLE DETAIL MODAL (Portaled directly to document.body for true center) */}
      {selectedVehicle && typeof document !== 'undefined' && createPortal(
        <div className="modal-overlay-backdrop" onClick={() => setSelectedVehicle(null)}>
          <div className="vehicle-profile-modal-window" onClick={(e) => e.stopPropagation()}>
            
            {/* Modal Header */}
            <div className="veh-modal-top-header">
              <div className="veh-modal-title-left">
                <div className="veh-modal-reg-row">
                  <h2 className="veh-modal-reg-num">{selectedVehicle.registration}</h2>
                  <span className={`veh-modal-fuel-badge ${selectedVehicle.type === 'EV' ? 'badge-ev' : 'badge-cng'}`}>
                    {selectedVehicle.type}
                  </span>
                  <span className={`veh-modal-status-badge ${
                    selectedVehicle.status === 'On Road' ? 'status-green' :
                    selectedVehicle.status === 'At Workshop' ? 'status-blue' :
                    selectedVehicle.status === 'Ready to Deploy' ? 'status-blue' :
                    selectedVehicle.status === 'Breakdown' ? 'status-red' : 'status-amber'
                  }`}>
                    {selectedVehicle.status === 'At Workshop' && <Wrench size={12} className="mr-1" />}
                    <span>{selectedVehicle.status}</span>
                  </span>
                </div>
                <div className="veh-modal-subline">
                  {selectedVehicle.model} • Chassis: {selectedVehicle.chassis}
                </div>
              </div>

              <button className="veh-modal-round-close" onClick={() => setSelectedVehicle(null)}>
                ×
              </button>
            </div>

            {/* Modal Body: 2-Column Balanced Grid */}
            <div className="veh-modal-split-body">
              
              {/* Left Column: Car Photo Card & Quick Specs */}
              <div className="veh-modal-left-col">
                <div className="veh-photo-card">
                  <img 
                    src={selectedVehicle.model?.includes('WAGONR') || selectedVehicle.type === 'CNG' ? '/images/wagonr.jpg' : '/images/tigor.jpg'} 
                    alt={selectedVehicle.model}
                    className="veh-photo-img"
                  />
                  <div className="veh-card-caption">
                    <h3 className="veh-caption-title">
                      {selectedVehicle.model?.includes('WAGONR') ? 'WAGONR H3' : 'TIGOR EV'}
                    </h3>
                    <span className="veh-caption-sub">
                      {selectedVehicle.type}
                    </span>
                  </div>
                </div>

                {/* Specs List */}
                <div className="veh-specs-vertical-list">
                  <div className="veh-spec-item">
                    <Car size={16} className="spec-icon" />
                    <div className="spec-text">
                      <label>Vehicle Number</label>
                      <strong>{selectedVehicle.registration}</strong>
                    </div>
                  </div>

                  <div className="veh-spec-item">
                    <Cpu size={16} className="spec-icon" />
                    <div className="spec-text">
                      <label>Chassis Number</label>
                      <strong>{selectedVehicle.chassis}</strong>
                    </div>
                  </div>

                  <div className="veh-spec-item">
                    <Calendar size={16} className="spec-icon" />
                    <div className="spec-text">
                      <label>Make & Model</label>
                      <strong>{selectedVehicle.model}</strong>
                    </div>
                  </div>

                  <div className="veh-spec-item">
                    <Tag size={16} className="spec-icon" />
                    <div className="spec-text">
                      <label>Fuel Type</label>
                      <strong className="text-green">
                        {selectedVehicle.type === 'EV' ? 'EV Battery' : 'CNG System'}
                      </strong>
                    </div>
                  </div>

                  <div className="veh-spec-item">
                    <Gauge size={16} className="spec-icon" />
                    <div className="spec-text">
                      <label>Odometer</label>
                      <strong>{selectedVehicle.odometer}</strong>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right Column: Tab Bar & Tab Content */}
              <div className="veh-modal-right-col">
                {/* Horizontal Tab Bar */}
                <div className="veh-tab-nav-bar">
                  <button 
                    className={`veh-tab-btn ${activeModalTab === 'overview' ? 'is-active' : ''}`}
                    onClick={() => setActiveModalTab('overview')}
                  >
                    <Layout size={15} />
                    <span>Overview</span>
                  </button>
                  <span className="veh-tab-pipe">|</span>

                  <button 
                    className={`veh-tab-btn ${activeModalTab === 'driver' ? 'is-active' : ''}`}
                    onClick={() => setActiveModalTab('driver')}
                  >
                    <User size={15} />
                    <span>Driver & Assignment</span>
                  </button>
                  <span className="veh-tab-pipe">|</span>

                  <button 
                    className={`veh-tab-btn ${activeModalTab === 'compliance' ? 'is-active' : ''}`}
                    onClick={() => setActiveModalTab('compliance')}
                  >
                    <Shield size={15} />
                    <span>Compliance</span>
                  </button>
                  <span className="veh-tab-pipe">|</span>

                  <button 
                    className={`veh-tab-btn ${activeModalTab === 'finance' ? 'is-active' : ''}`}
                    onClick={() => setActiveModalTab('finance')}
                  >
                    <CreditCard size={15} />
                    <span>Finance</span>
                  </button>
                  <span className="veh-tab-pipe">|</span>

                  <button 
                    className={`veh-tab-btn ${activeModalTab === 'notes' ? 'is-active' : ''}`}
                    onClick={() => setActiveModalTab('notes')}
                  >
                    <FileText size={15} />
                    <span>Notes</span>
                  </button>
                </div>

                {/* Tab 1: OVERVIEW (Matching Screenshot Exactly) */}
                {activeModalTab === 'overview' && (
                  <div className="veh-tab-pane-content">
                    {/* Section 1: Key Information (3 Cards) */}
                    <div className="veh-section-block">
                      <h4 className="veh-section-heading">Key Information</h4>
                      <div className="key-info-triplet-grid">
                        <div className="key-info-card">
                          <div className="key-info-circle-icon bg-green-light text-green">
                            <Fuel size={18} />
                          </div>
                          <div className="key-info-text">
                            <span className="key-info-lbl">Fuel System</span>
                            <strong className="key-info-val text-green">
                              {selectedVehicle.type === 'EV' ? selectedVehicle.battery : 'CNG System'}
                            </strong>
                          </div>
                        </div>

                        <div className="key-info-card">
                          <div className="key-info-circle-icon bg-blue-light text-blue">
                            <Gauge size={18} />
                          </div>
                          <div className="key-info-text">
                            <span className="key-info-lbl">Odometer</span>
                            <strong className="key-info-val">{selectedVehicle.odometer}</strong>
                          </div>
                        </div>

                        <div className="key-info-card">
                          <div className="key-info-circle-icon bg-blue-light text-blue">
                            <Shield size={18} />
                          </div>
                          <div className="key-info-text">
                            <span className="key-info-lbl">Health Status</span>
                            <div className="key-info-health-badge">
                              {selectedVehicle.healthStatus === 'good' ? (
                                <span className="health-badge-pill green">✓ Healthy</span>
                              ) : (
                                <span className="health-badge-pill amber">⚠️ Attention Required</span>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Section 2: Driver & Assignment */}
                    <div className="veh-section-block">
                      <div className="veh-section-head-row">
                        <h4 className="veh-section-heading">Driver & Assignment</h4>
                        <button className="link-arrow-btn" onClick={() => setActiveModalTab('driver')}>
                          View Details →
                        </button>
                      </div>

                      <div className="driver-location-split-card">
                        <div className="split-half-col">
                          <div className="round-avatar-blue">
                            <User size={18} />
                          </div>
                          <div className="split-col-text">
                            <span className="col-sublabel">Assigned Driver</span>
                            <strong className="col-main-val">{selectedVehicle.driver}</strong>
                            <div className="col-subval-phone">
                              <Phone size={12} className="inline mr-1" />
                              <span>{selectedVehicle.driverPhone}</span>
                            </div>
                          </div>
                        </div>

                        <div className="split-col-divider"></div>

                        <div className="split-half-col">
                          <div className="round-avatar-blue">
                            <MapPin size={18} />
                          </div>
                          <div className="split-col-text">
                            <span className="col-sublabel">Current Location</span>
                            <strong className="col-main-val">{selectedVehicle.location}</strong>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Section 3: Compliance & Financing (4 Cards) */}
                    <div className="veh-section-block">
                      <div className="veh-section-head-row">
                        <h4 className="veh-section-heading">Compliance & Financing</h4>
                        <button className="link-arrow-btn" onClick={() => setActiveModalTab('compliance')}>
                          View Details →
                        </button>
                      </div>

                      <div className="compliance-finance-quartet-grid">
                        <div className="mini-comp-card">
                          <div className="mini-comp-icon-circle bg-blue-light text-blue">
                            <Shield size={16} />
                          </div>
                          <div className="mini-comp-body">
                            <span className="mini-comp-label">Insurance Policy</span>
                            <span className="mini-comp-sub">Valid till</span>
                            <strong className="mini-comp-date text-green">{selectedVehicle.insurance.replace('Valid · ', '')}</strong>
                          </div>
                        </div>

                        <div className="mini-comp-card">
                          <div className="mini-comp-icon-circle bg-blue-light text-blue">
                            <FileText size={16} />
                          </div>
                          <div className="mini-comp-body">
                            <span className="mini-comp-label">State Permit</span>
                            <span className="mini-comp-sub">Valid till</span>
                            <strong className="mini-comp-date text-green">{selectedVehicle.permit.replace('Valid · ', '')}</strong>
                          </div>
                        </div>

                        <div className="mini-comp-card">
                          <div className="mini-comp-icon-circle bg-green-light text-green">
                            <CheckCircle2 size={16} />
                          </div>
                          <div className="mini-comp-body">
                            <span className="mini-comp-label">Fitness Certificate</span>
                            <span className="mini-comp-sub">Valid till</span>
                            <strong className="mini-comp-date text-green">{selectedVehicle.fitness.replace('Valid · ', '')}</strong>
                          </div>
                        </div>

                        <div className="mini-comp-card">
                          <div className="mini-comp-icon-circle bg-blue-light text-blue">
                            <IndianRupee size={16} />
                          </div>
                          <div className="mini-comp-body">
                            <span className="mini-comp-label">Financing Lender</span>
                            <strong className="mini-comp-val">{selectedVehicle.lender}</strong>
                            <span className="mini-comp-sub">{selectedVehicle.monthlyEmi} / month</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Section 4: Operational Notes */}
                    <div className="veh-section-block">
                      <h4 className="veh-section-heading">Operational Notes</h4>
                      <div className="notes-blue-banner-card">
                        <FileText size={18} className="notes-icon text-blue flex-shrink-0" />
                        <span className="notes-message-text">{selectedVehicle.notes}</span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Tab 2: DRIVER & ASSIGNMENT DETAILS */}
                {activeModalTab === 'driver' && (
                  <div className="veh-tab-pane-content">
                    <div className="veh-section-block">
                      <h4 className="veh-section-heading">Full Driver Profile & Assignment</h4>
                      <div className="driver-location-split-card" style={{ marginBottom: '14px' }}>
                        <div className="split-half-col">
                          <div className="round-avatar-blue">
                            <User size={20} />
                          </div>
                          <div className="split-col-text">
                            <span className="col-sublabel">Primary Assigned Driver</span>
                            <strong className="col-main-val" style={{ fontSize: '16px' }}>{selectedVehicle.driver}</strong>
                            <div className="col-subval-phone">{selectedVehicle.driverPhone}</div>
                          </div>
                        </div>
                        <div className="split-col-divider"></div>
                        <div className="split-half-col">
                          <div className="split-col-text">
                            <span className="col-sublabel">KYC Verification State</span>
                            <strong className="text-green">✓ Aadhaar & Driving Licence Approved</strong>
                            <span className="text-muted text-xs">Background check cleared via UIDAI gateway</span>
                          </div>
                        </div>
                      </div>

                      <div className="key-info-triplet-grid">
                        <div className="key-info-card">
                          <span className="key-info-lbl">Assignment Rule</span>
                          <strong className="text-blue">1:1 Primary Vehicle Link</strong>
                        </div>
                        <div className="key-info-card">
                          <span className="key-info-lbl">Driver Wallet Health</span>
                          <strong className="text-green">₹2,100 (Healthy)</strong>
                        </div>
                        <div className="key-info-card">
                          <span className="key-info-lbl">Current Shift State</span>
                          <strong>{selectedVehicle.driverStatus}</strong>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Tab 3: COMPLIANCE CERTIFICATES */}
                {activeModalTab === 'compliance' && (
                  <div className="veh-tab-pane-content">
                    <div className="veh-section-block">
                      <h4 className="veh-section-heading">Vehicle Compliance & Transport Documents</h4>
                      <div className="compliance-finance-quartet-grid">
                        <div className="mini-comp-card">
                          <span className="mini-comp-label">Insurance Policy</span>
                          <strong className="text-green">{selectedVehicle.insurance}</strong>
                          <button className="btn-tower-secondary text-xs mt-2" style={{ height: '26px' }}>View Policy PDF</button>
                        </div>
                        <div className="mini-comp-card">
                          <span className="mini-comp-label">State Tourist Permit</span>
                          <strong className="text-green">{selectedVehicle.permit}</strong>
                          <button className="btn-tower-secondary text-xs mt-2" style={{ height: '26px' }}>View Permit</button>
                        </div>
                        <div className="mini-comp-card">
                          <span className="mini-comp-label">RTO Fitness Cert</span>
                          <strong className="text-green">{selectedVehicle.fitness}</strong>
                          <button className="btn-tower-secondary text-xs mt-2" style={{ height: '26px' }}>Fitness Report</button>
                        </div>
                        <div className="mini-comp-card">
                          <span className="mini-comp-label">Pollution (PUC)</span>
                          <strong className="text-green">{selectedVehicle.puc}</strong>
                          <button className="btn-tower-secondary text-xs mt-2" style={{ height: '26px' }}>PUC Certificate</button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Tab 4: FINANCE & EMI */}
                {activeModalTab === 'finance' && (
                  <div className="veh-tab-pane-content">
                    <div className="veh-section-block">
                      <h4 className="veh-section-heading">Asset Financing & Revenue Coverage</h4>
                      <div className="key-info-triplet-grid">
                        <div className="key-info-card">
                          <span className="key-info-lbl">Financing Lender</span>
                          <strong className="text-blue">{selectedVehicle.lender}</strong>
                        </div>
                        <div className="key-info-card">
                          <span className="key-info-lbl">Monthly Loan EMI</span>
                          <strong className="text-slate">{selectedVehicle.monthlyEmi}</strong>
                        </div>
                        <div className="key-info-card">
                          <span className="key-info-lbl">EMI Coverage Ratio</span>
                          <strong className="text-green">148% (Collections Cover EMI)</strong>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Tab 5: NOTES & WORKSHOP TIMELINE */}
                {activeModalTab === 'notes' && (
                  <div className="veh-tab-pane-content">
                    <div className="veh-section-block">
                      <h4 className="veh-section-heading">Operational Notes & Maintenance History</h4>
                      <div className="notes-blue-banner-card" style={{ marginBottom: '14px' }}>
                        <FileText size={18} className="notes-icon text-blue flex-shrink-0" />
                        <span className="notes-message-text">{selectedVehicle.notes}</span>
                      </div>
                      <div className="key-info-card">
                        <span className="key-info-lbl">Recent Service History</span>
                        <p className="text-xs text-muted mt-1">
                          Previous 30,000 km periodic inspection completed at ABC Motors on 12 June 2026. Brake fluid and coolant replaced.
                        </p>
                      </div>
                    </div>
                  </div>
                )}

              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
