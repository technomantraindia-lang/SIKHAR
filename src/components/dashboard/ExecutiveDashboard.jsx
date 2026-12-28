import React, { useState, useEffect } from 'react';
import {
  Truck,
  Bus,
  Wrench,
  IndianRupee,
  ChevronRight,
  AlertTriangle,
  Calendar
} from '../common/Icons';
import { fetchDashboardApi } from '../../services/api';

const DONUT_LENGTH = 339.29; // 2 x PI x radius 54

const FLEET_STATES = [
  { key: 'onRoad', label: 'On Road', color: '#10b981' },
  { key: 'readyToDeploy', label: 'Ready to Deploy', color: '#3b82f6' },
  { key: 'atWorkshop', label: 'At Workshop', color: '#f59e0b' },
  { key: 'breakdown', label: 'Breakdown', color: '#ef4444' },
  { key: 'driverOnLeave', label: 'Driver Leave', color: '#8b5cf6' },
  { key: 'idle', label: 'Idle', color: '#94a3b8' }
];

const rupees = (value) => `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const percentOf = (part, total) => (total ? `${Math.round((part / total) * 10000) / 100}%` : '0%');
const formatDay = (date, options) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', ...options });
const shortDay = (date) => formatDay(date, { day: '2-digit', month: 'short' });

function greeting() {
  const hour = Number(new Date().toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hour12: false }));
  if (hour < 12) return 'Good morning';
  return hour < 17 ? 'Good afternoon' : 'Good evening';
}

function ChangePill({ value, suffix = '' }) {
  if (value === null || value === undefined) return null;
  const up = value >= 0;
  return (
    <span className={`finance-change-pill ${up ? 'growth-green' : ''}`} style={up ? undefined : { color: '#dc2626' }}>
      {up ? '↑' : '↓'} {Math.abs(value)}%{suffix}
    </span>
  );
}

function MiniBars({ items, colorClass }) {
  const max = Math.max(...items.map((item) => item.amount), 0);
  return (
    <div className="mini-bars-housing">
      {items.map((item) => (
        <div key={item.label} className="mini-bar-unit" title={`${item.label}: ${rupees(item.amount)}`}>
          <div className="mini-bar-track">
            <div className={`mini-bar-fill ${colorClass}`} style={{ height: `${max ? (item.amount / max) * 100 : 0}%` }}></div>
          </div>
          <span className="mini-bar-day">{item.label}</span>
        </div>
      ))}
    </div>
  );
}

export default function ExecutiveDashboard({ user, onNavigate }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    async function loadDashboard() {
      try {
        const result = await fetchDashboardApi();
        setData(result);
      } catch (err) {
        console.error('Error fetching dashboard data:', err);
        setError(err.message || 'The dashboard could not be loaded.');
      }
    }
    loadDashboard();
  }, []);

  const live = data?.live;
  if (!live) {
    return (
      <div className="sikhar-dashboard-view" role="status" style={{ padding: '48px', textAlign: 'center', color: '#64748b' }}>
        {error || (data ? 'Live figures are not available.' : 'Loading dashboard…')}
      </div>
    );
  }

  const { fleet, alerts, utilization, revenue, collections, outstanding, reminders } = live;
  const today = utilization[utilization.length - 1];
  const revenueToday = revenue.daily[revenue.daily.length - 1].amount;
  const revenueYesterday = revenue.daily[revenue.daily.length - 2].amount;
  const toBars = (daily) => daily.map((day) => ({ label: shortDay(day.date), amount: day.amount }));

  const segments = FLEET_STATES.reduce((list, state) => {
    const previous = list[list.length - 1];
    const length = fleet.total ? (fleet[state.key] / fleet.total) * DONUT_LENGTH : 0;
    return [...list, { ...state, count: fleet[state.key], length, offset: previous ? previous.offset - previous.length : 0 }];
  }, []);

  return (
    <div className="sikhar-dashboard-view">
      {/* 1. Header Row */}
      <div
        className="dash-hero-banner"
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}
      >
        <div className="dash-hero-title-group">
          <h1 className="dash-greeting-text">{greeting()}, {user?.name || 'Fleet Administrator'} 👋</h1>
          <p className="dash-date-subtext">{formatDay(live.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} • Executive Control Centre</p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate && onNavigate('rapido-dashboard')}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 18px',
            borderRadius: '10px',
            border: '1px solid #facc15',
            background: '#fef9c3',
            color: '#713f12',
            fontSize: '13.5px',
            fontWeight: 700,
            cursor: 'pointer',
            boxShadow: '0 1px 2px rgba(15, 23, 42, 0.06)',
          }}
        >
          <span>⚡</span>
          <span>Rapido Dashboard</span>
          <span>→</span>
        </button>
      </div>

      {/* 2. Top Row: 4 KPI Cards */}
      <div className="dash-kpi-cards-grid">
        {/* Total Fleet */}
        <div className="kpi-card-item" onClick={() => onNavigate && onNavigate('fleet')}>
          <div className="kpi-card-left-icon icon-bg-blue">
            <Truck size={20} className="kpi-icon-blue" />
          </div>
          <div className="kpi-card-body">
            <div className="kpi-card-head">
              <span className="kpi-card-label">Total Fleet</span>
              <div className="kpi-chevron-circle">
                <ChevronRight size={14} />
              </div>
            </div>
            <div className="kpi-card-metric">{fleet.total}</div>
            <div className="kpi-card-subline">Registered vehicles</div>
          </div>
        </div>

        {/* On Road */}
        <div className="kpi-card-item" onClick={() => onNavigate && onNavigate('fleet')}>
          <div className="kpi-card-left-icon icon-bg-green">
            <Bus size={20} className="kpi-icon-green" />
          </div>
          <div className="kpi-card-body">
            <div className="kpi-card-head">
              <span className="kpi-card-label">On Road</span>
              <div className="kpi-chevron-circle">
                <ChevronRight size={14} />
              </div>
            </div>
            <div className="kpi-card-metric">{fleet.onRoad}</div>
            <div className="kpi-card-subline">{percentOf(fleet.onRoad, fleet.total)} of fleet</div>
          </div>
        </div>

        {/* In Maintenance */}
        <div className="kpi-card-item" onClick={() => onNavigate && onNavigate('maintenance')}>
          <div className="kpi-card-left-icon icon-bg-amber">
            <Wrench size={20} className="kpi-icon-amber" />
          </div>
          <div className="kpi-card-body">
            <div className="kpi-card-head">
              <span className="kpi-card-label">In Maintenance</span>
              <div className="kpi-chevron-circle">
                <ChevronRight size={14} />
              </div>
            </div>
            <div className="kpi-card-metric">{fleet.atWorkshop}</div>
            <div className="kpi-card-subline">{percentOf(fleet.atWorkshop, fleet.total)} of fleet</div>
          </div>
        </div>

        {/* Revenue Today */}
        <div className="kpi-card-item" onClick={() => onNavigate && onNavigate('finance-pnl')}>
          <div className="kpi-card-left-icon icon-bg-cyan">
            <IndianRupee size={20} className="kpi-icon-cyan" />
          </div>
          <div className="kpi-card-body">
            <div className="kpi-card-head">
              <span className="kpi-card-label">Revenue Today</span>
              <div className="kpi-chevron-circle">
                <ChevronRight size={14} />
              </div>
            </div>
            <div className="kpi-card-metric">{rupees(revenueToday)}</div>
            <div className="kpi-card-subline">{rupees(revenueYesterday)} yesterday</div>
          </div>
        </div>
      </div>

      {/* 3. Middle Row: Fleet Utilization & Fleet Status */}
      <div className="dash-charts-split-grid">
        {/* Fleet Utilization Card */}
        <div className="chart-panel-card fleet-utilization-panel">
          <div className="chart-panel-header">
            <h2 className="chart-panel-title" title="Registered vehicles that completed at least one trip that day">Fleet Utilization (vehicles with trips)</h2>
            <div className="util-rate-indicator">
              <span className="rate-num">{today.pct}%</span>
              <span className="rate-lbl">Today</span>
            </div>
          </div>

          <div className="utilization-chart-canvas">
            {/* Y-Axis markers & Horizontal Grid Lines */}
            <div className="chart-y-axis">
              <div className="y-marker"><span>100%</span><div className="y-grid-line"></div></div>
              <div className="y-marker"><span>75%</span><div className="y-grid-line"></div></div>
              <div className="y-marker"><span>50%</span><div className="y-grid-line"></div></div>
              <div className="y-marker"><span>25%</span><div className="y-grid-line"></div></div>
              <div className="y-marker"><span>0%</span><div className="y-grid-line"></div></div>
            </div>

            {/* 7 Daily Bar Columns */}
            <div className="chart-bars-container">
              {utilization.map((col) => {
                const isToday = col.date === live.date;
                return (
                  <div key={col.date} className="util-bar-column" title={`${col.vehicles} of ${fleet.total} vehicles`}>
                    <div className={`bar-pct-label ${isToday ? 'is-today' : ''}`}>
                      {col.pct}%
                    </div>
                    <div className="bar-track-housing">
                      <div
                        className={`bar-fill-cylinder ${isToday ? 'fill-today-green' : 'fill-blue'}`}
                        style={{ height: `${col.pct}%` }}
                      />
                    </div>
                    <div className="bar-day-name">{shortDay(col.date)}</div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Fleet Status Card */}
        <div className="chart-panel-card fleet-status-panel">
          <div className="chart-panel-header">
            <h2 className="chart-panel-title">Fleet Status</h2>
            <div className="kpi-chevron-circle">
              <ChevronRight size={14} />
            </div>
          </div>

          <div className="donut-chart-flex-container">
            {/* SVG Donut */}
            <div className="donut-svg-wrapper">
              <svg className="donut-svg-canvas" viewBox="0 0 140 140">
                <g transform="rotate(-65 70 70)">
                  {segments.filter((segment) => segment.count > 0).map((segment) => (
                    <circle
                      key={segment.key}
                      cx="70"
                      cy="70"
                      r="54"
                      fill="transparent"
                      stroke={segment.color}
                      strokeWidth="18"
                      strokeDasharray={`${segment.length} ${DONUT_LENGTH - segment.length}`}
                      strokeDashoffset={segment.offset}
                    />
                  ))}
                </g>
              </svg>
              <div className="donut-center-badge">
                <div className="donut-center-num">{fleet.total}</div>
                <div className="donut-center-sub">Total Fleet</div>
              </div>
            </div>

            {/* Legend Column */}
            <div className="donut-legend-list">
              {segments.map((segment) => (
                <div key={segment.key} className="donut-legend-item">
                  <div className="legend-label-group">
                    <span className="legend-color-dot" style={{ background: segment.color }}></span>
                    <span className="legend-text">{segment.label}</span>
                  </div>
                  <strong className="legend-count-num">{segment.count}</strong>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 4. Financial Mini Cards Row (3 Cards) */}
      <div className="dash-finance-cards-grid">
        {/* Revenue (7 days) */}
        <div className="finance-mini-card">
          <div className="chart-panel-header">
            <h3 className="finance-card-title">Revenue (7 days)</h3>
            <div className="kpi-chevron-circle">
              <ChevronRight size={14} />
            </div>
          </div>
          <div className="finance-metric-line">
            <span className="finance-big-amount">{rupees(revenue.total)}</span>
            <ChangePill value={revenue.changePct} />
          </div>
          <MiniBars items={toBars(revenue.daily)} colorClass="fill-blue" />
        </div>

        {/* Collections (7 days) */}
        <div className="finance-mini-card">
          <div className="chart-panel-header">
            <h3 className="finance-card-title">Collections (7 days)</h3>
            <div className="kpi-chevron-circle">
              <ChevronRight size={14} />
            </div>
          </div>
          <div className="finance-metric-line">
            <span className="finance-big-amount">{rupees(collections.total)}</span>
            <ChangePill value={collections.changePct} />
          </div>
          <MiniBars items={toBars(collections.daily)} colorClass="fill-green" />
        </div>

        {/* Outstanding */}
        <div className="finance-mini-card">
          <div className="chart-panel-header">
            <h3 className="finance-card-title">Outstanding</h3>
            <div className="kpi-chevron-circle">
              <ChevronRight size={14} />
            </div>
          </div>
          <div className="finance-metric-line">
            <span className="finance-big-amount amount-danger">{rupees(outstanding.total)}</span>
          </div>
          <div className="finance-overdue-subtext">{outstanding.overdueInvoices} overdue of {outstanding.openInvoices} open invoices</div>
          <MiniBars items={outstanding.ageing.map((item) => ({ ...item, label: item.label.replace(' days', 'd') }))} colorClass="fill-coral" />
        </div>
      </div>

      {/* 5. Bottom Row: Recent Alerts & Upcoming Reminders */}
      <div className="dash-bottom-cards-grid">
        {/* Recent Alerts */}
        <div className="chart-panel-card bottom-panel-card">
          <div className="bottom-panel-header">
            <div className="header-title-with-badge">
              <h3 className="bottom-card-title">Open Alerts</h3>
              <span className="alerts-count-badge">{alerts.length}</span>
            </div>
            <button 
              className="link-view-all-btn"
              onClick={() => onNavigate && onNavigate('escalation-master')}
              title="Open Escalation Master"
            >
              <span>View Escalations</span>
              <ChevronRight size={14} />
            </button>
          </div>

          <div className="feed-items-list">
            {alerts.length === 0 && <div className="feed-secondary-sub">Nothing needs attention.</div>}
            {alerts.map((alert) => (
              <div
                key={alert.id}
                className="alert-row-item"
                style={{ cursor: 'pointer' }}
                onClick={() => onNavigate && onNavigate(alert.targetRoute)}
              >
                <div className={`feed-icon-circle ${alert.status === 'bad' ? 'icon-bg-red' : 'icon-bg-amber'}`}>
                  {alert.targetRoute === 'maintenance'
                    ? <Wrench size={16} className={alert.status === 'bad' ? 'text-red' : 'text-amber'} />
                    : <AlertTriangle size={16} className={alert.status === 'bad' ? 'text-red' : 'text-amber'} />}
                </div>
                <div className="feed-text-details">
                  <div className="feed-primary-title">{alert.label}</div>
                  <div className="feed-secondary-sub">Action required</div>
                </div>
                <strong className="legend-count-num">{alert.count}</strong>
              </div>
            ))}
          </div>
        </div>

        {/* Upcoming Reminders */}
        <div className="chart-panel-card bottom-panel-card">
          <div className="bottom-panel-header">
            <h3 className="bottom-card-title">Upcoming Reminders</h3>
            <button className="link-view-all-btn" onClick={() => onNavigate && onNavigate('compliance')}>
              <span>View All</span>
              <ChevronRight size={14} />
            </button>
          </div>

          <div className="feed-items-list">
            {reminders.length === 0 && <div className="feed-secondary-sub">No upcoming renewals.</div>}
            {reminders.map((item) => (
              <div
                key={item.id}
                className="reminder-row-item"
                style={{ cursor: 'pointer' }}
                onClick={() => onNavigate && onNavigate('compliance')}
              >
                <div className="feed-icon-circle icon-bg-blue-light">
                  <Calendar size={16} className="text-blue" />
                </div>
                <div className="reminder-date-col">{formatDay(item.date, { day: '2-digit', month: 'short', year: 'numeric' })}</div>
                <div className="feed-text-details">
                  <div className="feed-primary-title">{item.title}</div>
                  <div className="feed-secondary-sub">{item.vehicle}</div>
                </div>
                <div className="reminder-action-arrow">
                  <ChevronRight size={16} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
