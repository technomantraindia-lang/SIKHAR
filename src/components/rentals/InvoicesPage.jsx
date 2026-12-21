import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Receipt,
  Plus,
  RefreshCw,
  Search,
  CheckCircle2,
  Clock,
  CreditCard,
  Eye,
  Download,
  AlertTriangle,
  FileText,
  X,
  Calendar,
  Filter,
  Phone,
  ChevronRight,
  ArrowLeft,
  ChevronDown,
  Zap,
  RotateCcw,
} from '../common/Icons';
import {
  fetchInvoicesApi,
  payInvoiceWalletApi,
  payInvoiceDirectApi,
  waiveInvoiceApi,
} from '../../services/api';
import AdminOptionSelect from '../common/AdminOptionSelect';
import { getInvoiceChargeInfo } from '../../utils/invoiceChargeLabel';

function getTodayIso() {
  const now = new Date();
  const ist = new Date(now.getTime() + 330 * 60000);
  return ist.toISOString().slice(0, 10);
}

function addDaysIso(iso, delta) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

function toIsoDateOnly(raw) {
  if (!raw) return '';
  const str = String(raw).trim();
  const iso = str.match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return '';
  return new Date(parsed.getTime() + 330 * 60000).toISOString().slice(0, 10);
}

function formatTableDate(raw) {
  const iso = toIsoDateOnly(raw);
  if (!iso) return raw || '—';
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = String(dt.getUTCDate()).padStart(2, '0');
  const mon = dt.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' });
  const yr = dt.getUTCFullYear();
  return `${day} ${mon} ${yr}`;
}

function formatInr(amount, decimals = 2) {
  const num = Number(amount || 0);
  if (!Number.isFinite(num)) return '₹0.00';
  return `₹${num.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

function isSecurityDepositInvoice(inv) {
  return (
    String(inv?.source || '').toLowerCase() === 'escrow-deposit' ||
    /security deposit/i.test(String(inv?.notes || ''))
  );
}

function getBalanceDue(inv) {
  if (inv.status === 'Paid' || inv.status === 'Waived') return 0;
  if (inv.balanceDue !== undefined && inv.balanceDue !== null) {
    return Math.max(0, Number(inv.balanceDue) || 0);
  }
  return Math.max(0, (Number(inv.totalAmount) || 0) - (Number(inv.amountPaid) || 0));
}

function isOverdueGt7Days(inv, todayIso) {
  if (inv.status === 'Paid' || inv.status === 'Waived') return false;
  if (getBalanceDue(inv) <= 0) return false;
  const dueIso = toIsoDateOnly(inv.dueDate || inv.invoiceDate);
  if (!dueIso) return false;
  const diffDays = Math.floor((new Date(`${todayIso}T00:00:00Z`) - new Date(`${dueIso}T00:00:00Z`)) / 86400000);
  return diffDays > 7;
}

export default function InvoicesPage({ onNavigate }) {
  const [loading, setLoading] = useState(true);
  const [allInvoices, setAllInvoices] = useState([]);
  const [toastMessage, setToastMessage] = useState(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // Filters & Navigation
  const [invoiceSection, setInvoiceSection] = useState('rental'); // 'rental' | 'deposit'
  const [statusTab, setStatusTab] = useState('all'); // 'all' | 'pending' | 'paid' | 'overdue'
  const [searchQuery, setSearchQuery] = useState('');
  const [datePreset, setDatePreset] = useState('all'); // 'all' | 'today' | '7d' | 'mtd' | 'custom'
  const [customStart, setCustomStart] = useState(() => `${getTodayIso().slice(0, 7)}-01`);
  const [customEnd, setCustomEnd] = useState(getTodayIso);
  const [showDateMenu, setShowDateMenu] = useState(false);

  const [showFiltersPanel, setShowFiltersPanel] = useState(false);
  const [chargeTypeFilter, setChargeTypeFilter] = useState('all'); // 'all' | 'rapido' | 'fixed' | 'other'
  const [paymentMethodFilter, setPaymentMethodFilter] = useState('all');

  // Table selection & pagination
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [openMenuId, setOpenMenuId] = useState(null);

  // Manual Collect Modal
  const [collectModal, setCollectModal] = useState(null);
  const [paymentMethod, setPaymentMethod] = useState('UPI');
  const [paymentRef, setPaymentRef] = useState('');
  const [collectAmount, setCollectAmount] = useState('');
  const [isPaying, setIsPaying] = useState(false);

  const dateMenuRef = useRef(null);
  const todayIso = useMemo(() => getTodayIso(), []);

  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (dateMenuRef.current && !dateMenuRef.current.contains(e.target)) {
        setShowDateMenu(false);
      }
      if (!e.target.closest?.('[data-action-menu-root]')) {
        setOpenMenuId(null);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3800);
  };

  const loadData = useCallback(() => {
    setLoading(true);
    setRefreshTick((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const invRes = await fetchInvoicesApi('all', '');
        if (!cancelled && invRes) {
          setAllInvoices(Array.isArray(invRes.invoices) ? invRes.invoices : []);
        }
      } catch (err) {
        console.error('Failed to load invoices:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshTick]);

  // Date window bounds
  const activeDateRange = useMemo(() => {
    if (datePreset === 'today') return { start: todayIso, end: todayIso };
    if (datePreset === '7d') return { start: addDaysIso(todayIso, -6), end: todayIso };
    if (datePreset === 'mtd') return { start: `${todayIso.slice(0, 7)}-01`, end: todayIso };
    if (datePreset === 'custom') {
      const s = customStart || '1900-01-01';
      const e = customEnd || '2999-12-31';
      return s <= e ? { start: s, end: e } : { start: e, end: s };
    }
    return null;
  }, [datePreset, todayIso, customStart, customEnd]);

  const dateMenuLabel = useMemo(() => {
    if (datePreset === 'all') return 'All Dates';
    if (datePreset === 'today') return formatTableDate(todayIso);
    if (datePreset === '7d') return `${formatTableDate(addDaysIso(todayIso, -6))} – ${formatTableDate(todayIso)}`;
    if (datePreset === 'mtd') return `${formatTableDate(`${todayIso.slice(0, 7)}-01`)} – ${formatTableDate(todayIso)}`;
    return `${formatTableDate(customStart)} – ${formatTableDate(customEnd)}`;
  }, [datePreset, todayIso, customStart, customEnd]);

  const sectionCounts = useMemo(() => {
    let rental = 0;
    let deposit = 0;
    for (const inv of allInvoices) {
      if (isSecurityDepositInvoice(inv)) deposit += 1;
      else rental += 1;
    }
    return { rental, deposit };
  }, [allInvoices]);

  // Invoices after top section, date, search, charge-type, and payment-method filters (used for accurate tab counts + KPIs)
  const baseFilteredInvoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allInvoices.filter((inv) => {
      const isDeposit = isSecurityDepositInvoice(inv);
      if (invoiceSection === 'deposit' && !isDeposit) return false;
      if (invoiceSection === 'rental' && isDeposit) return false;

      if (activeDateRange) {
        const dIso = toIsoDateOnly(inv.invoiceDate || inv.startDate);
        if (!dIso || dIso < activeDateRange.start || dIso > activeDateRange.end) return false;
      }
      if (invoiceSection === 'rental' && chargeTypeFilter !== 'all') {
        const isRapido = inv.source === 'rapido-sharing';
        const isFixed = !isRapido && (String(inv.notes || '').toLowerCase().includes('fixed') || String(inv.notes || '').toLowerCase().includes('daily rental') || Boolean(inv.leaseId));
        if (chargeTypeFilter === 'rapido' && !isRapido) return false;
        if (chargeTypeFilter === 'fixed' && !isFixed) return false;
      }
      if (paymentMethodFilter !== 'all') {
        const pm = String(inv.paymentMethod || '').toLowerCase();
        if (paymentMethodFilter === 'unpaid' && pm) return false;
        if (paymentMethodFilter !== 'unpaid' && !pm.includes(paymentMethodFilter)) return false;
      }
      if (!q) return true;
      const haystack = [
        inv.invoiceNumber,
        inv.leaseNumber,
        inv.leaseId,
        inv.customerName,
        inv.driverName,
        inv.driverPhone,
        inv.customerPhone,
        inv.vehicleRegistration,
        inv.vehicleModel,
        inv.notes,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [allInvoices, invoiceSection, activeDateRange, chargeTypeFilter, paymentMethodFilter, searchQuery]);

  // KPIs & Tab Counts (computed over baseFilteredInvoices so cards match current date/search scope dynamically)
  const stats = useMemo(() => {
    let totalBilled = 0;
    let totalCollected = 0;
    let totalPending = 0;
    let paidCount = 0;
    let pendingCount = 0;
    let overdue7Count = 0;
    let overdue7Amount = 0;
    let gstTotal = 0;

    for (const inv of baseFilteredInvoices) {
      const total = Number(inv.totalAmount || 0);
      const paid = Number(inv.amountPaid || 0);
      const bal = getBalanceDue(inv);
      const gst = inv.source === 'rapido-sharing'
        ? 0
        : (inv.gstAmount !== undefined && inv.gstAmount !== null
          ? Number(inv.gstAmount)
          : Math.round(((total * 5) / 105) * 100) / 100);

      totalBilled += total;
      gstTotal += gst;

      if (inv.status === 'Paid') {
        paidCount += 1;
        totalCollected += paid > 0 ? paid : total;
      } else if (inv.status !== 'Waived') {
        pendingCount += 1;
        totalCollected += paid;
        totalPending += bal;
        if (isOverdueGt7Days(inv, todayIso)) {
          overdue7Count += 1;
          overdue7Amount += bal;
        }
      }
    }

    return {
      totalCount: baseFilteredInvoices.length,
      totalBilled: Math.round(totalBilled * 100) / 100,
      totalCollected: Math.round(totalCollected * 100) / 100,
      totalPending: Math.round(totalPending * 100) / 100,
      paidCount,
      pendingCount,
      overdue7Count,
      overdue7Amount: Math.round(overdue7Amount * 100) / 100,
      gstTotal: Math.round(gstTotal * 100) / 100,
    };
  }, [baseFilteredInvoices, todayIso]);

  // Tab filter + default newest-first order
  const filteredAndSorted = useMemo(() => {
    const tabFiltered = baseFilteredInvoices.filter((inv) => {
      if (statusTab === 'pending') return inv.status !== 'Paid' && inv.status !== 'Waived';
      if (statusTab === 'paid') return inv.status === 'Paid';
      if (statusTab === 'overdue') return isOverdueGt7Days(inv, todayIso);
      return true;
    });

    return [...tabFiltered].sort((a, b) => {
      const da = toIsoDateOnly(a.invoiceDate || a.startDate);
      const db = toIsoDateOnly(b.invoiceDate || b.startDate);
      if (da !== db) return db.localeCompare(da);
      return String(b.invoiceNumber || '').localeCompare(String(a.invoiceNumber || ''));
    });
  }, [baseFilteredInvoices, statusTab, todayIso]);

  // Pagination
  const totalRows = filteredAndSorted.length;
  const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const pageStartIdx = (safePage - 1) * pageSize;
  const pageRows = useMemo(
    () => filteredAndSorted.slice(pageStartIdx, pageStartIdx + pageSize),
    [filteredAndSorted, pageStartIdx, pageSize],
  );

  const pageRangeItems = useMemo(() => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const items = [1];
    if (safePage > 3) items.push('left-ellipsis');
    const start = Math.max(2, safePage - 1);
    const end = Math.min(totalPages - 1, safePage + 1);
    for (let p = start; p <= end; p += 1) items.push(p);
    if (safePage < totalPages - 2) items.push('right-ellipsis');
    items.push(totalPages);
    return items;
  }, [totalPages, safePage]);

  const toggleSelectAllOnPage = (checked) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      pageRows.forEach((inv) => {
        if (checked) next.add(inv.id);
        else next.delete(inv.id);
      });
      return next;
    });
  };

  const toggleSelectRow = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allOnPageSelected = pageRows.length > 0 && pageRows.every((r) => selectedIds.has(r.id));

  // CSV Export (exports selected rows if any, otherwise all filtered rows)
  const handleExportCsv = () => {
    const sourceRows = selectedIds.size > 0
      ? filteredAndSorted.filter((r) => selectedIds.has(r.id))
      : filteredAndSorted;

    if (sourceRows.length === 0) {
      showToast('No invoices to export for the current view.');
      return;
    }

    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = [
      'Invoice No',
      'Order / Lease ID',
      'Customer / Driver',
      'Phone',
      'Vehicle Registration',
      'Vehicle Model',
      'Invoice Date',
      'Due Date',
      'Gross Fare (INR)',
      'Payable Amount (INR)',
      'Amount Paid (INR)',
      'Balance Due (INR)',
      'GST (INR)',
      'Invoice Status',
      'Payment Status',
      'Payment Method',
      'Source',
    ];
    const csvLines = [
      headers.map(esc).join(','),
      ...sourceRows.map((inv) => {
        const bal = getBalanceDue(inv);
        const isPartial = inv.status === 'Partially Paid' || (Number(inv.amountPaid || 0) > 0 && bal > 0);
        const payStat = inv.status === 'Paid' ? 'Paid' : inv.status === 'Waived' ? 'Waived' : isPartial ? 'Partial' : 'Pending';
        return [
          inv.invoiceNumber,
          inv.leaseNumber || inv.leaseId || '',
          inv.customerName || inv.driverName || '',
          inv.driverPhone || inv.customerPhone || '',
          inv.vehicleRegistration || '',
          inv.vehicleModel || '',
          toIsoDateOnly(inv.invoiceDate),
          toIsoDateOnly(inv.dueDate || inv.invoiceDate),
          Number(inv.rapidoMeta?.grossEarnings || inv.totalAmount || 0).toFixed(2),
          Number(inv.totalAmount || 0).toFixed(2),
          Number(inv.amountPaid || 0).toFixed(2),
          bal.toFixed(2),
          Number(inv.source === 'rapido-sharing' ? 0 : (inv.gstAmount ?? 0)).toFixed(2),
          inv.status === 'Waived' ? 'Waived' : 'Invoiced',
          payStat,
          inv.paymentMethod || '',
          inv.source || 'rental',
        ]
          .map(esc)
          .join(',');
      }),
    ];

    const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `sikhar-rental-invoices-${getTodayIso()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast(`Exported ${sourceRows.length} invoices to CSV.`);
  };

  // Pay Invoice from Driver Wallet
  const handlePayFromWallet = async (invoice) => {
    setOpenMenuId(null);
    try {
      setIsPaying(true);
      const res = await payInvoiceWalletApi(invoice.id);
      showToast(res.message || 'Invoice paid from driver wallet!');
      loadData();
    } catch (err) {
      alert(err.message || 'Failed to pay invoice from wallet.');
    } finally {
      setIsPaying(false);
    }
  };

  // Open Collect Modal
  const handleOpenCollect = (invoice) => {
    setOpenMenuId(null);
    setCollectModal(invoice);
    const due = getBalanceDue(invoice);
    setCollectAmount(String(due));
    setPaymentRef(`UTR-${Date.now().toString().slice(-6)}`);
    setPaymentMethod('UPI');
  };

  // Collect via UPI / Cash (Full or Partial)
  const handleDirectPayment = async (e) => {
    e.preventDefault();
    if (!collectModal) return;
    const due = getBalanceDue(collectModal);
    const numericAmount = parseFloat(collectAmount);
    if (!numericAmount || numericAmount <= 0) {
      alert('Please enter a valid collection amount greater than ₹0.');
      return;
    }
    if (numericAmount > due) {
      alert(`Collection amount (₹${numericAmount.toLocaleString('en-IN')}) cannot exceed the outstanding balance due of ₹${due.toLocaleString('en-IN')}.`);
      return;
    }

    try {
      setIsPaying(true);
      const ref = paymentRef || `${paymentMethod}-${Date.now().toString().slice(-6)}`;
      const res = await payInvoiceDirectApi(collectModal.id, paymentMethod, ref, numericAmount);
      showToast(res.message || 'Payment successfully recorded!');
      setCollectModal(null);
      setPaymentRef('');
      setCollectAmount('');
      loadData();
    } catch (err) {
      alert(err.message || 'Failed to record payment.');
    } finally {
      setIsPaying(false);
    }
  };

  // Waive Invoice
  const handleWaiveInvoice = async (invoice) => {
    setOpenMenuId(null);
    const reason = prompt(`Waive invoice ${invoice.invoiceNumber}? Enter reason:`, 'Administrative concession / vehicle downtime waiver');
    if (!reason) return;
    try {
      const res = await waiveInvoiceApi(invoice.id, reason);
      showToast(res.message || 'Invoice waived.');
      loadData();
    } catch (err) {
      alert(err.message || 'Failed to waive invoice.');
    }
  };

  return (
    <div
      style={{
        padding: '20px 26px 36px',
        maxWidth: '1540px',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
      }}
    >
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

      {/* 1. Header Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '14px',
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: '23px', fontWeight: 700, color: '#0f172a', letterSpacing: '-0.02em' }}>
            Rental Invoices
          </h1>
          <p style={{ margin: '3px 0 0', fontSize: '13.5px', color: '#64748b' }}>
            Create, track and manage rental invoices for fleet vehicles.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => onNavigate && onNavigate('rapido-sharing')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
              padding: '9px 15px',
              borderRadius: '10px',
              border: '1px solid #ddd6fe',
              background: '#f5f3ff',
              color: '#6d28d9',
              fontSize: '13px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <Zap size={14} />
            <span>Rapido Sharing Data</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate && onNavigate('generate-invoice')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
              padding: '9px 16px',
              borderRadius: '10px',
              border: '1px solid #1d4ed8',
              background: '#1d4ed8',
              color: '#ffffff',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
              boxShadow: '0 1px 2px rgba(29, 78, 216, 0.25)',
            }}
          >
            <Plus size={15} />
            <span>Generate Invoice</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
              padding: '9px 15px',
              borderRadius: '10px',
              border: '1px solid #cbd5e1',
              background: '#ffffff',
              color: '#0f172a',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <Download size={14} color="#475569" />
            <span>Export</span>
          </button>
        </div>
      </div>

      {/* Compact Section Switcher: Lease & Rapido Invoices vs Security Deposits */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            background: '#e2e8f0',
            padding: '4px',
            borderRadius: '11px',
            gap: '4px',
          }}
        >
          {[
            { id: 'rental', label: 'Lease & Rapido Invoices', count: sectionCounts.rental },
            { id: 'deposit', label: 'Security Deposits', count: sectionCounts.deposit },
          ].map((sec) => {
            const active = invoiceSection === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => {
                  setInvoiceSection(sec.id);
                  setChargeTypeFilter('all');
                  setStatusTab('all');
                  setSelectedIds(new Set());
                  setCurrentPage(1);
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  padding: '7px 14px',
                  borderRadius: '8px',
                  border: 'none',
                  background: active ? '#ffffff' : 'transparent',
                  color: active ? '#0f172a' : '#475569',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  boxShadow: active ? '0 1px 4px rgba(15, 23, 42, 0.08)' : 'none',
                }}
              >
                <span>{sec.label}</span>
                <span
                  style={{
                    fontSize: '11px',
                    padding: '1px 7px',
                    borderRadius: '999px',
                    background: active ? '#dbeafe' : '#cbd5e1',
                    color: active ? '#1d4ed8' : '#334155',
                    fontWeight: 750,
                  }}
                >
                  {sec.count}
                </span>
              </button>
            );
          })}
        </div>
        <span style={{ fontSize: '12px', color: '#64748b' }}>
          {invoiceSection === 'rental'
            ? 'Showing only Daily Lease & Rapido Sharing invoices'
            : 'Showing only Security Deposit records'}
        </span>
      </div>

      {/* 2. 5 Colored Summary KPI Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(215px, 1fr))',
          gap: '12px',
        }}
      >
        {/* Card 1: Total Invoiced (Blue) */}
        <div
          style={{
            background: 'linear-gradient(135deg, #f8fbff 0%, #eff6ff 100%)',
            border: '1px solid #bfdbfe',
            borderRadius: '12px',
            padding: '14px 16px',
            display: 'flex',
            alignItems: 'center',
            gap: '14px',
          }}
        >
          <div
            style={{
              width: '40px',
              height: '40px',
              borderRadius: '999px',
              background: '#dbeafe',
              color: '#2563eb',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Receipt size={18} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '12.5px', fontWeight: 600, color: '#334155' }}>Total Invoiced</div>
            <div style={{ fontSize: '21px', fontWeight: 700, color: '#0f172a', marginTop: '2px', fontVariantNumeric: 'tabular-nums' }}>
              {formatInr(stats.totalBilled)}
            </div>
            <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
              {stats.totalCount} {invoiceSection === 'deposit' ? 'security deposits' : 'rental invoices'}
            </div>
          </div>
        </div>

        {/* Card 2: Collections Realized (Green) */}
        <div
          style={{
            background: 'linear-gradient(135deg, #f6fef9 0%, #ecfdf5 100%)',
            border: '1px solid #a7f3d0',
            borderRadius: '12px',
            padding: '14px 16px',
            display: 'flex',
            alignItems: 'center',
            gap: '14px',
          }}
        >
          <div
            style={{
              width: '40px',
              height: '40px',
              borderRadius: '999px',
              background: '#d1fae5',
              color: '#059669',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <CheckCircle2 size={18} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '12.5px', fontWeight: 600, color: '#334155' }}>Collections Realized</div>
            <div style={{ fontSize: '21px', fontWeight: 700, color: '#0f172a', marginTop: '2px', fontVariantNumeric: 'tabular-nums' }}>
              {formatInr(stats.totalCollected)}
            </div>
            <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
              {stats.paidCount} invoices paid
            </div>
          </div>
        </div>

        {/* Card 3: Outstanding Dues (Amber / Peach) */}
        <div
          style={{
            background: 'linear-gradient(135deg, #fffcf7 0%, #fff7ed 100%)',
            border: '1px solid #fed7aa',
            borderRadius: '12px',
            padding: '14px 16px',
            display: 'flex',
            alignItems: 'center',
            gap: '14px',
          }}
        >
          <div
            style={{
              width: '40px',
              height: '40px',
              borderRadius: '999px',
              background: '#ffedd5',
              color: '#d97706',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Clock size={18} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '12.5px', fontWeight: 600, color: '#334155' }}>Outstanding Dues</div>
            <div style={{ fontSize: '21px', fontWeight: 700, color: '#0f172a', marginTop: '2px', fontVariantNumeric: 'tabular-nums' }}>
              {formatInr(stats.totalPending)}
            </div>
            <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
              {stats.pendingCount} invoices pending
            </div>
          </div>
        </div>

        {/* Card 4: Overdue (> 7 Days) (Purple) */}
        <div
          style={{
            background: 'linear-gradient(135deg, #fcfaff 0%, #f5f3ff 100%)',
            border: '1px solid #ddd6fe',
            borderRadius: '12px',
            padding: '14px 16px',
            display: 'flex',
            alignItems: 'center',
            gap: '14px',
          }}
        >
          <div
            style={{
              width: '40px',
              height: '40px',
              borderRadius: '999px',
              background: '#ede9fe',
              color: '#7c3aed',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Calendar size={18} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '12.5px', fontWeight: 600, color: '#334155' }}>Overdue (&gt; 7 Days)</div>
            <div style={{ fontSize: '21px', fontWeight: 700, color: '#0f172a', marginTop: '2px', fontVariantNumeric: 'tabular-nums' }}>
              {formatInr(stats.overdue7Amount)}
            </div>
            <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
              {stats.overdue7Count} invoices
            </div>
          </div>
        </div>

        {/* Card 5: GST Collected (5%) (Yellow) */}
        <div
          style={{
            background: 'linear-gradient(135deg, #fefdf5 0%, #fefce8 100%)',
            border: '1px solid #fde047',
            borderRadius: '12px',
            padding: '14px 16px',
            display: 'flex',
            alignItems: 'center',
            gap: '14px',
          }}
        >
          <div
            style={{
              width: '40px',
              height: '40px',
              borderRadius: '999px',
              background: '#fef9c3',
              color: '#ca8a04',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '16px',
              fontWeight: 800,
              flexShrink: 0,
            }}
          >
            %
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '12.5px', fontWeight: 600, color: '#334155' }}>GST Collected (5%)</div>
            <div style={{ fontSize: '21px', fontWeight: 700, color: '#0f172a', marginTop: '2px', fontVariantNumeric: 'tabular-nums' }}>
              {formatInr(stats.gstTotal)}
            </div>
            <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
              SAC Code: 996601
            </div>
          </div>
        </div>
      </div>

      {/* 3. Main White Ledger Card: Tabs + Date Range + Search + Table + Pagination */}
      <div
        style={{
          background: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: '14px',
          padding: '16px 18px',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
          boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
        }}
      >
        {/* Filter Tabs & Date / Filters Controls */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
          }}
        >
          {/* Left Tab Pills */}
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              padding: '4px',
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: '11px',
              gap: '4px',
              flexWrap: 'wrap',
            }}
          >
            {[
              { id: 'all', label: `All Invoices (${stats.totalCount})` },
              { id: 'pending', label: `Pending Dues (${stats.pendingCount})` },
              { id: 'paid', label: `Paid & Settled (${stats.paidCount})` },
              { id: 'overdue', label: `Overdue (${stats.overdue7Count})` },
            ].map((tab) => {
              const active = statusTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setStatusTab(tab.id);
                    setCurrentPage(1);
                  }}
                  style={{
                    padding: '7px 14px',
                    borderRadius: '8px',
                    border: 'none',
                    background: active ? '#1d4ed8' : 'transparent',
                    color: active ? '#ffffff' : '#334155',
                    fontSize: '13px',
                    fontWeight: active ? 700 : 600,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Right Date Picker Dropdown + Filters + Sync */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {/* Date Picker Popover */}
            <div ref={dateMenuRef} style={{ position: 'relative' }}>
              <button
                type="button"
                onClick={() => setShowDateMenu((prev) => !prev)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '8px 13px',
                  borderRadius: '9px',
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: '#0f172a',
                  fontSize: '13px',
                  fontWeight: 500,
                  cursor: 'pointer',
                }}
              >
                <Calendar size={14} color="#64748b" />
                <span>{dateMenuLabel}</span>
                <ChevronDown size={14} color="#64748b" />
              </button>

              {showDateMenu && (
                <div
                  style={{
                    position: 'absolute',
                    top: 'calc(100% + 6px)',
                    right: 0,
                    width: '280px',
                    background: '#ffffff',
                    border: '1px solid #e2e8f0',
                    borderRadius: '12px',
                    padding: '10px',
                    boxShadow: '0 10px 25px rgba(15, 23, 42, 0.12)',
                    zIndex: 40,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                  }}
                >
                  {[
                    { id: 'all', label: 'All Dates' },
                    { id: 'today', label: 'Today Only' },
                    { id: '7d', label: 'Last 7 Days' },
                    { id: 'mtd', label: 'Month to Date (MTD)' },
                    { id: 'custom', label: 'Custom Date Range' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setDatePreset(opt.id);
                        setCurrentPage(1);
                        if (opt.id !== 'custom') setShowDateMenu(false);
                      }}
                      style={{
                        textAlign: 'left',
                        padding: '7px 10px',
                        borderRadius: '7px',
                        border: 'none',
                        background: datePreset === opt.id ? '#eff6ff' : 'transparent',
                        color: datePreset === opt.id ? '#1d4ed8' : '#334155',
                        fontSize: '12.5px',
                        fontWeight: datePreset === opt.id ? 700 : 500,
                        cursor: 'pointer',
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}

                  {datePreset === 'custom' && (
                    <div
                      style={{
                        marginTop: '4px',
                        paddingTop: '8px',
                        borderTop: '1px solid #f1f5f9',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                      }}
                    >
                      <label style={{ fontSize: '11px', fontWeight: 600, color: '#64748b' }}>
                        From
                        <input
                          type="date"
                          value={customStart}
                          onChange={(e) => {
                            setCustomStart(e.target.value);
                            setCurrentPage(1);
                          }}
                          style={{
                            width: '100%',
                            marginTop: '2px',
                            padding: '5px 8px',
                            borderRadius: '6px',
                            border: '1px solid #cbd5e1',
                            fontSize: '12px',
                          }}
                        />
                      </label>
                      <label style={{ fontSize: '11px', fontWeight: 600, color: '#64748b' }}>
                        To
                        <input
                          type="date"
                          value={customEnd}
                          onChange={(e) => {
                            setCustomEnd(e.target.value);
                            setCurrentPage(1);
                          }}
                          style={{
                            width: '100%',
                            marginTop: '2px',
                            padding: '5px 8px',
                            borderRadius: '6px',
                            border: '1px solid #cbd5e1',
                            fontSize: '12px',
                          }}
                        />
                      </label>
                    </div>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowFiltersPanel((prev) => !prev)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 13px',
                borderRadius: '9px',
                border: showFiltersPanel || chargeTypeFilter !== 'all' || paymentMethodFilter !== 'all'
                  ? '1px solid #1d4ed8'
                  : '1px solid #cbd5e1',
                background: showFiltersPanel ? '#eff6ff' : '#ffffff',
                color: showFiltersPanel ? '#1d4ed8' : '#0f172a',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <Filter size={14} />
              <span>Filters</span>
            </button>

            <button
              type="button"
              onClick={loadData}
              disabled={loading}
              title="Refresh Invoices"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 11px',
                borderRadius: '9px',
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                color: '#334155',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <RefreshCw size={14} />
            </button>
          </div>
        </div>

        {/* Collapsible Extra Filters Row */}
        {showFiltersPanel && (
          <div
            style={{
              padding: '10px 14px',
              borderRadius: '10px',
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
              flexWrap: 'wrap',
            }}
          >
            {invoiceSection === 'rental' && (
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', fontWeight: 600, color: '#334155' }}>
                Invoice Type:
                <select
                  value={chargeTypeFilter}
                  onChange={(e) => {
                    setChargeTypeFilter(e.target.value);
                    setCurrentPage(1);
                  }}
                  style={{
                    padding: '5px 10px',
                    borderRadius: '7px',
                    border: '1px solid #cbd5e1',
                    background: '#ffffff',
                    fontSize: '12.5px',
                    color: '#0f172a',
                  }}
                >
                  <option value="all">All Rental Types</option>
                  <option value="rapido">Rapido Revenue Share</option>
                  <option value="fixed">Fixed Lease / Daily Rental</option>
                </select>
              </label>
            )}

            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', fontWeight: 600, color: '#334155' }}>
              Payment Mode:
              <select
                value={paymentMethodFilter}
                onChange={(e) => {
                  setPaymentMethodFilter(e.target.value);
                  setCurrentPage(1);
                }}
                style={{
                  padding: '5px 10px',
                  borderRadius: '7px',
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  fontSize: '12.5px',
                  color: '#0f172a',
                }}
              >
                <option value="all">All Modes</option>
                <option value="wallet">Wallet Auto-Debit</option>
                <option value="upi">UPI</option>
                <option value="cash">Cash</option>
                <option value="razorpay">Razorpay</option>
                <option value="unpaid">Unpaid / Pending</option>
              </select>
            </label>

            {(chargeTypeFilter !== 'all' || paymentMethodFilter !== 'all' || datePreset !== 'all' || searchQuery) && (
              <button
                type="button"
                onClick={() => {
                  setChargeTypeFilter('all');
                  setPaymentMethodFilter('all');
                  setDatePreset('all');
                  setSearchQuery('');
                  setCurrentPage(1);
                }}
                style={{
                  marginLeft: 'auto',
                  padding: '5px 10px',
                  borderRadius: '7px',
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: '#dc2626',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Reset All Filters
              </button>
            )}
          </div>
        )}

        {/* Full-Width Search Box */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '10px 14px',
            borderRadius: '10px',
            border: '1px solid #e2e8f0',
            background: '#ffffff',
          }}
        >
          <Search size={16} color="#94a3b8" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
            placeholder="Search by invoice no., customer/driver, vehicle number, order ID..."
            style={{
              border: 'none',
              outline: 'none',
              width: '100%',
              fontSize: '13.5px',
              color: '#0f172a',
              background: 'transparent',
            }}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setCurrentPage(1);
              }}
              style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#94a3b8', padding: 0 }}
            >
              <X size={15} />
            </button>
          )}
        </div>

        {/* Bulk Selection Banner */}
        {selectedIds.size > 0 && (
          <div
            style={{
              padding: '8px 14px',
              borderRadius: '9px',
              background: '#eff6ff',
              border: '1px solid #bfdbfe',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '12.5px',
              color: '#1e40af',
            }}
          >
            <span>
              <strong>{selectedIds.size}</strong> invoice{selectedIds.size === 1 ? '' : 's'} selected
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button
                type="button"
                onClick={handleExportCsv}
                style={{
                  padding: '4px 10px',
                  borderRadius: '6px',
                  border: '1px solid #93c5fd',
                  background: '#ffffff',
                  color: '#1d4ed8',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Export Selected
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                style={{
                  padding: '4px 10px',
                  borderRadius: '6px',
                  border: 'none',
                  background: 'transparent',
                  color: '#475569',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Clear
              </button>
            </div>
          </div>
        )}

        {/* Invoices Table */}
        {loading ? (
          <div className="loading-state-box">
            <RefreshCw size={24} className="spin-icon" color="#1d4ed8" />
            <p>Loading rental invoices...</p>
          </div>
        ) : pageRows.length === 0 ? (
          <div className="no-active-state-box">
            <div className="empty-graphic-circle">
              <Receipt size={36} color="#1d4ed8" />
            </div>
            <h3>No Invoices Found</h3>
            <p>No invoices matched your current search or filter criteria.</p>
          </div>
        ) : (
          <div style={{ overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: '10px' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
              <thead>
                <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', fontSize: '12px', fontWeight: 700 }}>
                  <th style={{ padding: '12px 14px', width: '36px' }}>
                    <input
                      type="checkbox"
                      checked={allOnPageSelected}
                      onChange={(e) => toggleSelectAllOnPage(e.target.checked)}
                      style={{ width: '15px', height: '15px', cursor: 'pointer', accentColor: '#1d4ed8' }}
                    />
                  </th>
                  <th style={{ padding: '12px 12px', whiteSpace: 'nowrap' }}>Invoice No.</th>
                  <th style={{ padding: '12px 12px', whiteSpace: 'nowrap' }}>Customer / Driver</th>
                  <th style={{ padding: '12px 12px', whiteSpace: 'nowrap' }}>Vehicle (Plate)</th>
                  <th style={{ padding: '12px 12px', whiteSpace: 'nowrap' }}>Invoice Date</th>
                  <th style={{ padding: '12px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>Total Amount (₹)</th>
                  <th style={{ padding: '12px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>Payable Balance (₹)</th>
                  <th style={{ padding: '12px 12px', whiteSpace: 'nowrap' }}>Status</th>
                  <th style={{ padding: '12px 12px', whiteSpace: 'nowrap' }}>Payment Status</th>
                  <th style={{ padding: '12px 14px', textAlign: 'center', width: '70px' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((inv) => {
                  const isPaid = inv.status === 'Paid';
                  const isWaived = inv.status === 'Waived';
                  const bal = getBalanceDue(inv);
                  const isPartial = !isPaid && !isWaived && (inv.status === 'Partially Paid' || Number(inv.amountPaid || 0) > 0);
                  const overdue7 = isOverdueGt7Days(inv, todayIso);
                  const info = getInvoiceChargeInfo(inv);
                  const isChecked = selectedIds.has(inv.id);
                  const isMenuOpen = openMenuId === inv.id;

                  return (
                    <tr
                      key={inv.id}
                      style={{
                        borderBottom: '1px solid #f1f5f9',
                        background: isChecked ? '#f8fbff' : '#ffffff',
                      }}
                    >
                      <td style={{ padding: '11px 14px' }}>
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleSelectRow(inv.id)}
                          style={{ width: '15px', height: '15px', cursor: 'pointer', accentColor: '#1d4ed8' }}
                        />
                      </td>

                      {/* Invoice No. + Order/Lease ref + quick charge/login badge */}
                      <td style={{ padding: '11px 12px' }}>
                        <div
                          onClick={() => {
                            localStorage.setItem('sikhar_selected_invoice_id', inv.id);
                            if (onNavigate) onNavigate('invoice-detail');
                          }}
                          style={{
                            color: '#1d4ed8',
                            fontWeight: 700,
                            fontSize: '13px',
                            cursor: 'pointer',
                            fontVariantNumeric: 'tabular-nums',
                          }}
                          title="View full Tax Invoice"
                        >
                          {inv.invoiceNumber}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap', marginTop: '2px' }}>
                          {(inv.leaseNumber || inv.leaseId) && (
                            <span
                              onClick={() => onNavigate && onNavigate('bookings')}
                              style={{ fontSize: '11.5px', color: '#64748b', cursor: 'pointer', fontVariantNumeric: 'tabular-nums' }}
                              title="View Linked Lease"
                            >
                              {inv.leaseNumber || inv.leaseId}
                            </span>
                          )}
                          <span
                            style={{
                              padding: '1px 6px',
                              borderRadius: '999px',
                              fontSize: '10px',
                              fontWeight: 700,
                              background: info.bg,
                              color: info.color,
                            }}
                            title={info.detail}
                          >
                            {info.shortLabel}
                          </span>
                          {inv.source === 'rapido-sharing' && inv.rapidoMeta?.loginHoursLabel && (
                            <span
                              style={{
                                padding: '1px 6px',
                                borderRadius: '999px',
                                fontSize: '10px',
                                fontWeight: 700,
                                background: '#f0f9ff',
                                color: '#0369a1',
                              }}
                              title="Rapido API login hours"
                            >
                              {inv.rapidoMeta.loginHoursLabel}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Customer / Driver */}
                      <td style={{ padding: '11px 12px' }}>
                        <div style={{ fontWeight: 700, color: '#0f172a', fontSize: '13px' }}>
                          {inv.customerName || inv.driverName || '—'}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11.5px', color: '#64748b', marginTop: '2px', fontVariantNumeric: 'tabular-nums' }}>
                          <Phone size={11} color="#94a3b8" />
                          <span>{inv.driverPhone || inv.customerPhone || '—'}</span>
                        </div>
                      </td>

                      {/* Vehicle (Plate) */}
                      <td style={{ padding: '11px 12px' }}>
                        <span
                          style={{
                            display: 'inline-block',
                            padding: '2px 8px',
                            borderRadius: '6px',
                            border: '1px solid #cbd5e1',
                            background: '#f8fafc',
                            color: '#0f172a',
                            fontWeight: 700,
                            fontSize: '11.5px',
                            letterSpacing: '0.02em',
                          }}
                        >
                          {inv.vehicleRegistration || '—'}
                        </span>
                        <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '3px' }}>
                          {inv.vehicleModel || 'Fleet Vehicle'}
                        </div>
                      </td>

                      {/* Invoice Date */}
                      <td style={{ padding: '11px 12px', whiteSpace: 'nowrap', color: '#0f172a', fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}>
                        {formatTableDate(inv.invoiceDate || inv.startDate)}
                      </td>

                      {/* Amount (INR) - Show Total Gross Price on Rapido invoices, divided Payable in Balance/Invoice */}
                      <td style={{ padding: '11px 12px', textAlign: 'right', fontWeight: 700, color: '#0f172a', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                        {inv.source === 'rapido-sharing' && Number(inv.rapidoMeta?.grossEarnings || 0) > 0 ? (
                          <div>
                            <div>{formatInr(inv.rapidoMeta.grossEarnings)}</div>
                            <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600 }}>
                              Gross · Sikhar {inv.rapidoMeta?.sikharSharePercent ?? 80}%: {formatInr(inv.totalAmount)}
                            </div>
                          </div>
                        ) : (
                          formatInr(inv.totalAmount)
                        )}
                      </td>

                      {/* Balance (INR) */}
                      <td style={{ padding: '11px 12px', textAlign: 'right', fontWeight: 700, color: bal > 0 ? '#0f172a' : '#64748b', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                        <div>{formatInr(bal)}</div>
                        {isPartial && Number(inv.amountPaid || 0) > 0 && (
                          <div style={{ fontSize: '11px', color: '#b45309', fontWeight: 600 }}>
                            Paid {formatInr(inv.amountPaid)} · {formatInr(bal)} due
                          </div>
                        )}
                        {bal > 0 && !isPartial && inv.source === 'rapido-sharing' && (
                          <div style={{ fontSize: '11px', color: '#7c3aed', fontWeight: 600 }}>
                            Payable to Sikhar
                          </div>
                        )}
                      </td>

                      {/* Status (Invoiced / Waived) */}
                      <td style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '4px 10px',
                            borderRadius: '7px',
                            border: isWaived ? '1px solid #cbd5e1' : '1px solid #bfdbfe',
                            background: isWaived ? '#f1f5f9' : '#eff6ff',
                            color: isWaived ? '#475569' : '#1d4ed8',
                            fontSize: '12px',
                            fontWeight: 600,
                          }}
                        >
                          <FileText size={12} />
                          <span>{isWaived ? 'Waived' : 'Invoiced'}</span>
                        </span>
                      </td>

                      {/* Payment Status */}
                      <td style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>
                        {isPaid ? (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              padding: '4px 11px',
                              borderRadius: '999px',
                              border: '1px solid #bbf7d0',
                              background: '#f0fdf4',
                              color: '#15803d',
                              fontSize: '12px',
                              fontWeight: 600,
                            }}
                          >
                            <CheckCircle2 size={12} />
                            <span>Paid</span>
                          </span>
                        ) : isWaived ? (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              padding: '4px 11px',
                              borderRadius: '999px',
                              border: '1px solid #cbd5e1',
                              background: '#f8fafc',
                              color: '#475569',
                              fontSize: '12px',
                              fontWeight: 600,
                            }}
                          >
                            <span>Waived</span>
                          </span>
                        ) : isPartial ? (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              padding: '4px 11px',
                              borderRadius: '999px',
                              border: '1px solid #fde68a',
                              background: '#fffbeb',
                              color: '#b45309',
                              fontSize: '12px',
                              fontWeight: 600,
                            }}
                          >
                            <Clock size={12} />
                            <span>Partial</span>
                          </span>
                        ) : (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              padding: '4px 11px',
                              borderRadius: '999px',
                              border: '1px solid #fecaca',
                              background: '#fef2f2',
                              color: '#b91c1c',
                              fontSize: '12px',
                              fontWeight: 600,
                            }}
                            title={overdue7 ? 'Overdue > 7 days' : 'Payment pending'}
                          >
                            <AlertTriangle size={12} />
                            <span>{overdue7 ? 'Overdue' : 'Pending'}</span>
                          </span>
                        )}
                      </td>

                      {/* Actions (Clean 3-dot Menu + quick View Invoice) */}
                      <td style={{ padding: '11px 14px', textAlign: 'center', position: 'relative' }} data-action-menu-root="true">
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                          <button
                            type="button"
                            onClick={() => {
                              localStorage.setItem('sikhar_selected_invoice_id', inv.id);
                              if (onNavigate) onNavigate('invoice-detail');
                            }}
                            title="View Full Tax Invoice"
                            style={{
                              width: '28px',
                              height: '28px',
                              borderRadius: '7px',
                              border: '1px solid transparent',
                              background: 'transparent',
                              color: '#475569',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: 'pointer',
                            }}
                          >
                            <Eye size={14} />
                          </button>

                          <button
                            type="button"
                            onClick={() => setOpenMenuId(isMenuOpen ? null : inv.id)}
                            title="More actions"
                            style={{
                              width: '28px',
                              height: '28px',
                              borderRadius: '7px',
                              border: isMenuOpen ? '1px solid #cbd5e1' : '1px solid transparent',
                              background: isMenuOpen ? '#f1f5f9' : 'transparent',
                              color: '#334155',
                              fontSize: '16px',
                              fontWeight: 700,
                              lineHeight: 1,
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: 'pointer',
                            }}
                          >
                            ⋮
                          </button>
                        </div>

                        {isMenuOpen && (
                          <div
                            style={{
                              position: 'absolute',
                              right: '14px',
                              top: 'calc(100% - 4px)',
                              minWidth: '190px',
                              background: '#ffffff',
                              border: '1px solid #e2e8f0',
                              borderRadius: '10px',
                              padding: '6px',
                              boxShadow: '0 10px 25px rgba(15, 23, 42, 0.14)',
                              zIndex: 50,
                              textAlign: 'left',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '2px',
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                localStorage.setItem('sikhar_selected_invoice_id', inv.id);
                                if (onNavigate) onNavigate('invoice-detail');
                              }}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                                padding: '8px 10px',
                                borderRadius: '7px',
                                border: 'none',
                                background: 'transparent',
                                color: '#0f172a',
                                fontSize: '12.5px',
                                fontWeight: 600,
                                cursor: 'pointer',
                              }}
                            >
                              <Eye size={14} color="#2563eb" />
                              <span>View Tax Invoice</span>
                            </button>

                            {!isPaid && !isWaived && (
                              <>
                                <button
                                  type="button"
                                  disabled={isPaying}
                                  onClick={() => handlePayFromWallet(inv)}
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '8px',
                                    padding: '8px 10px',
                                    borderRadius: '7px',
                                    border: 'none',
                                    background: 'transparent',
                                    color: '#059669',
                                    fontSize: '12.5px',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                  }}
                                >
                                  <CreditCard size={14} />
                                  <span>Pay from Wallet</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleOpenCollect(inv)}
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '8px',
                                    padding: '8px 10px',
                                    borderRadius: '7px',
                                    border: 'none',
                                    background: 'transparent',
                                    color: '#1d4ed8',
                                    fontSize: '12.5px',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                  }}
                                >
                                  <CheckCircle2 size={14} />
                                  <span>Collect (UPI / Cash)</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleWaiveInvoice(inv)}
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '8px',
                                    padding: '8px 10px',
                                    borderRadius: '7px',
                                    border: 'none',
                                    background: 'transparent',
                                    color: '#b45309',
                                    fontSize: '12.5px',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                  }}
                                >
                                  <RotateCcw size={14} />
                                  <span>Waive / Credit Note</span>
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* 4. Footer Pagination Bar */}
        {!loading && totalRows > 0 && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '12px',
              paddingTop: '4px',
            }}
          >
            <div style={{ fontSize: '13px', color: '#475569', fontVariantNumeric: 'tabular-nums' }}>
              Showing <strong>{pageStartIdx + 1}–{Math.min(pageStartIdx + pageSize, totalRows)}</strong> of{' '}
              <strong>{totalRows.toLocaleString('en-IN')}</strong> invoices
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setCurrentPage(1);
                }}
                style={{
                  padding: '6px 10px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  fontSize: '12.5px',
                  color: '#0f172a',
                  fontWeight: 500,
                }}
              >
                <option value={10}>10 / page</option>
                <option value={25}>25 / page</option>
                <option value={50}>50 / page</option>
                <option value={100}>100 / page</option>
              </select>

              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                    background: '#ffffff',
                    color: safePage <= 1 ? '#cbd5e1' : '#334155',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: safePage <= 1 ? 'not-allowed' : 'pointer',
                  }}
                >
                  <ArrowLeft size={14} />
                </button>

                {pageRangeItems.map((item) => {
                  if (typeof item === 'string') {
                    return (
                      <span key={item} style={{ padding: '0 6px', color: '#94a3b8', fontSize: '13px' }}>
                        …
                      </span>
                    );
                  }
                  const active = item === safePage;
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setCurrentPage(item)}
                      style={{
                        minWidth: '32px',
                        height: '32px',
                        padding: '0 8px',
                        borderRadius: '8px',
                        border: active ? '1px solid #1d4ed8' : '1px solid #e2e8f0',
                        background: active ? '#1d4ed8' : '#ffffff',
                        color: active ? '#ffffff' : '#334155',
                        fontSize: '13px',
                        fontWeight: active ? 700 : 500,
                        cursor: 'pointer',
                      }}
                    >
                      {item}
                    </button>
                  );
                })}

                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                    background: '#ffffff',
                    color: safePage >= totalPages ? '#cbd5e1' : '#334155',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: safePage >= totalPages ? 'not-allowed' : 'pointer',
                  }}
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* MODAL: MANUAL COLLECT (UPI / CASH / PARTIAL PAYMENT) */}
      {collectModal && (() => {
        const currentDue = getBalanceDue(collectModal);
        const numericAmount = parseFloat(collectAmount) || 0;
        const remainingAfter = Math.max(0, Math.round((currentDue - numericAmount) * 100) / 100);
        const isInvalidAmount = !numericAmount || numericAmount <= 0 || numericAmount > currentDue;

        return (
          <div className="clean-modal-backdrop">
            <div className="clean-modal-dialog">
              <div className="clean-modal-header">
                <div className="modal-title-wrap">
                  <CreditCard size={18} color="#0284c7" />
                  <h3>Collect Payment · {collectModal.invoiceNumber}</h3>
                </div>
                <button type="button" className="modal-close-btn" onClick={() => setCollectModal(null)}>✕</button>
              </div>

              <form onSubmit={handleDirectPayment} className="clean-modal-body">
                <div className="revert-summary-box">
                  <div className="summary-row">
                    <span>Customer:</span>
                    <strong>{collectModal.customerName}</strong>
                  </div>
                  <div className="summary-row">
                    <span>Vehicle:</span>
                    <strong>{collectModal.vehicleRegistration} ({collectModal.vehicleModel || 'Car'})</strong>
                  </div>
                  <div className="summary-row">
                    <span>Total Invoice Value:</span>
                    <strong>₹{collectModal.totalAmount?.toLocaleString('en-IN')}</strong>
                  </div>
                  {(collectModal.amountPaid || 0) > 0 && (
                    <div className="summary-row">
                      <span>Already Collected:</span>
                      <strong style={{ color: '#047857' }}>₹{collectModal.amountPaid?.toLocaleString('en-IN')}</strong>
                    </div>
                  )}
                  <div className="summary-row">
                    <span>Outstanding Invoice Balance:</span>
                    <strong style={{ color: '#ea580c', fontSize: '15px' }}>₹{currentDue.toLocaleString('en-IN')}</strong>
                  </div>
                </div>

                <div className="form-field-group">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                    <label className="input-label" style={{ margin: 0, fontWeight: 700 }}>Amount to Collect (₹) *</label>
                    <span style={{ fontSize: '11px', color: '#64748b' }}>
                      Max Due: ₹{currentDue.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div className="collect-amount-input-wrap">
                    <span className="collect-amount-prefix">₹</span>
                    <input
                      type="number"
                      min="1"
                      max={currentDue}
                      step="0.01"
                      className="styled-input-text collect-amount-input"
                      placeholder={`Enter amount e.g. ${Math.min(500, currentDue)}`}
                      value={collectAmount}
                      onChange={(e) => setCollectAmount(e.target.value)}
                      required
                    />
                  </div>

                  <div className="collect-quick-buttons">
                    <button
                      type="button"
                      className={`collect-chip-btn ${numericAmount === currentDue ? 'active' : ''}`}
                      onClick={() => setCollectAmount(String(currentDue))}
                    >
                      Full Balance (₹{currentDue.toLocaleString('en-IN')})
                    </button>
                    {currentDue >= 200 && (
                      <button
                        type="button"
                        className={`collect-chip-btn ${numericAmount === Math.round(currentDue / 2) ? 'active' : ''}`}
                        onClick={() => setCollectAmount(String(Math.round(currentDue / 2)))}
                      >
                        Half (₹{Math.round(currentDue / 2).toLocaleString('en-IN')})
                      </button>
                    )}
                    {currentDue > 500 && numericAmount !== 500 && Math.round(currentDue / 2) !== 500 && (
                      <button
                        type="button"
                        className={`collect-chip-btn ${numericAmount === 500 ? 'active' : ''}`}
                        onClick={() => setCollectAmount('500')}
                      >
                        ₹500 Part Payment
                      </button>
                    )}
                  </div>

                  <div className="collect-calculation-card">
                    <div className="calc-stat-row">
                      <span>Collecting Now:</span>
                      <strong style={{ color: '#047857', fontSize: '13.5px' }}>₹{(numericAmount || 0).toLocaleString('en-IN')}</strong>
                    </div>
                    <div className="calc-stat-row">
                      <span>Remaining Due on Invoice:</span>
                      <strong style={{ color: remainingAfter > 0 ? '#ea580c' : '#047857', fontSize: '13.5px' }}>
                        ₹{remainingAfter.toLocaleString('en-IN')}
                      </strong>
                    </div>
                    <div className={`calc-outcome-notice ${remainingAfter === 0 ? 'full-settled' : 'partial-balance'}`}>
                      {remainingAfter === 0 ? (
                        <span>✓ <strong>Full Settlement:</strong> Invoice will be marked as Fully Paid &amp; Settled.</span>
                      ) : (
                        <span><strong>Partial Payment:</strong> ₹{(numericAmount || 0).toLocaleString('en-IN')} will be collected. Remaining <strong>₹{remainingAfter.toLocaleString('en-IN')}</strong> stays due on the invoice.</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="form-field-group">
                  <label className="input-label">Payment Channel *</label>
                  <AdminOptionSelect
                    group="payment_method"
                    className="styled-input-select"
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                  >
                    <option value="UPI">UPI (Google Pay / PhonePe / Paytm)</option>
                    <option value="Cash">Cash Handover at Yard</option>
                    <option value="Bank Transfer">Bank Transfer / NEFT / IMPS</option>
                    <option value="POS Card Terminal">Card Swiped on POS Terminal</option>
                  </AdminOptionSelect>
                </div>

                <div className="form-field-group">
                  <label className="input-label">Payment Transaction Reference (UTR / Receipt ID) *</label>
                  <input
                    type="text"
                    className="styled-input-text font-mono"
                    placeholder="e.g. UTR-98218731"
                    value={paymentRef}
                    onChange={(e) => setPaymentRef(e.target.value)}
                    required
                  />
                </div>

                <div className="clean-modal-footer" style={{ padding: '16px 0 0 0', border: 'none', background: 'transparent' }}>
                  <button
                    type="button"
                    className="btn secondary"
                    onClick={() => setCollectModal(null)}
                    disabled={isPaying}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn primary"
                    disabled={isPaying || isInvalidAmount}
                  >
                    {isPaying ? 'Recording Collection...' : `Confirm Collection of ₹${(numericAmount || 0).toLocaleString('en-IN')}`}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
