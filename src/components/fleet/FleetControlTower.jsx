import React, { useState, useEffect, useCallback } from 'react';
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
  Wrench,
  AlertTriangle,
  IndianRupee,
  TrendingUp
} from '../common/Icons';
import { fetchFleetTowerApi, executeVehicleActionApi } from '../../services/api';

export default function FleetControlTower({ onNavigate }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeFilter, setActiveFilter] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedVehicle, setSelectedVehicle] = useState(null);
  const [activeModalTab, setActiveModalTab] = useState('overview');
  const [actionNotice, setActionNotice] = useState(null);

  // Load live data from Node.js Express backend (/api/fleet)
  const loadFleetData = useCallback(async (filter = activeFilter, query = searchTerm) => {
    try {
      setLoading(true);
      const result = await fetchFleetTowerApi(filter, query);
      setData(result);
    } catch (err) {
      console.error('Failed to load fleet data:', err);
    } finally {
      setLoading(false);
    }
  }, [activeFilter, searchTerm]);

  // Lock background scroll when modal is open so only the modal scrolls cleanly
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
    loadFleetData();
  }, [loadFleetData]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    loadFleetData(activeFilter, searchTerm);
  };

  const handleExecuteAction = async (vehicleId, actionType, payload = {}) => {
    try {
      await executeVehicleActionApi(vehicleId, actionType, payload);
      setActionNotice(`Action executed successfully: ${actionType} on ${vehicleId}`);
      setTimeout(() => setActionNotice(null), 4000);
      loadFleetData(activeFilter, searchTerm);
      if (selectedVehicle && selectedVehicle.id === vehicleId) {
        setSelectedVehicle(null);
      }
    } catch (err) {
      alert(`Action failed: ${err.message}`);
    }
  };

  if (loading && !data) {
    return (
      <div className="fleet-loading-container">
        <div className="terminal-spinner"></div>
        <p>Loading live fleet records from Node.js backend...</p>
      </div>
    );
  }

  const { summary, vehicles, actionRequired, driverStatus } = data || {};
  const metrics = summary?.metrics || {};
  const totalCount = Number(metrics.totalFleet?.value ?? vehicles?.length ?? 0);
  const onRoadCount = Number(metrics.onRoad?.value ?? 0);
  const atWorkshopCount = Number(metrics.atWorkshop?.value ?? 0);
  const readyCount = Number(metrics.readyToDeploy?.value ?? 0);
  const breakdownCount = Number(metrics.breakdown?.value ?? 0);
  const leaveCount = Number(metrics.driverOnLeave?.value ?? 0);
  const utilizationStr = totalCount > 0 ? `${Math.round((onRoadCount / totalCount) * 1000) / 10}%` : '0%';
  const todayLabel = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const drvTotal = Number(driverStatus?.total ?? 0);
  const drvOnDuty = Number(driverStatus?.onDuty ?? 0);
  const drvOnLeave = Number(driverStatus?.onLeave ?? 0);
  const drvSuspended = Number(driverStatus?.suspended ?? 0);
  const drvStandby = Number(driverStatus?.unassigned ?? 0);
  const pct = (n) => (drvTotal > 0 ? `${Math.round((n / drvTotal) * 1000) / 10}%` : '0%');
  const pctNum = (n) => (drvTotal > 0 ? Math.max(0, Math.round((n / drvTotal) * 100)) : 0);

  return (
    <div className="fleet-control-tower-viewport">
      {/* 1. Clean Executive Header Banner */}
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
              const headers = 'Registration,Model,Type,Driver,Status,Location\n';
              const rows = (vehicles || []).map(v => `"${v.registration}","${v.model || ''}","${v.type || ''}","${v.driver || ''}","${v.status || ''}","${v.location || ''}"`).join('\n');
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

      {/* 2. Executive 5-Card Operational Hero Strip */}
      <div className="fleet-kpi-strip-v2">
        {/* Card 1: Total Fleet */}
        <div
          className={`fleet-hero-card ${activeFilter === 'all' ? 'is-selected' : ''}`}
          onClick={() => setActiveFilter('all')}
        >
          <div className="hero-card-top">
            <span className="hero-card-label">TOTAL FLEET</span>
            <div className="hero-card-icon-circle blue">
              <Car size={16} />
            </div>
          </div>
          <div className="hero-card-val">{totalCount}</div>
          <div className="hero-card-foot">
            <span className="hero-card-sub">100% Registered Assets</span>
          </div>
        </div>

        {/* Card 2: On Road */}
        <div
          className={`fleet-hero-card ${activeFilter === 'onroad' ? 'is-selected' : ''}`}
          onClick={() => setActiveFilter('onroad')}
        >
          <div className="hero-card-top">
            <span className="hero-card-label">ACTIVE ON ROAD</span>
            <div className="hero-card-icon-circle green">
              <CheckCircle2 size={16} />
            </div>
          </div>
          <div className="hero-card-val text-green">{onRoadCount}</div>
          <div className="hero-card-foot">
            <span className="hero-badge-tag green">● Active Earning</span>
            <span className="hero-card-sub text-green">{utilizationStr}</span>
          </div>
        </div>

        {/* Card 3: Breakdown */}
        <div
          className={`fleet-hero-card ${activeFilter === 'breakdown' ? 'is-selected' : ''}`}
          onClick={() => setActiveFilter('breakdown')}
        >
          <div className="hero-card-top">
            <span className="hero-card-label">BREAKDOWN</span>
            <div className="hero-card-icon-circle red">
              <AlertTriangle size={16} />
            </div>
          </div>
          <div className="hero-card-val text-red">{breakdownCount}</div>
          <div className="hero-card-foot">
            <span className="hero-badge-tag red">{breakdownCount > 0 ? 'Urgent Recovery' : 'All Clear'}</span>
          </div>
        </div>

        {/* Card 4: Driver On Leave */}
        <div
          className={`fleet-hero-card ${activeFilter === 'leave' ? 'is-selected' : ''}`}
          onClick={() => setActiveFilter('leave')}
        >
          <div className="hero-card-top">
            <span className="hero-card-label">DRIVER ON LEAVE</span>
            <div className="hero-card-icon-circle purple">
              <User size={16} />
            </div>
          </div>
          <div className="hero-card-val text-purple">{leaveCount}</div>
          <div className="hero-card-foot">
            <span className="hero-badge-tag purple">Ready: {readyCount}</span>
          </div>
        </div>

        {/* Card 5: Fleet Utilization */}
        <div
          className="fleet-hero-card utilization-hero-card"
          onClick={() => setActiveFilter('all')}
        >
          <div className="hero-card-top">
            <span className="hero-card-label">FLEET UTILIZATION</span>
            <div className="hero-card-icon-circle green">
              <TrendingUp size={16} />
            </div>
          </div>
          <div className="hero-card-val text-green">{utilizationStr}</div>
          <div className="hero-card-foot">
            <span className="hero-card-sub">{onRoadCount} of {totalCount} deployed</span>
          </div>
        </div>
      </div>

      {/* 3. Main Operational Split */}
      <div className="fleet-main-split-grid" style={{ marginTop: '18px' }}>
        {/* Left Section: Live Fleet Table */}
        <div className="fleet-card-container table-card-flex">
          <div className="table-card-top-bar">
            <div className="table-card-title-wrap">
              <h3 className="table-card-title">Monitored Vehicles</h3>
              <span className="table-card-count-tag">{vehicles?.length || 0} Assets</span>
            </div>

            <form className="fleet-search-form" style={{ maxWidth: '280px' }} onSubmit={handleSearchSubmit}>
              <Search size={14} className="search-icon-muted" />
              <input
                type="text"
                placeholder="Search plate, driver, hub..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </form>
          </div>

          <div className="table-card-toolbar">
            <div className="quick-filter-pills">
              {[
                { id: 'all', label: 'All Fleet', count: totalCount },
                { id: 'onroad', label: 'On Road', count: onRoadCount },
                { id: 'workshop', label: 'At Workshop', count: atWorkshopCount },
                { id: 'ready', label: 'Ready to Deploy', count: readyCount },
                { id: 'breakdown', label: 'Breakdown', count: breakdownCount },
                { id: 'leave', label: 'Driver Leave', count: leaveCount }
              ].map(f => (
                <button
                  key={f.id}
                  className={`filter-pill-btn ${activeFilter === f.id ? 'is-active' : ''}`}
                  onClick={() => setActiveFilter(f.id)}
                >
                  {f.label} ({f.count})
                </button>
              ))}
            </div>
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
                  <th>Since</th>
                  <th>Next Action</th>
                  <th style={{ textAlign: 'right' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {vehicles && vehicles.length > 0 ? (
                  vehicles.map(v => (
                    <tr 
                      key={v.id} 
                      className="fleet-table-row"
                      onClick={() => { setSelectedVehicle(v); setActiveModalTab('overview'); }}
                      title="Click to view detailed vehicle profile"
                    >
                      <td>
                        <div className="veh-reg-cell">
                          <strong>{v.registration}</strong>
                          <span className={`veh-type-tag ${v.type === 'EV' ? 'tag-ev' : 'tag-cng'}`}>{v.type}</span>
                        </div>
                      </td>
                      <td>
                        <div className="veh-driver-cell">
                          <span className="driver-name-text">{v.driver}</span>
                          <small className="muted-phone">{v.driverPhone}</small>
                        </div>
                      </td>
                      <td>
                        <span className={`status-badge-pill ${
                          v.status === 'On Road' ? 'status-green' :
                          v.status === 'At Workshop' ? 'status-amber' :
                          v.status === 'Ready to Deploy' ? 'status-blue' :
                          v.status === 'Breakdown' ? 'status-red' :
                          v.status === 'Driver On Leave' ? 'status-purple' : 'status-slate'
                        }`}>
                          {v.status}
                        </span>
                      </td>
                      <td>
                        <div className="location-text-cell">
                          <MapPin size={12} className="loc-pin-icon" />
                          <span>{v.location}</span>
                        </div>
                      </td>
                      <td>
                        <div className="duration-cell">
                          <span>{v.since}</span>
                          {v.duration && <small className="muted-duration">{v.duration}</small>}
                        </div>
                      </td>
                      <td>
                        <span className="next-action-text">{v.nextAction}</span>
                      </td>
                      <td>
                        <div className="row-action-btn-cell" onClick={(e) => e.stopPropagation()}>
                          {v.status === 'Ready to Deploy' && (
                            <button 
                              className="btn-action-pill primary"
                              onClick={() => handleExecuteAction(v.id, 'PUT_ON_ROAD')}
                            >
                              Put on Road
                            </button>
                          )}
                          {v.status === 'Breakdown' && (
                            <button 
                              className="btn-action-pill danger"
                              onClick={() => handleExecuteAction(v.id, 'ARRANGE_RECOVERY')}
                            >
                              Dispatch Tow
                            </button>
                          )}
                          {v.status === 'At Workshop' && (
                            <button 
                              className="btn-action-pill outline"
                              onClick={() => { setSelectedVehicle(v); setActiveModalTab('overview'); }}
                            >
                              Job Card
                            </button>
                          )}
                          {v.status === 'On Road' && (
                            <button 
                              className="btn-action-pill text-only"
                              onClick={() => { setSelectedVehicle(v); setActiveModalTab('overview'); }}
                            >
                              View Profile →
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan="7" style={{ textAlign: 'center', padding: '36px', color: '#64748b' }}>
                      No vehicles found matching filter "{activeFilter}".
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="fleet-table-footer">
            <span>Showing <strong>{vehicles?.length || 0}</strong> vehicles in {activeFilter.toUpperCase()} view</span>
            <button className="btn-view-all-link" onClick={() => onNavigate && onNavigate('vehicles')}>
              Open Full Vehicle Master Registry →
            </button>
          </div>
        </div>

        {/* Right Section: Action Queue & Driver Status */}
        <div className="fleet-side-col">
          {/* Action Required Queue */}
          <div className="fleet-card-container action-queue-card">
            <div className="panel-title-row">
              <div className="panel-title-with-badge">
                <h3>URGENT ACTIONS</h3>
                <span className="count-pill red">{actionRequired?.length || 8} Active</span>
              </div>
            </div>

            <div className="action-items-list">
              {actionRequired?.map(item => (
                <div 
                  key={item.id} 
                  className="action-queue-item"
                  onClick={() => {
                    if (item.type === 'ready-deploy') setActiveFilter('ready');
                    else if (item.type === 'service-due' || item.type === 'service-breached') setActiveFilter('workshop');
                    else if (item.type === 'offroad') setActiveFilter('workshop');
                  }}
                >
                  <div className="action-item-left">
                    <span className="action-item-icon">{item.icon}</span>
                    <span className="action-item-label">{item.label}</span>
                  </div>
                  <span className={`action-item-count ${item.status || ''}`}>
                    {item.count} ›
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Driver Status Card */}
          <div className="fleet-card-container driver-status-card">
            <div className="panel-title-row">
              <div className="panel-title-with-badge">
                <h3>DRIVER AVAILABILITY</h3>
                <span className="sub-text">{drvTotal} Drivers</span>
              </div>
            </div>

            {/* Visual Multi-Segment Duty Bar */}
            <div className="driver-duty-segmented-bar">
              <div className="bar-segment seg-green" style={{ width: `${pctNum(drvOnDuty)}%` }} title={`On Duty: ${drvOnDuty}`}></div>
              <div className="bar-segment seg-orange" style={{ width: `${pctNum(drvOnLeave)}%` }} title={`On Leave: ${drvOnLeave}`}></div>
              <div className="bar-segment seg-red" style={{ width: `${pctNum(drvSuspended)}%` }} title={`Suspended: ${drvSuspended}`}></div>
              <div className="bar-segment seg-purple" style={{ width: `${pctNum(drvStandby)}%` }} title={`Standby: ${drvStandby}`}></div>
            </div>

            <div className="driver-status-rows">
              <div className="driver-stat-row">
                <span className="driver-stat-left">
                  <span className="dot-indicator dot-green"></span>
                  <span>On Duty</span>
                </span>
                <strong>{drvOnDuty} <span className="stat-pct">({pct(drvOnDuty)})</span></strong>
              </div>
              <div className="driver-stat-row">
                <span className="driver-stat-left">
                  <span className="dot-indicator dot-orange"></span>
                  <span>On Leave</span>
                </span>
                <strong>{drvOnLeave} <span className="stat-pct">({pct(drvOnLeave)})</span></strong>
              </div>
              <div className="driver-stat-row">
                <span className="driver-stat-left">
                  <span className="dot-indicator dot-red"></span>
                  <span>Suspended</span>
                </span>
                <strong>{drvSuspended} <span className="stat-pct">({pct(drvSuspended)})</span></strong>
              </div>
              <div className="driver-stat-row">
                <span className="driver-stat-left">
                  <span className="dot-indicator dot-purple"></span>
                  <span>Standby / Unassigned</span>
                </span>
                <strong>{drvStandby} <span className="stat-pct">({pct(drvStandby)})</span></strong>
              </div>
            </div>

            <button 
              className="btn-view-drivers"
              onClick={() => onNavigate && onNavigate('drivers')}
            >
              Open Driver Control Tower →
            </button>
          </div>
        </div>
      </div>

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
