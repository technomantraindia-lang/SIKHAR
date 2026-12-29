import React, { useState, useEffect, useMemo } from 'react';
import {
  ArrowLeft,
  RefreshCw,
  Calendar,
  Search,
  Car,
  Users,
  CheckCircle2,
  X,
  TrendingUp,
  IndianRupee,
  Zap,
  Clock,
  Shield,
  AlertTriangle,
  ArrowRight,
} from '../common/Icons';
import { fetchRapidoDashboardApi } from '../../services/api';

function formatInr(amount, decimals = 0) {
  const num = Number(amount || 0);
  if (!Number.isFinite(num)) return '₹0';
  return `₹${num.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

function getTodayIso() {
  const now = new Date();
  const ist = new Date(now.getTime() + 330 * 60000);
  return ist.toISOString().slice(0, 10);
}

function DeltaPill({ value, suffix = '', invertGood = false, label = 'vs 7D avg' }) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return (
      <span style={{ fontSize: '12px', color: '#94a3b8', fontWeight: 500 }}>
        {label.startsWith('vs prev') ? 'No prior period data' : 'No 7D baseline'}
      </span>
    );
  }
  const num = Number(value);
  const isZero = Math.abs(num) < 0.05;
  const isPositive = num > 0;
  const isGood = invertGood ? !isPositive : isPositive;
  const color = isZero ? '#64748b' : isGood ? '#059669' : '#dc2626';
  const arrow = isZero ? '•' : isPositive ? '↑' : '↓';
  const sign = isPositive ? '+' : '';
  return (
    <span style={{ fontSize: '12px', fontWeight: 600, color, fontVariantNumeric: 'tabular-nums' }}>
      {arrow} {sign}{num}{suffix}{' '}
      <span style={{ color: '#64748b', fontWeight: 500 }}>{label}</span>
    </span>
  );
}

function FleetUtilizationDonut({ utilization }) {
  const active = Number(utilization?.activeOnPlatform || 0);
  const idle = Number(utilization?.idleOrNotLoggedIn || 0);
  const maint = Number(utilization?.maintenanceOnly || 0);
  const total = Math.max(1, Number(utilization?.totalFleet || active + idle + maint));

  const activePct = Number(utilization?.activePct || 0);
  const idlePct = Number(utilization?.idlePct || 0);
  const maintPct = Number(utilization?.maintenancePct || 0);

  const radius = 54;
  const circumference = 2 * Math.PI * radius;

  const seg1Len = (active / total) * circumference;
  const seg2Len = (idle / total) * circumference;
  const seg3Len = Math.max(0, circumference - seg1Len - seg2Len);

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '24px', flexWrap: 'wrap' }}>
      <div style={{ position: 'relative', width: '148px', height: '148px', flexShrink: 0 }}>
        <svg viewBox="0 0 148 148" width="148" height="148" style={{ transform: 'rotate(-90deg)' }}>
          <circle
            cx="74"
            cy="74"
            r={radius}
            fill="none"
            stroke="#f1f5f9"
            strokeWidth="16"
          />
          {active > 0 && (
            <circle
              cx="74"
              cy="74"
              r={radius}
              fill="none"
              stroke="#10b981"
              strokeWidth="16"
              strokeDasharray={`${seg1Len} ${circumference}`}
              strokeDashoffset={0}
              strokeLinecap="butt"
            />
          )}
          {idle > 0 && (
            <circle
              cx="74"
              cy="74"
              r={radius}
              fill="none"
              stroke="#cbd5e1"
              strokeWidth="16"
              strokeDasharray={`${seg2Len} ${circumference}`}
              strokeDashoffset={-seg1Len}
              strokeLinecap="butt"
            />
          )}
          {maint > 0 && (
            <circle
              cx="74"
              cy="74"
              r={radius}
              fill="none"
              stroke="#f59e0b"
              strokeWidth="16"
              strokeDasharray={`${seg3Len} ${circumference}`}
              strokeDashoffset={-(seg1Len + seg2Len)}
              strokeLinecap="butt"
            />
          )}
        </svg>
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
          }}
        >
          <span
            style={{
              fontSize: '24px',
              fontWeight: 700,
              color: '#0f172a',
              lineHeight: 1.1,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {activePct}%
          </span>
          <span style={{ fontSize: '11px', fontWeight: 600, color: '#64748b', marginTop: '2px' }}>
            Utilized
          </span>
        </div>
      </div>

      <div style={{ flex: 1, minWidth: '170px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '13px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#334155', fontWeight: 500 }}>
            <span style={{ width: '10px', height: '10px', borderRadius: '999px', background: '#10b981' }} />
            Active on Platform
          </div>
          <span style={{ fontWeight: 700, color: '#0f172a', fontVariantNumeric: 'tabular-nums' }}>
            {active} ({activePct}%)
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '13px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#334155', fontWeight: 500 }}>
            <span style={{ width: '10px', height: '10px', borderRadius: '999px', background: '#cbd5e1' }} />
            Not Logged In / Idle
          </div>
          <span style={{ fontWeight: 700, color: '#0f172a', fontVariantNumeric: 'tabular-nums' }}>
            {idle} ({idlePct}%)
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '13px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#334155', fontWeight: 500 }}>
            <span style={{ width: '10px', height: '10px', borderRadius: '999px', background: '#f59e0b' }} />
            In Maintenance
          </div>
          <span style={{ fontWeight: 700, color: '#0f172a', fontVariantNumeric: 'tabular-nums' }}>
            {maint} ({maintPct}%)
          </span>
        </div>

        <div
          style={{
            marginTop: '4px',
            paddingTop: '10px',
            borderTop: '1px solid #f1f5f9',
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: '12px',
            color: '#64748b',
          }}
        >
          <span>Total Rapido Fleet (Excl. Leased)</span>
          <strong style={{ color: '#0f172a' }}>{utilization?.totalFleet || 0} Vehicles</strong>
        </div>
      </div>
    </div>
  );
}

function FulfillmentTrendChart({ trend7d }) {
  const [hoverIdx, setHoverIdx] = useState(null);
  const points = Array.isArray(trend7d) ? trend7d : [];

  if (points.length === 0) {
    return (
      <div style={{ padding: '40px 16px', textAlign: 'center', color: '#94a3b8', fontSize: '13px' }}>
        No 7-day trend data available.
      </div>
    );
  }

  const width = 440;
  const height = 180;
  const padLeft = 34;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 30;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const getX = (idx) =>
    points.length === 1 ? padLeft + plotW / 2 : padLeft + (idx / (points.length - 1)) * plotW;
  const getY = (pct) => padTop + ((100 - Math.max(0, Math.min(100, Number(pct || 0)))) / 100) * plotH;

  const fulfillPath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getY(p.fulfillmentRate).toFixed(1)}`)
    .join(' ');
  const cancelPath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getY(p.cancellationRate).toFixed(1)}`)
    .join(' ');

  const hovered = hoverIdx !== null ? points[hoverIdx] : null;

  return (
    <div style={{ position: 'relative' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px', flexWrap: 'wrap', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', fontSize: '12px', fontWeight: 600 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#059669' }}>
            <span style={{ width: '10px', height: '3px', borderRadius: '2px', background: '#10b981' }} />
            Fulfillment %
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#dc2626' }}>
            <span style={{ width: '10px', height: '3px', borderRadius: '2px', background: '#ef4444' }} />
            Cancellation %
          </span>
        </div>
        {hovered ? (
          <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#0f172a', background: '#f8fafc', padding: '4px 9px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
            {hovered.label}: {hovered.fulfillmentRate}% Fulfill · {hovered.cancellationRate}% Cancel · {hovered.activeVehicles} cars · {formatInr(hovered.grossRevenue)}
          </div>
        ) : (
          <span style={{ fontSize: '11.5px', color: '#64748b' }}>Hover points for daily Rapido totals</span>
        )}
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
        {[0, 25, 50, 75, 100].map((tick) => {
          const y = getY(tick);
          return (
            <g key={tick}>
              <line x1={padLeft} y1={y} x2={width - padRight} y2={y} stroke="#f1f5f9" strokeWidth="1" />
              <text
                x={padLeft - 6}
                y={y + 3.5}
                textAnchor="end"
                fontSize="10"
                fill="#94a3b8"
              >
                {tick}%
              </text>
            </g>
          );
        })}

        <path d={fulfillPath} fill="none" stroke="#10b981" strokeWidth="2.5" strokeLinejoin="round" />
        <path d={cancelPath} fill="none" stroke="#ef4444" strokeWidth="2.5" strokeLinejoin="round" />

        {points.map((p, idx) => {
          const cx = getX(idx);
          const cyFulfill = getY(p.fulfillmentRate);
          const cyCancel = getY(p.cancellationRate);
          const isHovered = hoverIdx === idx;
          return (
            <g
              key={p.date}
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              style={{ cursor: 'pointer' }}
            >
              {isHovered && (
                <line
                  x1={cx}
                  y1={padTop}
                  x2={cx}
                  y2={height - padBottom}
                  stroke="#cbd5e1"
                  strokeDasharray="3 3"
                  strokeWidth="1"
                />
              )}
              <circle
                cx={cx}
                cy={cyFulfill}
                r={isHovered ? 5 : 3.5}
                fill="#10b981"
                stroke="#ffffff"
                strokeWidth="1.5"
              />
              <circle
                cx={cx}
                cy={cyCancel}
                r={isHovered ? 5 : 3.5}
                fill="#ef4444"
                stroke="#ffffff"
                strokeWidth="1.5"
              />
              <text
                x={cx}
                y={height - 8}
                textAnchor="middle"
                fontSize="10.5"
                fontWeight={isHovered ? '700' : '500'}
                fill={isHovered ? '#0f172a' : '#64748b'}
              >
                {p.label}
              </text>
              {/* Invisible wider hit zone */}
              <rect
                x={cx - 22}
                y={padTop}
                width="44"
                height={plotH + padBottom}
                fill="transparent"
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
}

const TABS = [
  { id: 'performance', label: 'Driver & Vehicle Performance' },
  { id: 'revenueShare', label: 'Contracted Rapido Sharing' },
  { id: 'inactive', label: 'Inactive / Not Logged In' },
  { id: 'cancellations', label: 'Cancellations' },
];

export default function RapidoDashboardPage({ onNavigate, onBackToDashboard }) {
  const [range, setRange] = useState('today');
  const [anchorDate, setAnchorDate] = useState(getTodayIso);
  const [customStart, setCustomStart] = useState(getTodayIso);
  const [customEnd, setCustomEnd] = useState(getTodayIso);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const [activeTab, setActiveTab] = useState('performance');
  const [searchQuery, setSearchQuery] = useState('');
  const [modelFilter, setModelFilter] = useState('ALL');
  const [vehicleFilter, setVehicleFilter] = useState('ALL');
  const [showAllRows, setShowAllRows] = useState(false);

  const triggerRefresh = () => {
    setLoading(true);
    setError('');
    setRefreshTick((n) => n + 1);
  };

  useEffect(() => {
    const controller = new AbortController();
    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 15000);
    let unmounted = false;

    (async () => {
      try {
        const payload = await fetchRapidoDashboardApi({
          range,
          date: anchorDate,
          startDate: range === 'custom' ? customStart : '',
          endDate: range === 'custom' ? customEnd : '',
          signal: controller.signal,
        });
        if (!unmounted) {
          setData(payload);
          setError('');
          setLoading(false);
        }
      } catch (err) {
        if (!unmounted) {
          if (err?.name === 'AbortError') {
            if (timedOut) {
              setError('Rapido analytics request timed out. Please click Refresh.');
              setLoading(false);
            }
            return;
          }
          setError(err.message || 'Unable to load Rapido Fleet Performance data.');
          setLoading(false);
        }
      } finally {
        clearTimeout(timeoutId);
      }
    })();

    return () => {
      unmounted = true;
      clearTimeout(timeoutId);
      controller.abort();
    };
  }, [range, anchorDate, customStart, customEnd, refreshTick]);

  const kpis = data?.kpis || {};
  const utilization = data?.utilization || {};
  const fleetMix = data?.fleetMix || {};
  const trend7d = data?.trend7d || [];
  const baselineLabel = data?.baselineLabel || 'vs 7D daily avg';
  const tabs = useMemo(() => data?.tabs || {}, [data]);

  const tabCounts = useMemo(
    () => ({
      performance: (tabs.performance || []).length,
      revenueShare: (tabs.revenueShare || []).length,
      inactive: (tabs.inactive || []).length,
      cancellations: (tabs.cancellations || []).length,
    }),
    [tabs],
  );

  const rawRows = useMemo(() => {
    const list = tabs[activeTab];
    return Array.isArray(list) ? list : [];
  }, [tabs, activeTab]);

  const uniqueVehicleModels = useMemo(() => {
    const set = new Set();
    rawRows.forEach((r) => {
      const m = r.vehicleModel || r.model;
      if (m) set.add(m);
    });
    return Array.from(set).sort();
  }, [rawRows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rawRows.filter((row) => {
      const bizModel = row.businessModel || '';
      const vehModel = row.vehicleModel || row.model || '';
      if (modelFilter !== 'ALL' && bizModel !== modelFilter) return false;
      if (vehicleFilter !== 'ALL' && vehModel !== vehicleFilter) return false;
      if (!q) return true;
      const haystack = [
        row.driverName,
        row.driverPhone,
        row.vehicleRegistration,
        row.registration,
        row.leaseNumber,
        bizModel,
        vehModel,
        row.reason,
        ...(Array.isArray(row.cancelReasons) ? row.cancelReasons : []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [rawRows, searchQuery, modelFilter, vehicleFilter]);

  const isInactiveTab = activeTab === 'inactive';
  const isCancellationTab = activeTab === 'cancellations';

  return (
    <div
      style={{
        padding: '20px 24px 36px',
        maxWidth: '1480px',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '20px',
      }}
    >
      {/* 1. Clean Top Header & Controls */}
      <div
        style={{
          background: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: '14px',
          padding: '18px 22px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '16px',
          boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            {onBackToDashboard && (
              <button
                type="button"
                onClick={onBackToDashboard}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 12px',
                  borderRadius: '8px',
                  border: '1px solid #e2e8f0',
                  background: '#f8fafc',
                  color: '#334155',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <ArrowLeft size={14} />
                Main Dashboard
              </button>
            )}
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '4px 10px',
                borderRadius: '999px',
                background: '#fef9c3',
                color: '#854d0e',
                border: '1px solid #fde047',
                fontSize: '11.5px',
                fontWeight: 700,
              }}
            >
              <Zap size={12} />
              RAPIDO LIVE ANALYTICS
            </span>
            {data?.rangeStart && (
              <span style={{ fontSize: '12px', color: '#64748b', fontWeight: 500 }}>
                Window: <strong style={{ color: '#0f172a' }}>{data.rangeStart}</strong>
                {data.rangeEnd && data.rangeEnd !== data.rangeStart ? (
                  <>
                    {' '}to <strong style={{ color: '#0f172a' }}>{data.rangeEnd}</strong>
                  </>
                ) : null}
              </span>
            )}
          </div>
          <h1 style={{ margin: 0, fontSize: '21px', fontWeight: 700, color: '#0f172a', letterSpacing: '-0.02em' }}>
            Rapido Fleet Performance Dashboard
          </h1>
          <p style={{ margin: 0, fontSize: '13px', color: '#64748b' }}>
            Real-time vehicle utilization, order fulfillment, cancellation breakdown, and driver-level commercial payouts from live Rapido telemetry.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {/* Range Pills */}
          <div
            style={{
              display: 'inline-flex',
              padding: '3px',
              background: '#f1f5f9',
              borderRadius: '10px',
              border: '1px solid #e2e8f0',
              gap: '2px',
            }}
          >
            {[
              { id: 'today', label: 'Today' },
              { id: '7d', label: '7D' },
              { id: 'mtd', label: 'MTD' },
              { id: 'custom', label: 'Custom' },
            ].map((opt) => {
              const active = range === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setLoading(true);
                    setError('');
                    setRange(opt.id);
                  }}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '7px',
                    border: 'none',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    background: active ? '#0f172a' : 'transparent',
                    color: active ? '#ffffff' : '#475569',
                    transition: 'all 0.15s ease',
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Date Picker(s) */}
          {range === 'custom' ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                style={{
                  padding: '6px 10px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  fontSize: '12.5px',
                  color: '#0f172a',
                  background: '#ffffff',
                }}
              />
              <span style={{ fontSize: '12px', color: '#64748b' }}>to</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                style={{
                  padding: '6px 10px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  fontSize: '12.5px',
                  color: '#0f172a',
                  background: '#ffffff',
                }}
              />
            </div>
          ) : (
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 10px',
                borderRadius: '8px',
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                fontSize: '12.5px',
                color: '#0f172a',
              }}
            >
              <Calendar size={14} color="#64748b" />
              <input
                type="date"
                value={anchorDate}
                onChange={(e) => setAnchorDate(e.target.value || getTodayIso())}
                style={{
                  border: 'none',
                  outline: 'none',
                  fontSize: '12.5px',
                  color: '#0f172a',
                  background: 'transparent',
                  fontWeight: 500,
                }}
              />
            </label>
          )}

          <button
            type="button"
            onClick={triggerRefresh}
            disabled={loading}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '7px 14px',
              borderRadius: '8px',
              border: '1px solid #2563eb',
              background: '#2563eb',
              color: '#ffffff',
              fontSize: '12.5px',
              fontWeight: 600,
              cursor: loading ? 'not-allowed' : 'pointer',
              opacity: loading ? 0.7 : 1,
            }}
          >
            <RefreshCw size={14} />
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>
      </div>

      {error && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '10px',
            background: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#991b1b',
            fontSize: '13px',
            fontWeight: 500,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <AlertTriangle size={16} />
          {error}
        </div>
      )}

      {/* 2. Top 5 KPI Cards Row */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: '14px',
        }}
      >
        {/* KPI 1: Active on Platform */}
        <div
          style={{
            background: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: '14px',
            padding: '16px 18px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Active on Platform
            </span>
            <span style={{ width: '28px', height: '28px', borderRadius: '8px', background: '#ecfdf5', color: '#059669', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
              <Car size={15} />
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
            <span style={{ fontSize: '26px', fontWeight: 700, color: '#0f172a', fontVariantNumeric: 'tabular-nums' }}>
              {kpis.activeOnPlatform ?? 0}
              <span style={{ fontSize: '16px', fontWeight: 500, color: '#64748b' }}>
                {' '}/ {kpis.totalFleet ?? 0}
              </span>
            </span>
            <span
              style={{
                fontSize: '11.5px',
                fontWeight: 700,
                padding: '2px 7px',
                borderRadius: '999px',
                background: '#ecfdf5',
                color: '#047857',
              }}
            >
              {kpis.activePct ?? 0}%
            </span>
          </div>
          <DeltaPill value={kpis.activeDeltaVs7d} label={baselineLabel} />
        </div>

        {/* KPI 2: Fulfillment Rate */}
        <div
          style={{
            background: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: '14px',
            padding: '16px 18px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Fulfillment Rate
            </span>
            <span style={{ width: '28px', height: '28px', borderRadius: '8px', background: '#eff6ff', color: '#2563eb', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
              <CheckCircle2 size={15} />
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '26px', fontWeight: 700, color: '#0f172a', fontVariantNumeric: 'tabular-nums' }}>
              {kpis.fulfillmentRate ?? 0}%
            </span>
            <span style={{ fontSize: '12px', color: '#64748b', fontVariantNumeric: 'tabular-nums' }}>
              {kpis.totalCompleted ?? 0} completed / {kpis.totalOrders ?? 0} orders ({kpis.totalLive ?? 0} live)
            </span>
          </div>
          <DeltaPill value={kpis.fulfillmentDeltaVs7d} suffix="%" label={baselineLabel} />
        </div>

        {/* KPI 3: Cancellation Rate */}
        <div
          style={{
            background: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: '14px',
            padding: '16px 18px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Cancellation Rate
            </span>
            <span style={{ width: '28px', height: '28px', borderRadius: '8px', background: '#fef2f2', color: '#dc2626', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
              <X size={15} />
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '26px', fontWeight: 700, color: '#dc2626', fontVariantNumeric: 'tabular-nums' }}>
              {kpis.cancellationRate ?? 0}%
            </span>
            <span style={{ fontSize: '12px', color: '#64748b', fontVariantNumeric: 'tabular-nums' }}>
              {kpis.totalCancelled ?? 0} cancelled ({kpis.totalRiderCancelled ?? 0} rider / {kpis.totalCustomerCancelled ?? 0} cust
              {Number(kpis.totalOtherCancelled || 0) > 0 ? ` / ${kpis.totalOtherCancelled} other` : ''})
            </span>
          </div>
          <DeltaPill value={kpis.cancellationDeltaVs7d} suffix="%" invertGood label={baselineLabel} />
        </div>

        {/* KPI 4: Drivers (>=10 Rides) */}
        <div
          style={{
            background: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: '14px',
            padding: '16px 18px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Drivers (≥10 Rides)
            </span>
            <span style={{ width: '28px', height: '28px', borderRadius: '8px', background: '#f5f3ff', color: '#7c3aed', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
              <Users size={15} />
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
            <span style={{ fontSize: '26px', fontWeight: 700, color: '#0f172a', fontVariantNumeric: 'tabular-nums' }}>
              {kpis.drivers10Plus ?? 0}
            </span>
            <span style={{ fontSize: '12px', color: '#64748b' }}>
              of {kpis.activeDriversCount ?? 0} active drivers
            </span>
          </div>
          <DeltaPill value={kpis.drivers10PlusDeltaPct} suffix="%" label={baselineLabel} />
        </div>

        {/* KPI 5: Platform Revenue (Gross) */}
        <div
          style={{
            background: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: '14px',
            padding: '16px 18px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Platform Revenue (Gross)
            </span>
            <span style={{ width: '28px', height: '28px', borderRadius: '8px', background: '#ecfeff', color: '#0891b2', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
              <IndianRupee size={15} />
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '26px', fontWeight: 700, color: '#0f172a', fontVariantNumeric: 'tabular-nums' }}>
              {formatInr(kpis.grossRevenue)}
            </span>
            <span style={{ fontSize: '12px', color: '#64748b', fontVariantNumeric: 'tabular-nums' }}>
              Sikhar: {formatInr(kpis.sikharShareTotal)}
            </span>
          </div>
          <DeltaPill value={kpis.grossDeltaPctVs7d} suffix="%" label={baselineLabel} />
        </div>
      </div>

      {/* 3. Middle 3-Column Analytics Row */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
          gap: '16px',
        }}
      >
        {/* Left: Fleet Utilization Donut */}
        <div
          style={{
            background: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: '14px',
            padding: '18px 20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              <h2 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: '#0f172a' }}>
                Fleet Utilization
              </h2>
              <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#64748b' }}>
                Live platform activity across tracked fleet
              </p>
            </div>
            <span style={{ fontSize: '12px', fontWeight: 600, color: '#059669', background: '#ecfdf5', padding: '4px 10px', borderRadius: '999px' }}>
              {utilization.activeOnPlatform ?? 0} Live
            </span>
          </div>
          <FleetUtilizationDonut utilization={utilization} />
        </div>

        {/* Center: Fulfillment & Cancellation Trend */}
        <div
          style={{
            background: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: '14px',
            padding: '18px 20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              <h2 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: '#0f172a' }}>
                Fulfillment & Cancellation Trend (7 Days)
              </h2>
              <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#64748b' }}>
                Daily completed vs cancelled ratio ending {data?.anchorDate || anchorDate}
              </p>
            </div>
            <TrendingUp size={17} color="#64748b" />
          </div>
          <FulfillmentTrendChart trend7d={trend7d} />
        </div>

        {/* Right: Rapido Fleet Mix & Revenue Split (Strictly Non-Lease) */}
        <div
          style={{
            background: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: '14px',
            padding: '18px 20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              <h2 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: '#0f172a' }}>
                Rapido Fleet Mix & Revenue Split
              </h2>
              <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#64748b' }}>
                Pure Rapido fleet only (leased vehicles excluded)
              </p>
            </div>
            <Shield size={17} color="#64748b" />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '4px' }}>
            {[
              {
                label: 'Rapido Feed Partners',
                count: fleetMix.rapidoFeedVehicles ?? 0,
                pct: fleetMix.rapidoFeedPct ?? 0,
                color: '#7c3aed',
              },
              {
                label: 'Active in Selected Period',
                count: fleetMix.activeInWindow ?? 0,
                pct: fleetMix.activeInWindowPct ?? 0,
                color: '#10b981',
              },
              {
                label: 'Contracted Revenue Share',
                count: fleetMix.revenueShareContractVehicles ?? 0,
                pct: fleetMix.revenueShareContractPct ?? 0,
                color: '#2563eb',
              },
            ].map((item) => (
              <div key={item.label} style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '13px' }}>
                  <span style={{ fontWeight: 600, color: '#334155' }}>{item.label}</span>
                  <span style={{ fontWeight: 700, color: '#0f172a', fontVariantNumeric: 'tabular-nums' }}>
                    {item.count} <span style={{ color: '#64748b', fontWeight: 500 }}>({item.pct}%)</span>
                  </span>
                </div>
                <div style={{ height: '8px', borderRadius: '999px', background: '#f1f5f9', overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${Math.min(100, Math.max(0, Number(item.pct || 0)))}%`,
                      height: '100%',
                      borderRadius: '999px',
                      background: item.color,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div
            style={{
              marginTop: 'auto',
              padding: '12px 14px',
              borderRadius: '10px',
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              display: 'grid',
              gridTemplateColumns: '1fr 1fr 1fr',
              gap: '10px',
            }}
          >
            <div>
              <div style={{ fontSize: '10.5px', fontWeight: 600, color: '#64748b', textTransform: 'uppercase' }}>
                Driver Payout
              </div>
              <div style={{ fontSize: '15px', fontWeight: 700, color: '#059669', marginTop: '2px', fontVariantNumeric: 'tabular-nums' }}>
                {formatInr(kpis.driverShareTotal)}
              </div>
            </div>
            <div>
              <div style={{ fontSize: '10.5px', fontWeight: 600, color: '#64748b', textTransform: 'uppercase' }}>
                Sikhar Share
              </div>
              <div style={{ fontSize: '15px', fontWeight: 700, color: '#7c3aed', marginTop: '2px', fontVariantNumeric: 'tabular-nums' }}>
                {formatInr(kpis.sikharShareTotal)}
              </div>
            </div>
            <div>
              <div style={{ fontSize: '10.5px', fontWeight: 600, color: '#64748b', textTransform: 'uppercase' }}>
                Distance
              </div>
              <div style={{ fontSize: '15px', fontWeight: 700, color: '#0f172a', marginTop: '2px', fontVariantNumeric: 'tabular-nums' }}>
                {Number(kpis.totalKm || 0).toLocaleString('en-IN')} km
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 4. Bottom Interactive Tabs & Clean Performance Table */}
      <div
        style={{
          background: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: '14px',
          overflow: 'hidden',
          boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
        }}
      >
        {/* Tab Strip */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            padding: '12px 18px 0',
            borderBottom: '1px solid #e2e8f0',
            overflowX: 'auto',
            background: '#f8fafc',
          }}
        >
          {TABS.map((t) => {
            const isActive = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setActiveTab(t.id);
                  setModelFilter('ALL');
                  setVehicleFilter('ALL');
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '10px 14px',
                  border: 'none',
                  borderBottom: isActive ? '2.5px solid #2563eb' : '2.5px solid transparent',
                  background: isActive ? '#ffffff' : 'transparent',
                  borderTopLeftRadius: '8px',
                  borderTopRightRadius: '8px',
                  color: isActive ? '#1d4ed8' : '#475569',
                  fontSize: '13px',
                  fontWeight: isActive ? 700 : 600,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                {t.label}
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    padding: '2px 7px',
                    borderRadius: '999px',
                    background: isActive ? '#dbeafe' : '#e2e8f0',
                    color: isActive ? '#1e40af' : '#475569',
                  }}
                >
                  {tabCounts[t.id] ?? 0}
                </span>
              </button>
            );
          })}
        </div>

        {/* Filter Toolbar */}
        <div
          style={{
            padding: '14px 18px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
            borderBottom: '1px solid #f1f5f9',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', flex: 1 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '7px 12px',
                borderRadius: '9px',
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                minWidth: '250px',
                flex: '0 1 320px',
              }}
            >
              <Search size={14} color="#64748b" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search driver, phone, vehicle plate..."
                style={{
                  border: 'none',
                  outline: 'none',
                  width: '100%',
                  fontSize: '13px',
                  color: '#0f172a',
                  background: 'transparent',
                }}
              />
            </div>

            <select
              value={modelFilter}
              onChange={(e) => setModelFilter(e.target.value)}
              style={{
                padding: '7px 12px',
                borderRadius: '9px',
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                fontSize: '12.5px',
                fontWeight: 600,
                color: '#334155',
              }}
            >
              <option value="ALL">All Models</option>
              <option value="Rapido Sharing">Rapido Sharing</option>
            </select>

            <select
              value={vehicleFilter}
              onChange={(e) => setVehicleFilter(e.target.value)}
              style={{
                padding: '7px 12px',
                borderRadius: '9px',
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                fontSize: '12.5px',
                fontWeight: 600,
                color: '#334155',
              }}
            >
              <option value="ALL">All Vehicle Models</option>
              {uniqueVehicleModels.map((vm) => (
                <option key={vm} value={vm}>
                  {vm}
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <div style={{ fontSize: '12.5px', color: '#64748b', fontWeight: 500 }}>
              {showAllRows ? (
                <>
                  Showing all <strong style={{ color: '#0f172a' }}>{filteredRows.length}</strong> records
                </>
              ) : (
                <>
                  Showing top <strong style={{ color: '#0f172a' }}>{Math.min(5, filteredRows.length)}</strong> of{' '}
                  <strong style={{ color: '#0f172a' }}>{filteredRows.length}</strong> records
                </>
              )}
            </div>
            {filteredRows.length > 5 && (
              <button
                type="button"
                onClick={() => setShowAllRows((prev) => !prev)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '7px 14px',
                  borderRadius: '8px',
                  border: showAllRows ? '1px solid #cbd5e1' : '1px solid #1d4ed8',
                  background: showAllRows ? '#ffffff' : '#1d4ed8',
                  color: showAllRows ? '#0f172a' : '#ffffff',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <span>
                  {showAllRows
                    ? 'Show Top 5 Only'
                    : `Show All ${filteredRows.length} Drivers`}
                </span>
              </button>
            )}
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate(activeTab === 'cancellations' ? 'trips' : 'rapido-sharing')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '7px 14px',
                  borderRadius: '8px',
                  border: '1px solid #2563eb',
                  background: '#eff6ff',
                  color: '#1d4ed8',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <span>
                  {activeTab === 'cancellations' ? 'View Full Trips & Cancellations' : 'Open Full Rapido Sharing Page'}
                </span>
                <ArrowRight size={14} />
              </button>
            )}
          </div>
        </div>

        {/* Data Table */}
        <div style={{ overflowX: 'auto' }}>
          {isInactiveTab ? (
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
              <thead>
                <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#64748b', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  <th style={{ padding: '12px 16px' }}>#</th>
                  <th style={{ padding: '12px 16px' }}>Vehicle (Plate)</th>
                  <th style={{ padding: '12px 16px' }}>Model & Fuel</th>
                  <th style={{ padding: '12px 16px' }}>Assigned Driver</th>
                  <th style={{ padding: '12px 16px' }}>Business Model</th>
                  <th style={{ padding: '12px 16px' }}>Status / Reason</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ padding: '32px', textAlign: 'center', color: '#94a3b8' }}>
                      No inactive vehicles match the current filter.
                    </td>
                  </tr>
                ) : (
                  (showAllRows ? filteredRows : filteredRows.slice(0, 5)).map((row, idx) => (
                    <tr key={`${row.registration}-${idx}`} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '12px 16px', color: '#64748b', fontWeight: 600 }}>{idx + 1}</td>
                      <td style={{ padding: '12px 16px', fontWeight: 700, color: '#0f172a' }}>{row.registration}</td>
                      <td style={{ padding: '12px 16px', color: '#334155' }}>
                        {row.model} · <span style={{ color: '#64748b', fontSize: '12px' }}>{row.fuelType || 'EV/CNG'}</span>
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        <div style={{ fontWeight: 600, color: '#0f172a' }}>{row.driverName || 'Unassigned'}</div>
                        {row.driverPhone && (
                          <div style={{ fontSize: '11.5px', color: '#64748b' }}>{row.driverPhone}</div>
                        )}
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        <span
                          style={{
                            padding: '3px 10px',
                            borderRadius: '999px',
                            fontSize: '11.5px',
                            fontWeight: 700,
                            background: row.businessModel === 'Lease' ? '#fef9c3' : '#f5f3ff',
                            color: row.businessModel === 'Lease' ? '#854d0e' : '#6d28d9',
                            border: row.businessModel === 'Lease' ? '1px solid #fde047' : '1px solid #ddd6fe',
                          }}
                        >
                          {row.businessModel}
                        </span>
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        <span
                          style={{
                            padding: '4px 10px',
                            borderRadius: '999px',
                            fontSize: '11.5px',
                            fontWeight: 600,
                            background: '#fffbeb',
                            color: '#b45309',
                            border: '1px solid #fde68a',
                          }}
                        >
                          {row.reason || 'No Trips in Period'}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
              <thead>
                <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#64748b', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  <th style={{ padding: '12px 14px' }}>#</th>
                  <th style={{ padding: '12px 14px' }}>Driver Details</th>
                  <th style={{ padding: '12px 14px' }}>Vehicle (Plate)</th>
                  <th style={{ padding: '12px 14px' }}>Business Model</th>
                  <th style={{ padding: '12px 14px' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                      <Clock size={12} /> Login Hours
                    </span>
                  </th>
                  <th style={{ padding: '12px 14px', textAlign: 'right' }}>Trips</th>
                  <th style={{ padding: '12px 14px', textAlign: 'right' }}>Fulfill %</th>
                  <th style={{ padding: '12px 14px', textAlign: 'right' }}>Cancel %</th>
                  {isCancellationTab ? (
                    <>
                      <th style={{ padding: '12px 14px', textAlign: 'right' }}>Rider / Cust</th>
                      <th style={{ padding: '12px 14px' }}>Top Cancel Reasons</th>
                    </>
                  ) : (
                    <>
                      <th style={{ padding: '12px 14px', textAlign: 'right' }}>Gross Rev</th>
                      <th style={{ padding: '12px 14px', textAlign: 'right' }}>Driver Share</th>
                      <th style={{ padding: '12px 14px', textAlign: 'right' }}>Sikhar Share</th>
                    </>
                  )}
                  <th style={{ padding: '12px 14px' }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={12} style={{ padding: '32px', textAlign: 'center', color: '#94a3b8' }}>
                      {loading ? 'Loading live Rapido metrics...' : 'No records found for this filter.'}
                    </td>
                  </tr>
                ) : (
                  (showAllRows ? filteredRows : filteredRows.slice(0, 5)).map((row, idx) => {
                    const isLeaseModel = row.businessModel === 'Lease';
                    return (
                      <tr key={row.key || idx} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '12px 14px', color: '#64748b', fontWeight: 600 }}>
                          {idx + 1}
                        </td>
                        <td style={{ padding: '12px 14px' }}>
                          <div style={{ fontWeight: 700, color: '#0f172a' }}>{row.driverName}</div>
                          <div style={{ fontSize: '11.5px', color: '#64748b', fontVariantNumeric: 'tabular-nums' }}>
                            {row.driverPhone || 'No Phone'}
                            {row.leaseNumber ? ` · ${row.leaseNumber}` : ''}
                          </div>
                        </td>
                        <td style={{ padding: '12px 14px' }}>
                          <span
                            style={{
                              display: 'inline-block',
                              padding: '3px 8px',
                              borderRadius: '6px',
                              background: '#f1f5f9',
                              color: '#0f172a',
                              fontWeight: 700,
                              fontSize: '12px',
                              letterSpacing: '0.02em',
                            }}
                          >
                            {row.vehicleRegistration || '—'}
                          </span>
                          <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
                            {row.vehicleModel}
                          </div>
                        </td>
                        <td style={{ padding: '12px 14px' }}>
                          <span
                            style={{
                              display: 'inline-block',
                              padding: '4px 11px',
                              borderRadius: '999px',
                              fontSize: '11.5px',
                              fontWeight: 700,
                              background: isLeaseModel ? '#fef9c3' : '#f5f3ff',
                              color: isLeaseModel ? '#854d0e' : '#6d28d9',
                              border: isLeaseModel ? '1px solid #fde047' : '1px solid #ddd6fe',
                            }}
                          >
                            {isLeaseModel ? 'Lease' : 'Rapido Sharing'}
                          </span>
                        </td>
                        <td style={{ padding: '12px 14px', fontWeight: 600, color: '#334155', fontVariantNumeric: 'tabular-nums' }}>
                          {row.loginHoursLabel || '—'}
                        </td>
                        <td style={{ padding: '12px 14px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                          <div style={{ fontWeight: 700, color: '#0f172a' }}>
                            {row.completedTrips}
                          </div>
                          <div style={{ fontSize: '11px', color: '#64748b' }}>{row.totalKm} km</div>
                        </td>
                        <td style={{ padding: '12px 14px', textAlign: 'right', fontWeight: 700, color: '#059669', fontVariantNumeric: 'tabular-nums' }}>
                          {row.fulfillmentRate}%
                        </td>
                        <td style={{ padding: '12px 14px', textAlign: 'right', fontWeight: 700, color: row.cancellationRate >= 50 ? '#dc2626' : '#64748b', fontVariantNumeric: 'tabular-nums' }}>
                          {row.cancellationRate}%
                        </td>

                        {isCancellationTab ? (
                          <>
                            <td style={{ padding: '12px 14px', textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: '#334155' }}>
                              <strong>{row.riderCancelled}</strong> rider / <strong>{row.customerCancelled}</strong> cust
                            </td>
                            <td style={{ padding: '12px 14px', maxWidth: '280px' }}>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                                {(row.cancelReasons || []).slice(0, 3).map((reason) => (
                                  <span
                                    key={reason}
                                    style={{
                                      fontSize: '11px',
                                      padding: '2px 7px',
                                      borderRadius: '6px',
                                      background: '#fef2f2',
                                      color: '#991b1b',
                                      border: '1px solid #fecaca',
                                    }}
                                  >
                                    {reason}
                                  </span>
                                ))}
                                {(row.cancelReasons || []).length === 0 && (
                                  <span style={{ color: '#94a3b8', fontSize: '12px' }}>—</span>
                                )}
                              </div>
                            </td>
                          </>
                        ) : (
                          <>
                            <td style={{ padding: '12px 14px', textAlign: 'right', fontWeight: 700, color: '#0f172a', fontVariantNumeric: 'tabular-nums' }}>
                              {formatInr(row.grossRevenue)}
                            </td>
                            <td style={{ padding: '12px 14px', textAlign: 'right', fontWeight: 700, color: '#059669', fontVariantNumeric: 'tabular-nums' }}>
                              {formatInr(row.driverShare, 2)}
                            </td>
                            <td style={{ padding: '12px 14px', textAlign: 'right', fontWeight: 700, color: '#7c3aed', fontVariantNumeric: 'tabular-nums' }}>
                              {formatInr(row.sikharShare, 2)}
                            </td>
                          </>
                        )}

                        <td style={{ padding: '12px 14px' }}>
                          <span
                            style={{
                              display: 'inline-block',
                              padding: '3px 9px',
                              borderRadius: '999px',
                              fontSize: '11.5px',
                              fontWeight: 700,
                              background: '#ecfdf5',
                              color: '#047857',
                            }}
                          >
                            {row.status || 'Active'}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}
        </div>

        {filteredRows.length > 5 && (
          <div
            style={{
              padding: '12px 18px',
              borderTop: '1px solid #f1f5f9',
              background: '#f8fafc',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '10px',
            }}
          >
            <span style={{ fontSize: '12.5px', color: '#64748b' }}>
              {showAllRows ? (
                <>
                  Showing all <strong>{filteredRows.length}</strong> drivers/vehicles on this page.
                </>
              ) : (
                <>
                  Showing top <strong>5</strong> drivers/vehicles on dashboard ·{' '}
                  <strong>{filteredRows.length - 5}</strong> more records hidden.
                </>
              )}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setShowAllRows((prev) => !prev)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '7px 14px',
                  borderRadius: '8px',
                  border: '1px solid #1d4ed8',
                  background: '#1d4ed8',
                  color: '#ffffff',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <span>
                  {showAllRows
                    ? 'Show Top 5 Only'
                    : `Show All ${filteredRows.length} Drivers Here`}
                </span>
              </button>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate(activeTab === 'cancellations' ? 'trips' : 'rapido-sharing')}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '7px 14px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    background: '#ffffff',
                    color: '#0f172a',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <span>
                    {activeTab === 'cancellations'
                      ? 'Open Trips & Cancellations'
                      : 'Open Rapido Sharing Page'}
                  </span>
                  <ArrowRight size={14} />
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
