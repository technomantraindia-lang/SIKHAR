import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FilePlus2,
  IndianRupee,
  RefreshCw,
  Search,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
  X
} from 'lucide-react';
import {
  fetchRapidoSharingApi,
  generateRapidoSharingInvoiceApi
} from '../../services/api';
import { exportToExcelSheet } from '../../utils/exportExcel';

const getLocalToday = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const formatInr = (num) => {
  const val = Number(num) || 0;
  return `₹${val.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
};

const formatTime = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(11, 16) || '—';
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) + ' IST';
};

// Only trips made under a revenue-share lease can be invoiced.
const isReadyToBill = (row) => Boolean(row?.billable) && !row.existingInvoice && Number(row.sikharShare || 0) > 0;

export default function RapidoSharingPage({ onNavigate }) {
  const [selectedDate, setSelectedDate] = useState(getLocalToday);
  const [data, setData] = useState({ date: getLocalToday(), totals: {}, drivers: [] });
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // all | ready | invoiced | zero
  const [selectedDriverKey, setSelectedDriverKey] = useState('');
  const [generatingKey, setGeneratingKey] = useState(null);
  const [bulkGenerating, setBulkGenerating] = useState(false);
  const [toast, setToast] = useState(null);

  const loadSharingData = useCallback(async (dateStr = selectedDate) => {
    try {
      setLoading(true);
      const res = await fetchRapidoSharingApi(dateStr);
      setData(res || { date: dateStr, totals: {}, drivers: [] });
    } catch (err) {
      setToast({ type: 'error', text: err.message || 'Failed to load Rapido sharing data.' });
    } finally {
      setLoading(false);
    }
  }, [selectedDate]);

  useEffect(() => {
    loadSharingData(selectedDate);
  }, [selectedDate, loadSharingData]);

  const handleGenerateOne = async (row) => {
    if (!row || Number(row.sikharShare || 0) <= 0) return;
    try {
      setGeneratingKey(row.key);
      const res = await generateRapidoSharingInvoiceApi({
        date: data.date || selectedDate,
        driverId: row.driverId,
        driverName: row.driverName,
        driverPhone: row.driverPhone,
        vehicleRegistration: row.vehicleRegistration,
        vehicleModel: row.vehicleModel,
        leaseId: row.leaseId,
        leaseNumber: row.leaseNumber,
        grossEarnings: row.grossEarnings,
        driverShare: row.driverShare,
        sikharShare: row.sikharShare,
        driverSharePercent: row.driverSharePercent,
        sikharSharePercent: row.sikharSharePercent,
        appliedSlab: row.appliedSlab,
        tripCount: row.tripCount,
        loginHours: row.loginHours,
        loginMinutes: row.loginMinutes,
        loginHoursLabel: row.loginHoursLabel
      });
      setToast({
        type: 'success',
        text: res?.message || `Invoice generated for ${row.driverName} (${formatInr(row.sikharShare)}).`
      });
      await loadSharingData(selectedDate);
    } catch (err) {
      setToast({ type: 'error', text: err.message || 'Failed to generate invoice.' });
    } finally {
      setGeneratingKey(null);
    }
  };

  const allDrivers = useMemo(() => data.drivers || [], [data.drivers]);

  const pendingRows = useMemo(
    () => allDrivers.filter(isReadyToBill),
    [allDrivers]
  );

  const counts = useMemo(() => {
    let ready = 0;
    let invoiced = 0;
    let zero = 0;
    let withTrips = 0;
    for (const r of allDrivers) {
      if (Number(r.tripCount || 0) > 0) withTrips += 1;
      if (r.existingInvoice) invoiced += 1;
      else if (isReadyToBill(r)) ready += 1;
      else zero += 1;
    }
    return { all: allDrivers.length, todayTrips: withTrips, ready, invoiced, zero };
  }, [allDrivers]);

  const handleGenerateAllPending = async () => {
    if (pendingRows.length === 0) return;
    try {
      setBulkGenerating(true);
      let created = 0;
      for (const row of pendingRows) {
        await generateRapidoSharingInvoiceApi({
          date: data.date || selectedDate,
          driverId: row.driverId,
          driverName: row.driverName,
          driverPhone: row.driverPhone,
          vehicleRegistration: row.vehicleRegistration,
          vehicleModel: row.vehicleModel,
          leaseId: row.leaseId,
          leaseNumber: row.leaseNumber,
          grossEarnings: row.grossEarnings,
          driverShare: row.driverShare,
          sikharShare: row.sikharShare,
          driverSharePercent: row.driverSharePercent,
          sikharSharePercent: row.sikharSharePercent,
          appliedSlab: row.appliedSlab,
          tripCount: row.tripCount,
          loginHours: row.loginHours,
          loginMinutes: row.loginMinutes,
          loginHoursLabel: row.loginHoursLabel
        });
        created += 1;
      }
      setToast({
        type: 'success',
        text: `Generated ${created} Rapido sharing invoice${created === 1 ? '' : 's'} for ${selectedDate}.`
      });
      await loadSharingData(selectedDate);
    } catch (err) {
      setToast({ type: 'error', text: err.message || 'Bulk invoice generation stopped.' });
    } finally {
      setBulkGenerating(false);
    }
  };

  const filteredDrivers = useMemo(() => {
    return allDrivers.filter((r) => {
      if (statusFilter === 'todayTrips' && Number(r.tripCount || 0) <= 0) return false;
      if (statusFilter === 'ready' && !isReadyToBill(r)) return false;
      if (statusFilter === 'invoiced' && !r.existingInvoice) return false;
      if (statusFilter === 'zero' && (r.existingInvoice || isReadyToBill(r))) return false;

      if (!searchTerm.trim()) return true;
      const q = searchTerm.toLowerCase();
      return (
        String(r.driverName || '').toLowerCase().includes(q) ||
        String(r.driverPhone || '').toLowerCase().includes(q) ||
        String(r.vehicleRegistration || '').toLowerCase().includes(q) ||
        String(r.leaseNumber || '').toLowerCase().includes(q)
      );
    });
  }, [allDrivers, statusFilter, searchTerm]);

  const inspectedDriver = useMemo(
    () => allDrivers.find((d) => d.key === selectedDriverKey) || null,
    [allDrivers, selectedDriverKey]
  );

  const handleExportDailyExcel = () => {
    if (!filteredDrivers.length) {
      setToast({ type: 'error', text: `No driver records to export for ${selectedDate}.` });
      return;
    }
    const exportDate = data.date || selectedDate;
    exportToExcelSheet({
      fileName: `Sikhar_Rapido_Daily_Status_${exportDate}.xls`,
      sheetName: `Rapido ${exportDate}`,
      columns: [
        { label: 'Date', value: () => exportDate },
        { label: 'Driver Name', value: (r) => r.driverName || 'Unassigned' },
        { label: 'Phone', value: (r) => r.driverPhone || '' },
        { label: 'Vehicle Number', value: (r) => r.vehicleRegistration || '' },
        { label: 'Agreement Type', value: (r) => (r.leaseNumber ? 'Lease' : 'Rapido Sharing') },
        { label: 'Lease ID', value: (r) => r.leaseNumber || '-' },
        { label: 'Completed Trips', type: 'number', value: (r) => Number(r.tripCount || 0) },
        { label: 'Distance (km)', type: 'number', value: (r) => Number(r.totalKm || 0) },
        { label: 'Login Hours', value: (r) => r.loginHoursLabel || '-' },
        { label: 'Gross Fare (₹)', type: 'number', value: (r) => Number(r.grossEarnings || 0) },
        { label: 'Driver Share (%)', type: 'number', value: (r) => Number(r.driverSharePercent ?? 20) },
        { label: 'Driver Share (₹)', type: 'number', value: (r) => Number(r.driverShare || 0) },
        { label: 'Sikhar Share (%)', type: 'number', value: (r) => Number(r.sikharSharePercent ?? 80) },
        { label: 'Sikhar Share (₹)', type: 'number', value: (r) => Number(r.sikharShare || 0) },
        { label: 'Applied Slab', value: (r) => r.appliedSlab?.label || '-' },
        {
          label: 'Invoice Status',
          value: (r) =>
            r.existingInvoice
              ? r.existingInvoice.status || 'Pending'
              : isReadyToBill(r)
              ? 'Ready to Bill'
              : Number(r.sikharShare || 0) > 0
              ? 'No Lease'
              : 'No Trips'
        },
        { label: 'Invoice Number', value: (r) => r.existingInvoice?.invoiceNumber || '-' }
      ],
      rows: filteredDrivers
    });
    setToast({
      type: 'success',
      text: `Downloaded Excel report (${filteredDrivers.length} driver rows) for ${exportDate}.`
    });
  };

  const totals = data.totals || {};

  const isTodaySelected = selectedDate === getLocalToday();
  const dateTag = isTodaySelected ? "Today's" : selectedDate;

  const kpiCards = [
    {
      label: `${dateTag} Rapido Drivers`,
      value: `${totals.driversCount || 0}`,
      sub: `Completed Trips: ${totals.totalTrips || 0}`,
      icon: Users,
      iconBg: '#eef2ff',
      iconColor: '#4f46e5',
      valueColor: '#0f172a'
    },
    {
      label: `${dateTag} Login Hours`,
      value: totals.totalLoginHoursLabel || '—',
      sub: totals.totalLoginHoursLabel ? 'Total from Rapido API' : 'Awaiting Rapido API data',
      icon: Clock,
      iconBg: '#f0f9ff',
      iconColor: '#0284c7',
      valueColor: '#0369a1'
    },
    {
      label: `${dateTag} Gross Earnings`,
      value: formatInr(totals.totalGross),
      sub: `Live IST count for ${selectedDate}`,
      icon: IndianRupee,
      iconBg: '#e0f2fe',
      iconColor: '#0284c7',
      valueColor: '#0f172a'
    },
    {
      label: `${dateTag} Driver Payout`,
      value: formatInr(totals.totalDriverShare),
      sub: 'Net driver share earned',
      icon: Wallet,
      iconBg: '#dcfce7',
      iconColor: '#16a34a',
      valueColor: '#15803d'
    },
    {
      label: `${dateTag} Sikhar Share`,
      value: formatInr(totals.totalSikharShare),
      sub: `${pendingRows.length} pending to bill`,
      icon: TrendingUp,
      iconBg: '#f3e8ff',
      iconColor: '#7c3aed',
      valueColor: '#6d28d9'
    }
  ];

  return (
    <div style={{ padding: '20px 24px', maxWidth: '1440px', margin: '0 auto' }}>
      {/* Top Page Header Card */}
      <div
        style={{
          background: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: '14px',
          padding: '16px 20px',
          marginBottom: '16px',
          boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '14px'
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
            <button
              type="button"
              onClick={() => onNavigate && onNavigate('invoices')}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '5px 10px',
                borderRadius: '7px',
                border: '1px solid #cbd5e1',
                background: '#f8fafc',
                color: '#334155',
                fontSize: '12px',
                fontWeight: 650,
                cursor: 'pointer'
              }}
            >
              <ArrowLeft size={13} />
              <span>Rental Invoices</span>
            </button>
            <span
              style={{
                background: '#f3e8ff',
                color: '#6d28d9',
                fontSize: '11px',
                fontWeight: 700,
                padding: '3px 10px',
                borderRadius: '999px'
              }}
            >
              Read-Only Rapido Feed
            </span>
          </div>
          <h1 style={{ margin: 0, fontSize: '21px', fontWeight: 800, color: '#0f172a', letterSpacing: '-0.01em' }}>
            Rapido Sharing Data &amp; Daily Driver Earnings
          </h1>
          <p style={{ margin: '3px 0 0', fontSize: '12.5px', color: '#64748b' }}>
            Inspect individual driver daily earnings &amp; completed trips for <strong>{selectedDate}</strong> and generate daily slab revenue share invoices.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              background: '#f8fafc',
              border: '1px solid #cbd5e1',
              borderRadius: '8px',
              padding: '6px 10px'
            }}
          >
            <Calendar size={14} style={{ color: '#475569' }} />
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value || getLocalToday())}
              style={{
                border: 'none',
                outline: 'none',
                fontSize: '12.5px',
                fontWeight: 650,
                color: '#0f172a',
                background: 'transparent'
              }}
            />
          </div>

          {pendingRows.length > 0 && (
            <button
              type="button"
              disabled={bulkGenerating}
              onClick={handleGenerateAllPending}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 14px',
                borderRadius: '8px',
                border: 'none',
                background: '#2563eb',
                color: '#ffffff',
                fontSize: '12.5px',
                fontWeight: 700,
                cursor: bulkGenerating ? 'not-allowed' : 'pointer',
                opacity: bulkGenerating ? 0.7 : 1
              }}
            >
              <Sparkles size={14} />
              <span>{bulkGenerating ? 'Generating...' : `Generate All Pending (${pendingRows.length})`}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleExportDailyExcel}
            disabled={loading || filteredDrivers.length === 0}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 13px',
              borderRadius: '8px',
              border: '1px solid #bbf7d0',
              background: '#f0fdf4',
              color: '#15803d',
              fontSize: '12.5px',
              fontWeight: 700,
              cursor: loading || filteredDrivers.length === 0 ? 'not-allowed' : 'pointer',
              opacity: loading || filteredDrivers.length === 0 ? 0.6 : 1
            }}
            title={`Download ${selectedDate} Rapido driver status as Excel (.xls)`}
          >
            <Download size={14} />
            <span>Download Excel</span>
          </button>

          <button
            type="button"
            onClick={() => loadSharingData(selectedDate)}
            disabled={loading}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 12px',
              borderRadius: '8px',
              border: '1px solid #cbd5e1',
              background: '#ffffff',
              color: '#334155',
              fontSize: '12.5px',
              fontWeight: 650,
              cursor: 'pointer'
            }}
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {toast && (
        <div
          style={{
            marginBottom: '14px',
            padding: '10px 14px',
            borderRadius: '10px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: '12.5px',
            fontWeight: 650,
            background: toast.type === 'error' ? '#fef2f2' : '#f0fdf4',
            color: toast.type === 'error' ? '#b91c1c' : '#15803d',
            border: `1px solid ${toast.type === 'error' ? '#fecaca' : '#bbf7d0'}`
          }}
        >
          <span>{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', fontWeight: 700 }}
          >
            ✕
          </button>
        </div>
      )}

      {/* Crisp KPI Cards in Single Responsive Row */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
          gap: '14px',
          marginBottom: '16px'
        }}
      >
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              style={{
                background: '#ffffff',
                border: '1px solid #e2e8f0',
                borderRadius: '12px',
                padding: '14px 16px',
                boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                gap: '10px'
              }}
            >
              <div>
                <div style={{ fontSize: '11px', fontWeight: 750, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  {card.label}
                </div>
                <div style={{ fontSize: '22px', fontWeight: 850, color: card.valueColor, marginTop: '5px', lineHeight: 1.15 }}>
                  {card.value}
                </div>
                <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '4px' }}>
                  {card.sub}
                </div>
              </div>
              <div
                style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '10px',
                  background: card.iconBg,
                  color: card.iconColor,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0
                }}
              >
                <Icon size={18} />
              </div>
            </div>
          );
        })}
      </div>

      {/* Filter Tabs + Search + Individual Driver Inspector */}
      <div
        style={{
          background: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: '12px',
          padding: '12px 16px',
          marginBottom: '14px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '12px',
          flexWrap: 'wrap',
          boxShadow: '0 1px 2px rgba(15, 23, 42, 0.03)'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '7px',
              background: '#f8fafc',
              border: '1px solid #cbd5e1',
              borderRadius: '8px',
              padding: '6px 10px',
              width: '230px'
            }}
          >
            <Search size={14} style={{ color: '#64748b', flexShrink: 0 }} />
            <input
              type="text"
              placeholder="Search driver, phone, plate..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              style={{ border: 'none', outline: 'none', width: '100%', fontSize: '12.5px', background: 'transparent' }}
            />
          </div>

          <select
            value={selectedDriverKey}
            onChange={(e) => setSelectedDriverKey(e.target.value)}
            style={{
              padding: '6px 10px',
              borderRadius: '8px',
              border: '1px solid #cbd5e1',
              background: '#f8fafc',
              fontSize: '12.5px',
              fontWeight: 600,
              color: '#0f172a',
              maxWidth: '250px'
            }}
          >
            <option value="">Inspect Individual Driver Earnings...</option>
            {allDrivers.map((d) => (
              <option key={d.key} value={d.key}>
                {d.driverName} — {d.tripCount} trips ({formatInr(d.grossEarnings)})
              </option>
            ))}
          </select>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          {[
            { id: 'all', label: `All (${counts.all})` },
            { id: 'todayTrips', label: `Today Trips (${counts.todayTrips})` },
            { id: 'ready', label: `Ready to Bill (${counts.ready})` },
            { id: 'invoiced', label: `Invoiced (${counts.invoiced})` },
            { id: 'zero', label: `No Trips (${counts.zero})` }
          ].map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                style={{
                  padding: '5px 11px',
                  borderRadius: '999px',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  border: active ? '1px solid #2563eb' : '1px solid #e2e8f0',
                  background: active ? '#eff6ff' : '#f8fafc',
                  color: active ? '#1d4ed8' : '#475569'
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Drivers Rapido Sharing Table */}
      <div
        style={{
          background: '#ffffff',
          borderRadius: '12px',
          border: '1px solid #e2e8f0',
          boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
          overflowX: 'auto'
        }}
      >
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px' }}>
          <thead>
            <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', textAlign: 'left', color: '#475569' }}>
              <th style={{ padding: '11px 14px', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Driver &amp; Phone</th>
              <th style={{ padding: '11px 14px', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Vehicle</th>
              <th style={{ padding: '11px 14px', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Agreement</th>
              <th style={{ padding: '11px 14px', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.04em', textAlign: 'center' }}>Trips</th>
              <th style={{ padding: '11px 14px', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.04em', textAlign: 'center' }}>Login Hours</th>
              <th style={{ padding: '11px 14px', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.04em', textAlign: 'right' }}>Gross Fare</th>
              <th style={{ padding: '11px 14px', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.04em', textAlign: 'right' }}>Driver Share</th>
              <th style={{ padding: '11px 14px', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.04em', textAlign: 'right' }}>Sikhar Share</th>
              <th style={{ padding: '11px 14px', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>Invoice Status</th>
              <th style={{ padding: '11px 14px', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.04em', textAlign: 'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={10} style={{ padding: '28px', textAlign: 'center', color: '#64748b' }}>
                  Loading Rapido trip share breakdown...
                </td>
              </tr>
            )}

            {!loading && filteredDrivers.length === 0 && (
              <tr>
                <td colSpan={10} style={{ padding: '32px', textAlign: 'center', color: '#64748b' }}>
                  No matching drivers found for <strong>{selectedDate}</strong>.
                </td>
              </tr>
            )}

            {!loading && filteredDrivers.map((row) => {
              const hasInv = Boolean(row.existingInvoice);
              const isPaid = row.existingInvoice?.status === 'Paid' || row.existingInvoice?.status === 'Waived';
              const canGenerate = isReadyToBill(row);
              return (
                <tr key={row.key} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  <td style={{ padding: '11px 14px' }}>
                    <button
                      type="button"
                      onClick={() => setSelectedDriverKey(row.key)}
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: 0,
                        textAlign: 'left',
                        cursor: 'pointer',
                        fontWeight: 750,
                        color: '#1d4ed8',
                        fontSize: '13px'
                      }}
                      title="Click to check this driver's individual today's earnings"
                    >
                      {row.driverName}
                    </button>
                    <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '1px' }}>{row.driverPhone || '—'}</div>
                  </td>
                  <td style={{ padding: '11px 14px' }}>
                    <span style={{ fontWeight: 700, color: '#0f172a', background: '#f1f5f9', padding: '3px 8px', borderRadius: '6px', fontSize: '11.5px', fontFamily: 'monospace' }}>
                      {row.vehicleRegistration || '—'}
                    </span>
                  </td>
                  <td style={{ padding: '11px 14px', color: '#475569' }}>
                    {row.leaseNumber ? (
                      <div>
                        <span
                          style={{
                            display: 'inline-block',
                            padding: '3px 10px',
                            borderRadius: '999px',
                            fontSize: '11.5px',
                            fontWeight: 700,
                            background: '#fef9c3',
                            color: '#854d0e',
                            border: '1px solid #fde047'
                          }}
                        >
                          Lease
                        </span>
                        <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px', fontWeight: 600 }}>
                          {row.leaseNumber}
                        </div>
                      </div>
                    ) : (
                      <span
                        style={{
                          display: 'inline-block',
                          padding: '3px 10px',
                          borderRadius: '999px',
                          fontSize: '11.5px',
                          fontWeight: 700,
                          background: '#f5f3ff',
                          color: '#6d28d9',
                          border: '1px solid #ddd6fe'
                        }}
                      >
                        Rapido Sharing
                      </span>
                    )}
                  </td>
                  <td style={{ padding: '11px 14px', textAlign: 'center' }}>
                    <span style={{ fontWeight: 800, color: '#0f172a' }}>{row.tripCount || 0}</span>
                    {Number(row.totalKm || 0) > 0 && (
                      <div style={{ fontSize: '11px', color: '#64748b' }}>{row.totalKm} km</div>
                    )}
                  </td>
                  <td style={{ padding: '11px 14px', textAlign: 'center', whiteSpace: 'nowrap' }}>
                    {row.loginHoursLabel ? (
                      <span style={{ fontWeight: 800, color: '#0369a1' }}>{row.loginHoursLabel}</span>
                    ) : (
                      <span style={{ color: '#94a3b8' }}>—</span>
                    )}
                  </td>
                  <td style={{ padding: '11px 14px', textAlign: 'right', fontWeight: 700, color: '#0f172a' }}>
                    {formatInr(row.grossEarnings)}
                  </td>
                  <td style={{ padding: '11px 14px', textAlign: 'right', color: row.billable ? '#16a34a' : '#94a3b8', fontWeight: 750 }}>
                    {row.billable ? (
                      <>
                        <div>{formatInr(row.driverShare)}</div>
                        <div style={{ fontSize: '10.5px', color: '#64748b', fontWeight: 600 }}>{row.driverSharePercent ?? 20}%</div>
                      </>
                    ) : (
                      <div style={{ fontSize: '11.5px', fontWeight: 600 }}>Not Billed</div>
                    )}
                  </td>
                  <td style={{ padding: '11px 14px', textAlign: 'right', color: row.billable ? '#7c3aed' : '#94a3b8', fontWeight: 800 }}>
                    {row.billable ? (
                      <>
                        <div>{formatInr(row.sikharShare)}</div>
                        <div style={{ fontSize: '10.5px', color: '#64748b', fontWeight: 600 }}>
                          {row.sikharSharePercent ?? 80}%{row.appliedSlab?.label ? ` · ${row.appliedSlab.label}` : ''}
                        </div>
                      </>
                    ) : (
                      <>
                        <div>₹0</div>
                        <div style={{ fontSize: '10.5px', color: '#94a3b8', fontWeight: 600 }}>No Active Lease</div>
                      </>
                    )}
                  </td>
                  <td style={{ padding: '11px 14px' }}>
                    {hasInv ? (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: '3px 8px',
                          borderRadius: '999px',
                          fontSize: '11px',
                          fontWeight: 700,
                          background: isPaid ? '#dcfce7' : '#fef3c7',
                          color: isPaid ? '#15803d' : '#b45309'
                        }}
                      >
                        <CheckCircle2 size={12} />
                        <span>{row.existingInvoice.invoiceNumber} • {row.existingInvoice.status}</span>
                      </span>
                    ) : (
                      <span
                        style={{
                          padding: '3px 8px',
                          borderRadius: '999px',
                          fontSize: '11px',
                          fontWeight: 650,
                          background: canGenerate ? '#eff6ff' : '#f1f5f9',
                          color: canGenerate ? '#1d4ed8' : '#64748b'
                        }}
                      >
                        {canGenerate ? 'Ready to Bill' : Number(row.sikharShare || 0) > 0 ? 'No Lease - Not Billed' : 'No Billable Trips'}
                      </span>
                    )}
                  </td>
                  <td style={{ padding: '11px 14px', textAlign: 'right' }}>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <button
                        type="button"
                        onClick={() => setSelectedDriverKey(row.key)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: '5px 9px',
                          borderRadius: '6px',
                          border: '1px solid #cbd5e1',
                          background: '#f8fafc',
                          color: '#334155',
                          fontSize: '11.5px',
                          fontWeight: 650,
                          cursor: 'pointer'
                        }}
                      >
                        <Eye size={12} />
                        <span>Today Trips ({row.tripCount || 0})</span>
                      </button>

                      {hasInv ? (
                        <button
                          type="button"
                          onClick={() => onNavigate && onNavigate('invoices')}
                          style={{
                            padding: '5px 10px',
                            borderRadius: '6px',
                            border: '1px solid #bfdbfe',
                            background: '#eff6ff',
                            color: '#1d4ed8',
                            fontSize: '11.5px',
                            fontWeight: 700,
                            cursor: 'pointer'
                          }}
                        >
                          View Invoice
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={!canGenerate || generatingKey === row.key}
                          onClick={() => handleGenerateOne(row)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '5px 10px',
                            borderRadius: '6px',
                            border: 'none',
                            background: canGenerate ? '#2563eb' : '#e2e8f0',
                            color: canGenerate ? '#ffffff' : '#94a3b8',
                            fontSize: '11.5px',
                            fontWeight: 700,
                            cursor: canGenerate ? 'pointer' : 'not-allowed'
                          }}
                        >
                          <FilePlus2 size={12} />
                          <span>{generatingKey === row.key ? 'Generating...' : 'Generate Invoice'}</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Individual Driver Total Today's Earnings Breakdown Modal */}
      {inspectedDriver && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.65)',
            backdropFilter: 'blur(3px)',
            display: 'grid',
            placeItems: 'center',
            zIndex: 2000,
            padding: '20px'
          }}
          onClick={() => setSelectedDriverKey('')}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: '16px',
              maxWidth: '760px',
              width: '100%',
              maxHeight: '88vh',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 24px 48px rgba(15, 23, 42, 0.28)',
              border: '1px solid #cbd5e1'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div style={{ padding: '16px 20px', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#f8fafc' }}>
              <div>
                <div style={{ fontSize: '11px', fontWeight: 750, color: '#6d28d9', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Individual Driver Earnings Breakdown · {selectedDate}
                </div>
                <h2 style={{ margin: '2px 0 0', fontSize: '18px', fontWeight: 850, color: '#0f172a' }}>
                  {inspectedDriver.driverName} ({inspectedDriver.driverPhone || 'No Phone'})
                </h2>
                <div style={{ fontSize: '12px', color: '#475569', marginTop: '2px' }}>
                  Vehicle: <strong>{inspectedDriver.vehicleRegistration || '—'}</strong> · {inspectedDriver.leaseNumber ? `Lease ${inspectedDriver.leaseNumber}` : 'Rapido Sharing'} ({inspectedDriver.driverSharePercent}/{inspectedDriver.sikharSharePercent})
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDriverKey('')}
                style={{
                  width: '32px',
                  height: '32px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: '#475569',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer'
                }}
              >
                <X size={16} />
              </button>
            </div>

            {/* Modal Body */}
            <div style={{ padding: '18px 20px', overflowY: 'auto' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(125px, 1fr))', gap: '10px', marginBottom: '16px' }}>
                <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '10px 12px' }}>
                  <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Total Trips</div>
                  <div style={{ fontSize: '19px', fontWeight: 850, color: '#0f172a', marginTop: '3px' }}>{inspectedDriver.tripCount || 0}</div>
                  <div style={{ fontSize: '11px', color: '#64748b' }}>{inspectedDriver.totalKm || 0} km covered</div>
                </div>
                <div style={{ background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: '10px', padding: '10px 12px' }}>
                  <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#0369a1', textTransform: 'uppercase' }}>Login Hours</div>
                  <div style={{ fontSize: '19px', fontWeight: 850, color: '#0c4a6e', marginTop: '3px' }}>{inspectedDriver.loginHoursLabel || '—'}</div>
                  <div style={{ fontSize: '11px', color: '#0369a1' }}>
                    {inspectedDriver.loginHoursLabel ? 'Reported by Rapido API' : 'Not sent by API yet'}
                  </div>
                </div>
                <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '10px', padding: '10px 12px' }}>
                  <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#1d4ed8', textTransform: 'uppercase' }}>Total Today Gross</div>
                  <div style={{ fontSize: '19px', fontWeight: 850, color: '#1e3a8a', marginTop: '3px' }}>{formatInr(inspectedDriver.grossEarnings)}</div>
                  <div style={{ fontSize: '11px', color: '#1e40af' }}>Net: {formatInr(inspectedDriver.netEarnings)}</div>
                </div>
                <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '10px', padding: '10px 12px' }}>
                  <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#15803d', textTransform: 'uppercase' }}>Driver ({inspectedDriver.driverSharePercent}%)</div>
                  <div style={{ fontSize: '19px', fontWeight: 850, color: '#14532d', marginTop: '3px' }}>{formatInr(inspectedDriver.driverShare)}</div>
                  <div style={{ fontSize: '11px', color: '#166534' }}>Driver earning</div>
                </div>
                <div style={{ background: '#f5f3ff', border: '1px solid #ddd6fe', borderRadius: '10px', padding: '10px 12px' }}>
                  <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#6d28d9', textTransform: 'uppercase' }}>Sikhar ({inspectedDriver.sikharSharePercent}%)</div>
                  <div style={{ fontSize: '19px', fontWeight: 850, color: '#4c1d95', marginTop: '3px' }}>{formatInr(inspectedDriver.sikharShare)}</div>
                  <div style={{ fontSize: '11px', color: '#5b21b6' }}>Billable share</div>
                </div>
              </div>

              <div style={{ fontSize: '12.5px', fontWeight: 750, color: '#0f172a', marginBottom: '8px' }}>
                Completed Trips on {selectedDate} ({inspectedDriver.trips?.length || 0})
              </div>

              {inspectedDriver.trips && inspectedDriver.trips.length > 0 ? (
                <div style={{ border: '1px solid #e2e8f0', borderRadius: '10px', overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                    <thead>
                      <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', textAlign: 'left', color: '#475569' }}>
                        <th style={{ padding: '8px 10px' }}>Time</th>
                        <th style={{ padding: '8px 10px' }}>Order / Trip ID</th>
                        <th style={{ padding: '8px 10px', textAlign: 'right' }}>Distance</th>
                        <th style={{ padding: '8px 10px', textAlign: 'right' }}>Gross Fare</th>
                        <th style={{ padding: '8px 10px', textAlign: 'right' }}>Driver Share</th>
                        <th style={{ padding: '8px 10px', textAlign: 'right' }}>Sikhar Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {inspectedDriver.trips.map((t, idx) => (
                        <tr key={`${t.id}-${idx}`} style={{ borderBottom: '1px solid #f1f5f9' }}>
                          <td style={{ padding: '8px 10px', color: '#475569' }}>{formatTime(t.createdAt)}</td>
                          <td style={{ padding: '8px 10px', fontFamily: 'monospace', fontWeight: 650, color: '#0f172a' }}>{t.orderId}</td>
                          <td style={{ padding: '8px 10px', textAlign: 'right', color: '#475569' }}>{t.distanceKm} km</td>
                          <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 700 }}>{formatInr(t.grossFare)}</td>
                          <td style={{ padding: '8px 10px', textAlign: 'right', color: '#16a34a', fontWeight: 700 }}>{formatInr(t.driverShare)}</td>
                          <td style={{ padding: '8px 10px', textAlign: 'right', color: '#7c3aed', fontWeight: 750 }}>{formatInr(t.sikharShare)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div style={{ padding: '20px', textAlign: 'center', color: '#64748b', background: '#f8fafc', borderRadius: '10px', border: '1px dashed #cbd5e1', fontSize: '12.5px' }}>
                  No completed Rapido trips recorded for this driver on {selectedDate}.
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div style={{ padding: '12px 20px', borderTop: '1px solid #e2e8f0', background: '#f8fafc', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontSize: '12px', color: '#475569' }}>
                {inspectedDriver.existingInvoice
                  ? `Invoice ${inspectedDriver.existingInvoice.invoiceNumber} (${inspectedDriver.existingInvoice.status})`
                  : isReadyToBill(inspectedDriver)
                    ? `Ready to generate invoice for ${formatInr(inspectedDriver.sikharShare)}`
                    : Number(inspectedDriver.sikharShare || 0) > 0
                    ? 'No revenue-share lease on this date, so these trips are not billed'
                    : 'No billable amount for this date'}
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  onClick={() => setSelectedDriverKey('')}
                  style={{
                    padding: '7px 14px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    background: '#ffffff',
                    color: '#334155',
                    fontSize: '12.5px',
                    fontWeight: 650,
                    cursor: 'pointer'
                  }}
                >
                  Close
                </button>
                {isReadyToBill(inspectedDriver) && (
                  <button
                    type="button"
                    disabled={generatingKey === inspectedDriver.key}
                    onClick={() => handleGenerateOne(inspectedDriver)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '7px 14px',
                      borderRadius: '8px',
                      border: 'none',
                      background: '#2563eb',
                      color: '#ffffff',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    <FilePlus2 size={14} />
                    <span>{generatingKey === inspectedDriver.key ? 'Generating...' : `Generate Invoice (${formatInr(inspectedDriver.sikharShare)})`}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
