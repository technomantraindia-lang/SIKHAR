import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Wallet,
  CheckCircle2,
  AlertTriangle,
  ChevronRight,
  RefreshCw,
  Search,
  ArrowRight,
  TrendingUp,
  CreditCard,
  Download,
  Plus,
  Users,
  Car,
  Clock,
  Shield,
  Info,
  X
} from '../common/Icons';
import { fetchWalletHealthApi, topupDriverWalletApi, deductDriverWalletApi, payEscrowFromWalletApi } from '../../services/api';
import AdminOptionSelect from '../common/AdminOptionSelect';
import { exportToExcelSheet } from '../../utils/exportExcel';

export default function WalletHealthPage({ onNavigate, onBackToDashboard }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [metrics, setMetrics] = useState({
    totalWallets: 63,
    activeWallets: 61,
    healthyCount: 38,
    healthyBalance: 124750,
    lowBalanceCount: 11,
    breachedCount: 14,
    breachedOutstanding: 14960,
    totalBalance: 139710,
    topupsToday: 18400,
    topupsTodayCount: 14,
    deductionsToday: 16950,
    deductionsTodayCount: 27
  });
  const [drivers, setDrivers] = useState([]);

  // Active view: 'overview' or 'driver-wallet'
  const [activeView, setActiveView] = useState('overview');
  const [selectedDriver, setSelectedDriver] = useState(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // all, healthy, low, breached
  const [toastMessage, setToastMessage] = useState(null);

  // Top-Up / Add Money Modal State
  const [showTopupModal, setShowTopupModal] = useState(false);
  const [modalDriver, setModalDriver] = useState(null);
  const [topupAmount, setTopupAmount] = useState('1200');
  const [topupMethod, setTopupMethod] = useState('UPI');
  const [topupRef, setTopupRef] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);

  // Deduct Money Modal State
  const [showDeductModal, setShowDeductModal] = useState(false);
  const [deductDriver, setDeductDriver] = useState(null);
  const [deductAmount, setDeductAmount] = useState('500');
  const [deductCategory, setDeductCategory] = useState('Lease / Rental Charge');
  const [deductReason, setDeductReason] = useState('');
  const [deductRef, setDeductRef] = useState('');
  const [deductInvoiceId, setDeductInvoiceId] = useState('');

  // Driver ledger transaction category filter
  const [txnFilter, setTxnFilter] = useState('all');
  const [showWalletActionsMenu, setShowWalletActionsMenu] = useState(false);
  const walletActionsRef = useRef(null);

  useEffect(() => {
    const handleOutside = (e) => {
      if (walletActionsRef.current && !walletActionsRef.current.contains(e.target)) {
        setShowWalletActionsMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const cleanDepositLabel = (text) =>
    String(text || '')
      .replace(/Escrow Security Deposit/gi, 'Security Deposit')
      .replace(/Escrow Deposit/gi, 'Security Deposit')
      .replace(/\bEscrow\b/gi, 'Security Deposit');

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3800);
  };

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetchWalletHealthApi(statusFilter, searchQuery);
      if (res) {
        if (res.metrics) setMetrics(res.metrics);
        if (res.drivers) {
          setDrivers(res.drivers);
          // If a driver was selected, refresh their state
          if (selectedDriver) {
            const updated = res.drivers.find(d => d.id === selectedDriver.id || d.name === selectedDriver.name);
            if (updated) setSelectedDriver(updated);
          }
        }
      }
    } catch (err) {
      console.error('Failed to load wallet health:', err);
      setError(err.message || 'Unable to retrieve driver wallet balances.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, searchQuery, selectedDriver]);

  useEffect(() => {
    loadData();
  }, [statusFilter, searchQuery]);

  // Handle paying remaining security deposit directly from wallet
  const [payingEscrowId, setPayingEscrowId] = useState(null);
  const handlePayEscrowFromWallet = async (leaseId) => {
    try {
      setPayingEscrowId(leaseId);
      const res = await payEscrowFromWalletApi(leaseId);
      setToastMessage(cleanDepositLabel(res?.message || 'Security deposit settled from wallet.'));
      setTimeout(() => setToastMessage(null), 3500);
      await loadData();
    } catch (err) {
      alert(cleanDepositLabel(err.message || 'Unable to pay remaining security deposit from wallet.'));
    } finally {
      setPayingEscrowId(null);
    }
  };

  // Handle opening a driver's detailed wallet
  const handleOpenDriverWallet = (driver) => {
    setSelectedDriver(driver);
    setActiveView('driver-wallet');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Handle opening the Top-up modal
  const handleOpenTopupModal = (driver = null) => {
    const target = driver || selectedDriver || (drivers.length > 0 ? drivers[0] : null);
    setModalDriver(target);
    const outstanding = target?.wallet?.outstandingDues || 0;
    setTopupAmount(outstanding > 0 ? String(outstanding) : '1200');
    setTopupRef(`UPI-${Date.now().toString().slice(-8)}`);
    setShowTopupModal(true);
  };

  // Submit top-up to API
  const handleExecuteTopup = async (e) => {
    e.preventDefault();
    if (!modalDriver) return;
    const num = parseFloat(topupAmount);
    if (!num || num <= 0) {
      alert('Please enter a valid recharge amount greater than ₹0.');
      return;
    }

    try {
      setIsProcessing(true);
      const res = await topupDriverWalletApi(
        modalDriver.id,
        num,
        topupMethod,
        topupRef || `TXN-${Date.now().toString().slice(-6)}`
      );

      showToast(`✅ ₹${num.toLocaleString('en-IN')} successfully credited to ${modalDriver.name}'s wallet!`);
      setShowTopupModal(false);

      // Reload fresh data
      const refreshRes = await fetchWalletHealthApi(statusFilter, searchQuery);
      if (refreshRes && refreshRes.drivers) {
        setDrivers(refreshRes.drivers);
        if (refreshRes.metrics) setMetrics(refreshRes.metrics);
        if (selectedDriver) {
          const freshSelected = refreshRes.drivers.find(d => d.id === modalDriver.id || d.name === modalDriver.name);
          if (freshSelected) setSelectedDriver(freshSelected);
        }
      }
    } catch (err) {
      alert(err.message || 'Failed to credit driver wallet.');
    } finally {
      setIsProcessing(false);
    }
  };

  // Handle opening the Deduct modal
  const handleOpenDeductModal = (driver = null, invoiceItem = null) => {
    const target = driver || selectedDriver || (drivers.length > 0 ? drivers[0] : null);
    setDeductDriver(target);
    const pendingInvs = target?.wallet?.pendingInvoices || [];
    const firstInv = invoiceItem || pendingInvs[0] || null;
    if (firstInv) {
      setDeductInvoiceId(firstInv.id);
      setDeductCategory('Pending Invoice Settlement');
      setDeductAmount(String(firstInv.balanceDue || target?.wallet?.outstandingDues || 500));
      setDeductReason(`Settlement for ${firstInv.invoiceNumber || firstInv.id}`);
    } else {
      const outstanding = target?.wallet?.outstandingDues || 0;
      setDeductInvoiceId('');
      setDeductCategory('Lease / Rental Charge');
      setDeductAmount(outstanding > 0 ? String(outstanding) : '500');
      setDeductReason('');
    }
    setDeductRef(`DED-${Date.now().toString().slice(-6)}`);
    setShowDeductModal(true);
  };

  // Submit wallet deduction to API
  const handleExecuteDeduct = async (e) => {
    e.preventDefault();
    if (!deductDriver) return;
    const num = parseFloat(deductAmount);
    if (!num || num <= 0) {
      alert('Please enter a valid deduction amount greater than ₹0.');
      return;
    }

    try {
      setIsProcessing(true);
      const res = await deductDriverWalletApi(deductDriver.id, {
        amount: num,
        category: deductCategory,
        reason: deductReason,
        reference: deductRef || `DED-${Date.now().toString().slice(-6)}`,
        invoiceId: deductInvoiceId
      });

      showToast(`✓ ${res.message || `₹${num.toLocaleString('en-IN')} deducted from ${deductDriver.name}'s wallet.`}`);
      setShowDeductModal(false);

      const refreshRes = await fetchWalletHealthApi(statusFilter, searchQuery);
      if (refreshRes && refreshRes.drivers) {
        setDrivers(refreshRes.drivers);
        if (refreshRes.metrics) setMetrics(refreshRes.metrics);
        if (selectedDriver) {
          const freshSelected = refreshRes.drivers.find(d => d.id === deductDriver.id || d.name === deductDriver.name);
          if (freshSelected) setSelectedDriver(freshSelected);
        }
      }
    } catch (err) {
      alert(err.message || 'Failed to deduct from driver wallet.');
    } finally {
      setIsProcessing(false);
    }
  };

  // Filtered driver list
  const filteredDrivers = drivers.filter(d => {
    if (statusFilter !== 'all') {
      const wStatus = (d.wallet?.status || '').toLowerCase();
      if (!wStatus.includes(statusFilter.toLowerCase())) return false;
    }
    if (searchQuery.trim() !== '') {
      const q = searchQuery.toLowerCase().trim();
      const matchName = d.name?.toLowerCase().includes(q);
      const matchPhone = d.phone?.toLowerCase().includes(q);
      const matchVehicle = d.vehicle?.registration?.toLowerCase().includes(q) || d.vehicle?.model?.toLowerCase().includes(q);
      return matchName || matchPhone || matchVehicle;
    }
    return true;
  });

  // Calculate totals and chronological running wallet balances for selected driver ledger
  const rawDriverTxns = selectedDriver?.wallet?.recentTransactions || [];
  const formatBalLabel = (val) => {
    const rounded = Math.round((Number(val) || 0) * 100) / 100;
    const sign = rounded > 0 ? '+ ' : rounded < 0 ? '- ' : '';
    return `${sign}₹${Math.abs(rounded).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };
  let rollingBal = Number(selectedDriver?.wallet?.spendableBalance ?? 0);
  const driverTxns = rawDriverTxns.map((tx) => {
    const amtStr = String(tx.amount || '').trim();
    const absVal = parseFloat(amtStr.replace(/[^0-9.]/g, '')) || 0;
    const tLower = String(tx.type || '').toLowerCase();
    const cLower = String(tx.category || '').toLowerCase();
    const isCredit = amtStr.startsWith('+') || cLower === 'credit' || tLower.includes('top') || tLower.includes('credit') || tLower.includes('refund');
    const isDebit = amtStr.startsWith('-') || cLower === 'debit' || tLower.includes('debit') || tLower.includes('rent') || tLower.includes('clearance') || tLower.includes('deduct') || tLower.includes('payout');
    const computedBalanceAfter = tx.balanceAfter || formatBalLabel(rollingBal);
    const delta = isCredit && !amtStr.startsWith('-') ? absVal : (isDebit ? -absVal : 0);
    rollingBal = Math.round((rollingBal - delta) * 100) / 100;
    return { ...tx, computedBalanceAfter };
  });

  const filteredTxns = driverTxns.filter(tx => {
    const amtStr = String(tx.amount || '');
    const tLower = tx.type?.toLowerCase() || '';
    if (txnFilter === 'all') return true;
    if (txnFilter === 'credit') return tLower.includes('top') || tLower.includes('credit') || tLower.includes('refund') || amtStr.startsWith('+');
    if (txnFilter === 'debit') return tLower.includes('debit') || tLower.includes('rent') || tLower.includes('clearance') || tLower.includes('payout') || amtStr.startsWith('-');
    if (txnFilter === 'hold') return tLower.includes('hold');
    if (txnFilter === 'adjustment') return tLower.includes('waiv') || tLower.includes('adjust');
    return true;
  });

  let totalAdded = 0;
  let totalDeductions = 0;
  driverTxns.forEach(tx => {
    const amtStr = String(tx.amount || '');
    const tLower = tx.type?.toLowerCase() || '';
    const num = parseFloat(amtStr.replace(/[^0-9.]/g, '')) || 0;
    if (amtStr.startsWith('+') || tLower.includes('top') || tLower.includes('credit') || tLower.includes('refund')) {
      totalAdded += num;
    } else if (amtStr.startsWith('-') || tLower.includes('debit') || tLower.includes('rent') || tLower.includes('clearance') || tLower.includes('payout')) {
      totalDeductions += num;
    }
  });

  return (
    <div className="terminal-content wallet-health-stage">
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

      {/* VIEW A: WALLET HEALTH OVERVIEW */}
      {activeView === 'overview' && (
        <>
          {/* Top Breadcrumb & Page Header */}
          <div className="command-header">
            <div>
              <div className="breadcrumb-nav">
                <span
                  className="breadcrumb-link"
                  onClick={() => onBackToDashboard && onBackToDashboard()}
                >
                  Dashboard
                </span>
                <ChevronRight size={13} className="breadcrumb-sep" />
                <span className="breadcrumb-link">Rentals &amp; Collections</span>
                <ChevronRight size={13} className="breadcrumb-sep" />
                <span className="breadcrumb-active">Wallet Health</span>
              </div>
              <h1 className="executive-greeting" style={{ marginTop: '4px' }}>
                Wallet Health
              </h1>
              <div className="executive-subline">
                Driver wallet balances, deductions, top-ups and collection risk
              </div>
            </div>

            <div className="command-actions-row">
              <button
                className="btn secondary"
                onClick={loadData}
                title="Refresh wallet balances"
              >
                <RefreshCw size={14} />
                <span>Refresh</span>
              </button>
              <button
                className="btn secondary"
                style={{ background: '#f0fdf4', borderColor: '#bbf7d0', color: '#15803d', fontWeight: 600 }}
                onClick={() => {
                  exportToExcelSheet({
                    fileName: `Sikhar_Wallet_Health_${new Date().toISOString().slice(0, 10)}.xls`,
                    sheetName: 'Wallet Health',
                    columns: [
                      { key: 'id', label: 'Driver ID' },
                      { key: 'name', label: 'Driver Name' },
                      { key: 'phone', label: 'Phone' },
                      { label: 'Vehicle Plate', value: (d) => d.vehicle?.registration || '—' },
                      { label: 'Spendable Balance (INR)', type: 'number', value: (d) => Number(d.wallet?.spendableBalance ?? 0) },
                      { label: 'Posted Balance (INR)', type: 'number', value: (d) => Number(d.wallet?.postedBalance ?? 0) },
                      { label: 'Security Escrow (INR)', type: 'number', value: (d) => Number(d.wallet?.activeHolds ?? d.wallet?.escrowDeposit ?? 0) },
                      { label: 'Low Balance Threshold (INR)', type: 'number', value: (d) => Number(d.wallet?.lowBalanceThreshold ?? 500) },
                      { label: 'Pending Dues (INR)', type: 'number', value: (d) => Number(d.wallet?.outstandingDues ?? 0) },
                      { label: 'Wallet Status', value: (d) => d.wallet?.status || 'Healthy' },
                    ],
                    rows: filteredDrivers,
                  });
                  showToast(`Exported ${filteredDrivers.length} wallet records to Excel sheet.`);
                }}
                title="Export driver wallets to Excel sheet (.xls)"
              >
                <Download size={14} />
                <span>Export Sheet</span>
              </button>
              <button
                className="btn primary"
                onClick={() => handleOpenTopupModal()}
              >
                <Plus size={15} />
                <span>＋ Add Money</span>
              </button>
            </div>
          </div>

          {/* KPI Stat Cards Strip */}
          <div className="wallet-kpis-strip">
            <div
              className={`wallet-kpi-card ${statusFilter === 'all' ? 'active-filter' : ''}`}
              onClick={() => setStatusFilter('all')}
              title="Click to view all wallets"
            >
              <div className="wallet-kpi-lbl">TOTAL WALLETS</div>
              <div className="wallet-kpi-num">{metrics.totalWallets ?? drivers.length}</div>
              <div className="wallet-kpi-sub">{metrics.activeWallets ?? drivers.filter(d => d.status !== 'Suspended').length} active</div>
            </div>

            <div
              className={`wallet-kpi-card ${statusFilter === 'healthy' ? 'active-filter' : ''}`}
              onClick={() => setStatusFilter(statusFilter === 'healthy' ? 'all' : 'healthy')}
              title="Filter by Healthy wallets"
            >
              <div className="wallet-kpi-lbl">HEALTHY</div>
              <div className="wallet-kpi-num text-green">{metrics.healthyCount ?? 0}</div>
              <div className="wallet-kpi-sub text-green">
                ₹{(metrics.healthyBalance ?? 0).toLocaleString('en-IN')} balance
              </div>
            </div>

            <div
              className={`wallet-kpi-card ${statusFilter === 'low' ? 'active-filter' : ''}`}
              onClick={() => setStatusFilter(statusFilter === 'low' ? 'all' : 'low')}
              title="Filter by Low Balance"
            >
              <div className="wallet-kpi-lbl">LOW BALANCE</div>
              <div className="wallet-kpi-num text-amber">{metrics.lowBalanceCount ?? 0}</div>
              <div className="wallet-kpi-sub">Recharge recommended</div>
            </div>

            <div
              className={`wallet-kpi-card ${statusFilter === 'breached' ? 'active-filter' : ''}`}
              onClick={() => setStatusFilter(statusFilter === 'breached' ? 'all' : 'breached')}
              title="Filter by Breached wallets"
            >
              <div className="wallet-kpi-lbl">BREACHED</div>
              <div className="wallet-kpi-num text-red">{metrics.breachedCount ?? 0}</div>
              <div className="wallet-kpi-sub text-red">
                ₹{(metrics.breachedOutstanding ?? 0).toLocaleString('en-IN')} outstanding
              </div>
            </div>

            <div className="wallet-kpi-card">
              <div className="wallet-kpi-lbl">TOTAL BALANCE</div>
              <div className="wallet-kpi-num">
                ₹{(metrics.totalBalance ?? 0).toLocaleString('en-IN')}
              </div>
              <div className="wallet-kpi-sub">Across driver wallets</div>
            </div>

            <div className="wallet-kpi-card">
              <div className="wallet-kpi-lbl">TOP-UPS TODAY</div>
              <div className="wallet-kpi-num text-green">
                ₹{(metrics.topupsToday ?? 0).toLocaleString('en-IN')}
              </div>
              <div className="wallet-kpi-sub">
                {metrics.topupsTodayCount ?? 0} transactions today
                {metrics.allTimeTopups > 0 && (
                  <span style={{ display: 'block', fontSize: '10px', opacity: 0.75, marginTop: '2px' }}>
                    All-time: ₹{metrics.allTimeTopups.toLocaleString('en-IN')} ({metrics.allTimeTopupsCount})
                  </span>
                )}
              </div>
            </div>

            <div className="wallet-kpi-card">
              <div className="wallet-kpi-lbl">DEDUCTIONS TODAY</div>
              <div className="wallet-kpi-num">
                ₹{(metrics.deductionsToday ?? 0).toLocaleString('en-IN')}
              </div>
              <div className="wallet-kpi-sub">
                {metrics.deductionsTodayCount ?? 0} deductions today
                {metrics.allTimeDeductions > 0 && (
                  <span style={{ display: 'block', fontSize: '10px', opacity: 0.75, marginTop: '2px' }}>
                    All-time: ₹{metrics.allTimeDeductions.toLocaleString('en-IN')} ({metrics.allTimeDeductionsCount})
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Main Table Panel */}
          <div className="terminal-panel wallet-table-panel" style={{ marginTop: '16px' }}>
            <div className="wallet-panel-head">
              <div>
                <h3 className="wallet-panel-title">DRIVER WALLET HEALTH</h3>
                <span className="wallet-panel-sub">
                  Click View Wallet to inspect 3-Pocket balance, transaction history, and live deductions
                </span>
              </div>
            </div>

            {/* Filter Toolbar */}
            <div className="wallet-toolbar">
              <div className="search-box wallet-search-box">
                <Search size={14} className="search-icon" />
                <input
                  type="text"
                  placeholder="Search driver / phone / vehicle..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {searchQuery && (
                  <button className="clear-search-btn" onClick={() => setSearchQuery('')}>×</button>
                )}
              </div>

              <select
                className="clean-select wallet-status-select"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="all">All Wallet Status</option>
                <option value="healthy">Healthy</option>
                <option value="low">Low Balance</option>
                <option value="breached">Breached</option>
              </select>

              <button
                className="btn secondary"
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('all');
                }}
              >
                Reset
              </button>
            </div>

            {/* Table */}
            <div className="tablewrap wallet-tablewrap">
              <table className="table wallet-main-table">
                <thead>
                  <tr>
                    <th>DRIVER</th>
                    <th>VEHICLE</th>
                    <th>CURRENT BALANCE</th>
                    <th>LOW BALANCE THRESHOLD</th>
                    <th>OUTSTANDING</th>
                    <th>LAST TOP-UP</th>
                    <th>AUTO TOP-UP</th>
                    <th>STATUS</th>
                    <th style={{ textAlign: 'right' }}>ACTION</th>
                  </tr>
                </thead>
                <tbody>
                  {loading && drivers.length === 0 ? (
                    <tr>
                      <td colSpan="9" style={{ textAlign: 'center', padding: '40px', color: '#64748b' }}>
                        Loading driver wallet health ledger...
                      </td>
                    </tr>
                  ) : filteredDrivers.length === 0 ? (
                    <tr>
                      <td colSpan="9" style={{ textAlign: 'center', padding: '40px', color: '#64748b' }}>
                        No driver wallets found matching the selected filter criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredDrivers.map((d) => {
                      const w = d.wallet || {};
                      const spendable = Number(w.spendableBalance || 0);
                      const threshold = Number(w.lowBalanceThreshold || 500);
                      const outstanding = Number(w.outstandingDues || 0);
                      const isBreached = w.status === 'Breached' || spendable < 0 || outstanding > 0;
                      const isLow = !isBreached && (w.status === 'Low Balance' || spendable <= threshold);

                      return (
                        <tr key={d.id || d.name} className="wallet-row-hover">
                          <td>
                            <div className="wallet-driver-cell">
                              <span
                                className="wallet-driver-link"
                                onClick={() => handleOpenDriverWallet(d)}
                              >
                                {d.name}
                              </span>
                              <span className="driver-sub-phone">{d.phone}</span>
                            </div>
                          </td>

                          <td>
                            <div className="wallet-vehicle-cell">
                              <span
                                className="wallet-vehicle-reg"
                                onClick={() => handleOpenDriverWallet(d)}
                              >
                                {d.vehicle?.registration || '—'}
                              </span>
                              <span className="vehicle-sub-model">{d.vehicle?.model || '—'}</span>
                            </div>
                          </td>

                          <td>
                            <div className="wallet-balance-cell">
                              <span className={`wallet-balance-num ${spendable <= 0 ? 'text-red' : 'text-green'}`}>
                                ₹{spendable.toLocaleString('en-IN')}
                              </span>
                              {w.activeHolds > 0 && (
                                <span className="wallet-hold-hint">
                                  (Hold: ₹{w.activeHolds.toLocaleString('en-IN')})
                                </span>
                              )}
                            </div>
                          </td>

                          <td>
                            <span className="threshold-val">₹{threshold.toLocaleString('en-IN')}</span>
                          </td>

                          <td>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', alignItems: 'flex-start' }}>
                              {outstanding > 0 ? (
                                <span className="text-red font-bold">
                                  ₹{outstanding.toLocaleString('en-IN')}
                                </span>
                              ) : (
                                <span className="text-muted">₹0</span>
                              )}
                              {Array.isArray(w.pendingInvoices) && w.pendingInvoices.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenDeductModal(d, w.pendingInvoices[0])}
                                  style={{
                                    border: '1px solid #fed7aa',
                                    background: '#fff7ed',
                                    color: '#c2410c',
                                    fontSize: '10.5px',
                                    fontWeight: 700,
                                    padding: '1px 6px',
                                    borderRadius: '999px',
                                    cursor: 'pointer'
                                  }}
                                  title="Click to deduct & settle pending invoice from wallet"
                                >
                                  {w.pendingInvoices.length} Pending Inv (₹{Number(w.pendingInvoiceDues || 0).toLocaleString('en-IN')})
                                </button>
                              )}
                              {Array.isArray(w.pendingLeases) && w.pendingLeases.length > 0 && (
                                <span style={{ fontSize: '10.5px', color: '#b45309', fontWeight: 600 }}>
                                  Pending Lease Due
                                </span>
                              )}
                              {Number(w.pendingDepositDues || 0) > 0 && (
                                <span style={{ fontSize: '10px', color: '#64748b', fontWeight: 600 }}>
                                  Security Deposit Due: ₹{Number(w.pendingDepositDues).toLocaleString('en-IN')}
                                </span>
                              )}
                            </div>
                          </td>

                          <td>
                            <span className="last-topup-text">{w.lastTopup || '—'}</span>
                          </td>

                          <td>
                            <span className={`pill ${w.autoTopup ? 'blue' : 'gray'}`}>
                              {w.autoTopup ? 'Enabled' : 'Disabled'}
                            </span>
                          </td>

                          <td>
                            <span
                              className={`pill ${
                                isBreached ? 'red' : isLow ? 'orange' : 'green'
                              }`}
                            >
                              {isBreached ? (spendable >= 0 && outstanding > 0 ? 'Pending Due' : 'Breached') : isLow ? 'Low Balance' : 'Healthy'}
                            </span>
                          </td>

                          <td style={{ textAlign: 'right' }}>
                            <div className="wallet-action-btns">
                              <button
                                className="btn small primary"
                                onClick={() => handleOpenDriverWallet(d)}
                              >
                                View Wallet →
                              </button>
                              <button
                                className="btn small secondary"
                                onClick={() => handleOpenTopupModal(d)}
                                title="Add Money / Voucher"
                              >
                                + Top-Up
                              </button>
                              <button
                                className="btn small secondary"
                                style={{ color: '#b91c1c', borderColor: '#fecaca', background: '#fef2f2' }}
                                onClick={() => handleOpenDeductModal(d)}
                                title="Deduct money or settle pending invoice from wallet"
                              >
                                − Deduct
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div className="table-footer-status">
              <span>
                Showing <strong>{filteredDrivers.length}</strong> of{' '}
                <strong>{drivers.length}</strong> driver wallets
              </span>
            </div>
          </div>
        </>
      )}

      {/* VIEW B: INDIVIDUAL DRIVER WALLET 360° */}
      {activeView === 'driver-wallet' && selectedDriver && (
        <>
          {/* Header & Breadcrumb */}
          <div className="command-header">
            <div>
              <div className="breadcrumb-nav">
                <span
                  className="breadcrumb-link"
                  onClick={() => onBackToDashboard && onBackToDashboard()}
                >
                  Dashboard
                </span>
                <ChevronRight size={13} className="breadcrumb-sep" />
                <span
                  className="breadcrumb-link"
                  onClick={() => setActiveView('overview')}
                >
                  Wallet Health
                </span>
                <ChevronRight size={13} className="breadcrumb-sep" />
                <span className="breadcrumb-active">
                  {selectedDriver.name} ({selectedDriver.vehicle?.registration || '—'}) · Wallet
                </span>
              </div>
              <h1 className="executive-greeting" style={{ marginTop: '4px' }}>
                Driver Wallet
              </h1>
              <div className="executive-subline">
                {selectedDriver.name} ({selectedDriver.phone || '—'}) · {selectedDriver.vehicle?.registration || 'Unassigned'}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn secondary"
                onClick={() => {
                  setShowWalletActionsMenu(false);
                  setActiveView('overview');
                }}
              >
                ← Back to Wallet Health
              </button>

              <div ref={walletActionsRef} style={{ position: 'relative' }}>
                <button
                  type="button"
                  className="btn secondary"
                  onClick={() => setShowWalletActionsMenu((prev) => !prev)}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 600 }}
                >
                  <span>Actions</span>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </button>

                {showWalletActionsMenu && (
                  <div
                    style={{
                      position: 'absolute',
                      top: 'calc(100% + 6px)',
                      right: 0,
                      minWidth: '190px',
                      background: '#ffffff',
                      border: '1px solid #e2e8f0',
                      borderRadius: '10px',
                      boxShadow: '0 10px 28px rgba(15, 23, 42, 0.12)',
                      padding: '6px',
                      zIndex: 40,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '2px'
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setShowWalletActionsMenu(false);
                        handleOpenDeductModal(selectedDriver);
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        width: '100%',
                        textAlign: 'left',
                        padding: '8px 10px',
                        borderRadius: '7px',
                        border: 'none',
                        background: 'transparent',
                        color: '#b91c1c',
                        fontSize: '12.5px',
                        fontWeight: 600,
                        cursor: 'pointer'
                      }}
                    >
                      <span>− Deduct Money</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowWalletActionsMenu(false);
                        const ledgerRows = filteredTxns.length > 0
                          ? filteredTxns
                          : [{ date: new Date().toISOString().slice(0, 10), type: 'Wallet Balance Snapshot', amount: selectedDriver.wallet?.spendableBalance || 0, method: 'Current Balance', status: selectedDriver.wallet?.status || 'Healthy' }];
                        exportToExcelSheet({
                          fileName: `Sikhar_Wallet_${String(selectedDriver.name || selectedDriver.id).replace(/\s+/g, '_')}_${new Date().toISOString().slice(0, 10)}.xls`,
                          sheetName: 'Driver Wallet Ledger',
                          columns: [
                            { label: 'Driver Name', value: () => selectedDriver.name || '' },
                            { label: 'Phone', value: () => selectedDriver.phone || '' },
                            { label: 'Vehicle Plate', value: () => selectedDriver.vehicle?.registration || '—' },
                            { label: 'Current Balance (INR)', type: 'number', value: () => Number(selectedDriver.wallet?.spendableBalance ?? 0) },
                            { key: 'date', label: 'Transaction Date' },
                            { label: 'Entry / Type', value: (r) => cleanDepositLabel(r.type) },
                            { key: 'amount', label: 'Amount' },
                            { label: 'Channel / Notes', value: (r) => cleanDepositLabel(r.method) },
                            { label: 'Wallet Balance After', value: (r) => r.computedBalanceAfter || r.balanceAfter || '' },
                            { key: 'status', label: 'Status' },
                          ],
                          rows: ledgerRows,
                        });
                        showToast(`Exported ${selectedDriver.name}'s wallet ledger sheet.`);
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        width: '100%',
                        textAlign: 'left',
                        padding: '8px 10px',
                        borderRadius: '7px',
                        border: 'none',
                        background: 'transparent',
                        color: '#15803d',
                        fontSize: '12.5px',
                        fontWeight: 600,
                        cursor: 'pointer'
                      }}
                    >
                      <Download size={14} />
                      <span>Export Sheet</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowWalletActionsMenu(false);
                        loadData();
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        width: '100%',
                        textAlign: 'left',
                        padding: '8px 10px',
                        borderRadius: '7px',
                        border: 'none',
                        background: 'transparent',
                        color: '#334155',
                        fontSize: '12.5px',
                        fontWeight: 600,
                        cursor: 'pointer'
                      }}
                    >
                      <RefreshCw size={14} />
                      <span>Sync Ledger</span>
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                className="btn primary"
                onClick={() => {
                  setShowWalletActionsMenu(false);
                  handleOpenTopupModal(selectedDriver);
                }}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <Plus size={15} />
                <span>Add Money</span>
              </button>
            </div>
          </div>

          {/* Clean Single-Card Driver Wallet Summary */}
          <div
            className="panel"
            style={{
              padding: '20px 24px',
              background: '#ffffff',
              borderRadius: '14px',
              border: '1px solid #e2e8f0'
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '10px',
                paddingBottom: '14px',
                marginBottom: '16px',
                borderBottom: '1px solid #f1f5f9'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <strong style={{ fontSize: '15px', color: '#0f172a' }}>{selectedDriver.name}</strong>
                <span style={{ fontSize: '12px', color: '#64748b' }}>ID: {selectedDriver.id}</span>
                <span
                  style={{
                    fontSize: '11.5px',
                    fontWeight: 600,
                    padding: '2px 9px',
                    borderRadius: '999px',
                    background: '#f1f5f9',
                    color: '#334155'
                  }}
                >
                  {selectedDriver.vehicle?.registration || 'Unassigned'}
                </span>
                <span
                  className={`pill ${
                    selectedDriver.wallet?.status === 'Healthy'
                      ? 'green'
                      : selectedDriver.wallet?.status === 'Low Balance'
                        ? 'orange'
                        : 'red'
                  }`}
                >
                  {selectedDriver.wallet?.status || 'Healthy'}
                </span>
              </div>
              <div style={{ fontSize: '12px', color: '#64748b' }}>
                Last Activity: <strong style={{ color: '#0f172a' }}>{cleanDepositLabel(selectedDriver.wallet?.lastTopup || '—')}</strong>
              </div>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
                gap: '14px'
              }}
            >
              <div
                style={{
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: '10px',
                  padding: '14px 16px'
                }}
              >
                <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Current Wallet Balance
                </div>
                <div
                  style={{
                    fontSize: '26px',
                    fontWeight: 800,
                    marginTop: '6px',
                    color: (selectedDriver.wallet?.spendableBalance || 0) < 0 ? '#dc2626' : '#16a34a'
                  }}
                >
                  {(selectedDriver.wallet?.spendableBalance || 0) > 0 ? '+ ' : (selectedDriver.wallet?.spendableBalance || 0) < 0 ? '- ' : ''}
                  ₹{Math.abs(selectedDriver.wallet?.spendableBalance || 0).toLocaleString('en-IN')}.00
                </div>
                <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '4px' }}>
                  Available spendable balance
                </div>
              </div>

              <div
                style={{
                  background: '#f0fdf4',
                  border: '1px solid #dcfce7',
                  borderRadius: '10px',
                  padding: '14px 16px'
                }}
              >
                <div style={{ fontSize: '11px', fontWeight: 700, color: '#15803d', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Total Money Added
                </div>
                <div style={{ fontSize: '22px', fontWeight: 800, marginTop: '6px', color: '#15803d' }}>
                  + ₹{totalAdded.toLocaleString('en-IN')}.00
                </div>
                <div style={{ fontSize: '11.5px', color: '#166534', marginTop: '4px' }}>
                  All wallet credits &amp; refunds
                </div>
              </div>

              <div
                style={{
                  background: '#fef2f2',
                  border: '1px solid #fee2e2',
                  borderRadius: '10px',
                  padding: '14px 16px'
                }}
              >
                <div style={{ fontSize: '11px', fontWeight: 700, color: '#b91c1c', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Total Deductions
                </div>
                <div style={{ fontSize: '22px', fontWeight: 800, marginTop: '6px', color: '#b91c1c' }}>
                  − ₹{totalDeductions.toLocaleString('en-IN')}.00
                </div>
                <div style={{ fontSize: '11.5px', color: '#991b1b', marginTop: '4px' }}>
                  Leases, invoices &amp; debits
                </div>
              </div>

              <div
                style={{
                  background: '#eff6ff',
                  border: '1px solid #dbeafe',
                  borderRadius: '10px',
                  padding: '14px 16px'
                }}
              >
                <div style={{ fontSize: '11px', fontWeight: 700, color: '#1d4ed8', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Security Deposit
                </div>
                <div style={{ fontSize: '22px', fontWeight: 800, marginTop: '6px', color: '#1d4ed8' }}>
                  ₹{(selectedDriver.wallet?.escrowHeld || 0).toLocaleString('en-IN')}.00
                </div>
                <div style={{ fontSize: '11.5px', color: '#1e40af', marginTop: '4px' }}>
                  {(selectedDriver.wallet?.pendingDepositDues || 0) > 0
                    ? `Pending Due: ₹${selectedDriver.wallet.pendingDepositDues.toLocaleString('en-IN')}`
                    : 'Held safely as security deposit'}
                </div>
              </div>
            </div>
          </div>

          {/* Remaining Security Deposit Payment Alert */}
          {(selectedDriver.wallet?.pendingDepositDues || 0) > 0 && (
            <div
              className="wallet-dues-alert"
              style={{
                marginTop: '14px',
                background: '#fffbeb',
                borderColor: '#fde68a',
                flexDirection: 'column',
                alignItems: 'stretch',
                gap: '10px'
              }}
            >
              <div className="dues-alert-left">
                <Shield size={20} color="#d97706" />
                <div>
                  <h4 style={{ color: '#92400e' }}>
                    Remaining Security Deposit: ₹{selectedDriver.wallet.pendingDepositDues.toLocaleString('en-IN')} Pending
                  </h4>
                  <p style={{ color: '#b45309' }}>
                    You can directly settle the remaining security deposit from this driver&apos;s spendable wallet below.
                  </p>
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {(selectedDriver.wallet?.pendingDepositLeases || []).map((pl) => (
                  <div
                    key={pl.leaseId}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '10px',
                      background: '#ffffff',
                      border: '1px solid #fed7aa',
                      borderRadius: '8px',
                      padding: '8px 12px'
                    }}
                  >
                    <div style={{ fontSize: '12.5px', color: '#0f172a' }}>
                      <strong>{pl.leaseNumber || pl.leaseId}</strong> · {pl.vehicleRegistration} — Remaining Security Deposit:{' '}
                      <strong style={{ color: '#dc2626' }}>₹{Number(pl.depositPending || 0).toLocaleString('en-IN')}</strong>
                    </div>
                    <button
                      type="button"
                      className="btn primary"
                      disabled={payingEscrowId === pl.leaseId}
                      onClick={() => handlePayEscrowFromWallet(pl.leaseId)}
                      style={{ padding: '6px 12px', fontSize: '12px' }}
                    >
                      {payingEscrowId === pl.leaseId
                        ? 'Paying...'
                        : `Pay Security Deposit (₹${Number(pl.depositPending || 0).toLocaleString('en-IN')}) from Wallet`}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Outstanding Alert (If any) */}
          {selectedDriver.wallet?.outstandingDues > 0 && (
            <div className="wallet-dues-alert" style={{ marginTop: '14px' }}>
              <div className="dues-alert-left">
                <AlertTriangle size={20} color="#ef4444" />
                <div>
                  <h4>
                    Outstanding Vehicle Rental: ₹{selectedDriver.wallet.outstandingDues.toLocaleString('en-IN')} Pending Clearance
                  </h4>
                  <p>
                    Vehicle rental payment is currently overdue. Any wallet recharge will automatically deduct and clear this balance.
                  </p>
                </div>
              </div>
              <button
                className="btn primary"
                onClick={() => handleOpenTopupModal(selectedDriver)}
              >
                Settle &amp; Clear Now (₹{selectedDriver.wallet.outstandingDues.toLocaleString('en-IN')})
              </button>
            </div>
          )}

          {/* Transaction History Panel */}
          <div className="terminal-panel wallet-tx-panel" style={{ marginTop: '16px' }}>
            <div className="panel-head wallet-tx-head">
              <div>
                <h3 className="wallet-panel-title">WALLET TRANSACTIONS</h3>
                <span className="wallet-panel-sub">
                  Complete real-time ledger: credits, lease auto-debits, and adjustments
                </span>
              </div>

              <div className="tx-filter-pills">
                <button
                  className={`btn small ${txnFilter === 'all' ? 'primary' : 'secondary'}`}
                  onClick={() => setTxnFilter('all')}
                >
                  All ({driverTxns.length})
                </button>
                <button
                  className={`btn small ${txnFilter === 'credit' ? 'primary' : 'secondary'}`}
                  onClick={() => setTxnFilter('credit')}
                >
                  Credits (+)
                </button>
                <button
                  className={`btn small ${txnFilter === 'debit' ? 'primary' : 'secondary'}`}
                  onClick={() => setTxnFilter('debit')}
                >
                  Debits (−)
                </button>
                <button
                  className={`btn small ${txnFilter === 'hold' ? 'primary' : 'secondary'}`}
                  onClick={() => setTxnFilter('hold')}
                >
                  Holds (⏸)
                </button>
                <button
                  className={`btn small ${txnFilter === 'adjustment' ? 'primary' : 'secondary'}`}
                  onClick={() => setTxnFilter('adjustment')}
                >
                  Adjustments (=)
                </button>
              </div>
            </div>

            <div className="tablewrap wallet-tablewrap">
              <table className="table wallet-table">
                <thead>
                  <tr>
                    <th>
                      DATE &amp; TIME
                      <br />
                      <span>When it happened</span>
                    </th>
                    <th>
                      DESCRIPTION
                      <br />
                      <span>What happened</span>
                    </th>
                    <th>
                      FOR DATE / PERIOD
                      <br />
                      <span>Invoice or period date</span>
                    </th>
                    <th>TYPE</th>
                    <th>
                      AMOUNT
                      <br />
                      <span>Credit (+) / Debit (−)</span>
                    </th>
                    <th>
                      REFERENCE ID
                      <br />
                      <span>Transaction ID</span>
                    </th>
                    <th style={{ textAlign: 'right' }}>
                      WALLET BALANCE
                      <br />
                      <span>After this transaction</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTxns.length === 0 ? (
                    <tr>
                      <td colSpan="7" style={{ textAlign: 'center', padding: '36px', color: '#64748b' }}>
                        No transactions recorded for the selected filter.
                      </td>
                    </tr>
                  ) : (
                    filteredTxns.map((tx, idx) => {
                      const isCredit = String(tx.amount || '').startsWith('+') || tx.type?.toLowerCase().includes('top') || tx.type?.toLowerCase().includes('credit');
                      const isDebit = String(tx.amount || '').startsWith('-') || tx.type?.toLowerCase().includes('debit') || tx.type?.toLowerCase().includes('rent') || tx.type?.toLowerCase().includes('clearance');
                      const isHold = tx.type?.toLowerCase().includes('hold');
                      const isAdj = tx.type?.toLowerCase().includes('waiv') || tx.type?.toLowerCase().includes('adjust') || tx.type?.toLowerCase().includes('no money');

                      return (
                        <tr key={tx.id || idx}>
                          <td>
                            <div className="tx-date-cell">
                              <strong>{tx.date ? tx.date.split(',')[0] : 'Today'}</strong>
                              <span className="text-muted">
                                {tx.date && tx.date.includes(',') ? tx.date.split(',')[1] : '10:00 AM'}
                              </span>
                            </div>
                          </td>

                          <td>
                            <div className="tx-desc-cell">
                              <strong>{cleanDepositLabel(tx.method || tx.type || 'Transaction')}</strong>
                              <span
                                className={`pill ${
                                  isDebit ? 'red' : isHold ? 'orange' : isAdj ? 'blue' : 'green'
                                }`}
                                style={{ marginLeft: '6px' }}
                              >
                                {cleanDepositLabel(tx.type || (isCredit ? 'Top-up' : 'Deduction'))}
                              </span>
                            </div>
                          </td>

                          <td>
                            <span className="tx-period-text">
                              {tx.forDate || tx.date?.split(',')[0] || '18 Aug 2026'}
                            </span>
                          </td>

                          <td>
                            <div className="tx-type-badge-cell">
                              <span
                                className={`wallet-type ${
                                  isCredit ? 'credit' : isDebit ? 'debit' : isHold ? 'hold' : 'adjustment'
                                }`}
                              >
                                {isCredit ? '↓' : isDebit ? '↑' : isHold ? '⏸' : '='}
                              </span>
                              <span>{isCredit ? 'Credit' : isDebit ? 'Debit' : isHold ? 'Hold' : 'Adjustment'}</span>
                            </div>
                          </td>

                          <td>
                            <strong
                              className={`tx-amount-val ${
                                isCredit ? 'good' : isDebit ? 'bad' : isHold ? 'text-amber' : 'blue'
                              }`}
                            >
                              {tx.amount}
                            </strong>
                          </td>

                          <td>
                            <span className="tx-ref-code">{tx.id || 'WTX-AUTO-01'}</span>
                          </td>

                          <td style={{ textAlign: 'right' }}>
                            <strong className="tx-balance-val">
                              {tx.computedBalanceAfter || tx.balanceAfter || '₹0.00'}
                            </strong>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div className="footer-note" style={{ padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Showing 1 to {filteredTxns.length} of {driverTxns.length} transactions</span>
              <div className="pagination">
                <button className="btn small" disabled>‹</button>
                <button className="btn small primary">1</button>
                <button className="btn small" disabled>›</button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* TOP-UP / ADD MONEY MODAL */}
      {showTopupModal && modalDriver && (
        <div className="clean-modal-backdrop" onClick={() => !isProcessing && setShowTopupModal(false)}>
          <div className="clean-modal-dialog topup-modal-dialog" onClick={(e) => e.stopPropagation()}>
            {/* Modal Header */}
            <div className="clean-modal-header topup-modal-header">
              <div className="modal-title-wrap">
                <div className="topup-header-icon-box">
                  <CreditCard size={18} color="#0284c7" />
                </div>
                <div>
                  <h3 className="topup-modal-heading">Add Money to Driver Wallet</h3>
                  <p className="topup-modal-subheading">
                    Instant balance credit &amp; automated rental dues settlement
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => !isProcessing && setShowTopupModal(false)}
                title="Close dialog"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleExecuteTopup} className="topup-modal-form">
              <div className="clean-modal-body topup-modal-body">
                {/* 1. Driver Profile & Wallet Snapshot Card */}
                <div className="topup-driver-profile-card">
                  <div className="topup-driver-info-row">
                    <div className="topup-avatar-circle">
                      {modalDriver.name ? modalDriver.name.slice(0, 2).toUpperCase() : 'DR'}
                    </div>
                    <div className="topup-driver-meta">
                      <div className="topup-driver-name">{modalDriver.name}</div>
                      <div className="topup-driver-phone">{modalDriver.phone || 'No phone recorded'}</div>
                    </div>
                    <div className="topup-vehicle-badge">
                      <Car size={13} />
                      <span>{modalDriver.vehicle?.registration || 'No Vehicle'}</span>
                    </div>
                  </div>

                  <div className="topup-driver-balance-strip">
                    <div className="topup-strip-stat">
                      <span className="strip-stat-lbl">Current Spendable</span>
                      <strong className={`strip-stat-val ${(modalDriver.wallet?.spendableBalance || 0) < 0 ? 'text-red' : 'text-green'}`}>
                        ₹{(modalDriver.wallet?.spendableBalance || 0).toLocaleString('en-IN')}.00
                      </strong>
                    </div>

                    <div className="topup-strip-stat">
                      <span className="strip-stat-lbl">Wallet Status</span>
                      <span className={`pill small ${
                        modalDriver.wallet?.status === 'Breached' ? 'red' :
                        modalDriver.wallet?.status === 'Low Balance' ? 'orange' : 'green'
                      }`}>
                        {modalDriver.wallet?.status || 'Healthy'}
                      </span>
                    </div>

                    {modalDriver.wallet?.outstandingDues > 0 && (
                      <div className="topup-strip-stat dues-alert-strip">
                        <span className="strip-stat-lbl text-red">Overdue Dues</span>
                        <strong className="strip-stat-val text-red">
                          ₹{modalDriver.wallet.outstandingDues.toLocaleString('en-IN')}
                        </strong>
                      </div>
                    )}
                  </div>

                  {modalDriver.wallet?.outstandingDues > 0 && (
                    <div className="topup-auto-clearance-notice">
                      <AlertTriangle size={13} color="#dc2626" />
                      <span>
                        ₹{modalDriver.wallet.outstandingDues.toLocaleString('en-IN')} pending rental dues will be automatically settled from this recharge.
                      </span>
                    </div>
                  )}
                </div>

                {/* 2. Quick Amount Selector Pills */}
                <div className="clean-form-group">
                  <div className="form-label-row">
                    <label className="clean-form-label">Select Recharge Amount</label>
                    <span className="clean-form-optional">Quick preset</span>
                  </div>

                  <div className="topup-amount-chips-grid">
                    {[500, 1000, 1200, 2000, 5000].map((amt) => {
                      const isSelected = topupAmount === String(amt);
                      return (
                        <button
                          key={amt}
                          type="button"
                          className={`topup-amount-chip ${isSelected ? 'is-selected' : ''}`}
                          onClick={() => setTopupAmount(String(amt))}
                        >
                          <span className="chip-symbol">₹</span>
                          <span className="chip-num">{amt.toLocaleString('en-IN')}</span>
                          {isSelected && <span className="chip-check">✓</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Custom Amount Input with Currency Adornment */}
                <div className="clean-form-group">
                  <label className="clean-form-label">Credit Amount (₹) *</label>
                  <div className="topup-input-currency-wrap">
                    <span className="currency-adornment">₹</span>
                    <input
                      type="number"
                      className="clean-form-input input-with-currency"
                      placeholder="0.00"
                      value={topupAmount}
                      onChange={(e) => setTopupAmount(e.target.value)}
                      required
                      min="1"
                      step="any"
                    />
                  </div>
                  <span className="clean-form-helper">
                    Funds reflect immediately in driver's spendable balance pocket.
                  </span>
                </div>

                {/* 4. Payment Mode Selection */}
                <div className="clean-form-group">
                  <label className="clean-form-label">Payment Mode *</label>
                  <div className="clean-select-wrap">
                    <AdminOptionSelect
                      group="wallet_topup_method"
                      className="clean-form-input clean-form-select"
                      value={topupMethod}
                      onChange={(e) => setTopupMethod(e.target.value)}
                    >
                      <option value="UPI">UPI Auto-Collect / QR Payment</option>
                      <option value="Cash at Hub">Cash Deposited at Operations Hub Terminal</option>
                      <option value="Bank Transfer (NEFT)">Bank Transfer / Direct NEFT</option>
                      <option value="Admin Credit Voucher">Admin Concession / Credit Voucher</option>
                    </AdminOptionSelect>
                  </div>
                </div>

                {/* 5. Reference ID / UTR Input */}
                <div className="clean-form-group">
                  <div className="form-label-row">
                    <label className="clean-form-label">Reference ID / Bank UTR *</label>
                    <span
                      className="clean-form-action-link"
                      onClick={() => setTopupRef(`UPI-${Date.now().toString().slice(-8)}`)}
                      title="Generate new unique reference"
                    >
                      Generate New
                    </span>
                  </div>
                  <input
                    type="text"
                    className="clean-form-input"
                    placeholder="e.g. UTR-3399448821"
                    value={topupRef}
                    onChange={(e) => setTopupRef(e.target.value)}
                    required
                  />
                </div>
              </div>

              {/* Modal Footer */}
              <div className="clean-modal-footer topup-modal-footer">
                <button
                  type="button"
                  className="btn-modal-cancel"
                  onClick={() => setShowTopupModal(false)}
                  disabled={isProcessing}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-modal-submit"
                  disabled={isProcessing}
                >
                  {isProcessing ? (
                    <span>Processing Credit...</span>
                  ) : (
                    <span>Credit ₹{parseFloat(topupAmount || 0).toLocaleString('en-IN')} to Wallet →</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DEDUCT FROM DRIVER WALLET MODAL */}
      {showDeductModal && deductDriver && (
        <div className="clean-modal-backdrop" onClick={() => !isProcessing && setShowDeductModal(false)}>
          <div className="clean-modal-dialog topup-modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="clean-modal-header topup-modal-header">
              <div className="modal-title-wrap">
                <div className="topup-header-icon-box" style={{ background: '#fef2f2', borderColor: '#fecaca' }}>
                  <AlertTriangle size={18} color="#dc2626" />
                </div>
                <div>
                  <h3 className="topup-modal-heading">Deduct Money from Driver Wallet</h3>
                  <p className="topup-modal-subheading">
                    Manual wallet deduction or pending lease / invoice payment recovery
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => !isProcessing && setShowDeductModal(false)}
                title="Close dialog"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleExecuteDeduct} className="topup-modal-form">
              <div className="clean-modal-body topup-modal-body">
                <div className="topup-driver-profile-card">
                  <div className="topup-driver-info-row">
                    <div className="topup-avatar-circle">
                      {deductDriver.name ? deductDriver.name.slice(0, 2).toUpperCase() : 'DR'}
                    </div>
                    <div className="topup-driver-meta">
                      <div className="topup-driver-name">{deductDriver.name}</div>
                      <div className="topup-driver-phone">{deductDriver.phone || 'No phone recorded'}</div>
                    </div>
                  </div>

                  <div className="topup-driver-balance-strip">
                    <div className="topup-strip-stat">
                      <span className="strip-stat-lbl">Current Spendable</span>
                      <strong className={`strip-stat-val ${(deductDriver.wallet?.spendableBalance || 0) <= 0 ? 'text-red' : 'text-green'}`}>
                        ₹{(deductDriver.wallet?.spendableBalance || 0).toLocaleString('en-IN')}.00
                      </strong>
                    </div>

                    {deductDriver.wallet?.outstandingDues > 0 && (
                      <div className="topup-strip-stat dues-alert-strip">
                        <span className="strip-stat-lbl text-red">Pending Dues</span>
                        <strong className="strip-stat-val text-red">
                          ₹{deductDriver.wallet.outstandingDues.toLocaleString('en-IN')}
                        </strong>
                      </div>
                    )}
                  </div>
                </div>

                {Array.isArray(deductDriver.wallet?.pendingInvoices) && deductDriver.wallet.pendingInvoices.length > 0 && (
                  <div className="clean-form-group">
                    <div className="form-label-row">
                      <label className="clean-form-label">Settle Pending Invoice (Optional)</label>
                      <span className="clean-form-optional">Click to prefill due</span>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      {deductDriver.wallet.pendingInvoices.map((inv) => {
                        const isChosen = deductInvoiceId === inv.id;
                        return (
                          <button
                            key={inv.id}
                            type="button"
                            onClick={() => {
                              if (isChosen) {
                                setDeductInvoiceId('');
                              } else {
                                setDeductInvoiceId(inv.id);
                                setDeductCategory('Pending Invoice Settlement');
                                setDeductAmount(String(inv.balanceDue));
                                setDeductReason(`Settlement for ${inv.invoiceNumber}`);
                              }
                            }}
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              padding: '8px 12px',
                              borderRadius: '8px',
                              border: `1.5px solid ${isChosen ? '#2563eb' : '#e2e8f0'}`,
                              background: isChosen ? '#eff6ff' : '#ffffff',
                              cursor: 'pointer',
                              fontSize: '12px',
                              textAlign: 'left'
                            }}
                          >
                            <span>
                              <strong style={{ color: '#0f172a' }}>{inv.invoiceNumber}</strong>
                              {inv.period ? ` · ${inv.period}` : ''}
                            </span>
                            <strong style={{ color: '#dc2626' }}>
                              Due ₹{Number(inv.balanceDue).toLocaleString('en-IN')} {isChosen ? '✓' : ''}
                            </strong>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="clean-form-group">
                  <div className="form-label-row">
                    <label className="clean-form-label">Select Deduction Amount</label>
                    <span className="clean-form-optional">Quick preset</span>
                  </div>
                  <div className="topup-amount-chips-grid">
                    {[200, 500, 1000, 1500, 2000].map((amt) => {
                      const isSelected = deductAmount === String(amt);
                      return (
                        <button
                          key={amt}
                          type="button"
                          className={`topup-amount-chip ${isSelected ? 'is-selected' : ''}`}
                          onClick={() => setDeductAmount(String(amt))}
                        >
                          <span className="chip-symbol">₹</span>
                          <span className="chip-num">{amt.toLocaleString('en-IN')}</span>
                          {isSelected && <span className="chip-check">✓</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="clean-form-group">
                  <label className="clean-form-label">Deduction Amount (₹) *</label>
                  <div className="topup-input-currency-wrap">
                    <span className="currency-adornment">₹</span>
                    <input
                      type="number"
                      className="clean-form-input input-with-currency"
                      placeholder="0.00"
                      value={deductAmount}
                      onChange={(e) => setDeductAmount(e.target.value)}
                      required
                      min="1"
                      step="any"
                    />
                  </div>
                </div>

                <div className="clean-form-group">
                  <label className="clean-form-label">Deduction Category *</label>
                  <select
                    className="clean-form-input clean-form-select"
                    value={deductCategory}
                    onChange={(e) => setDeductCategory(e.target.value)}
                  >
                    <option value="Pending Invoice Settlement">Pending Invoice / Lease Settlement</option>
                    <option value="Lease / Rental Charge">Daily / Weekly Lease Rental Charge</option>
                    <option value="Penalty / Traffic Challan">Penalty / Traffic Challan Recovery</option>
                    <option value="EV Charging / Fuel">EV Charging / Fuel Deduction</option>
                    <option value="Maintenance / Damage">Vehicle Maintenance / Damage Recovery</option>
                    <option value="Other Adjustment">Other Operational Deduction</option>
                  </select>
                </div>

                <div className="clean-form-group">
                  <label className="clean-form-label">Reason / Notes</label>
                  <input
                    type="text"
                    className="clean-form-input"
                    placeholder="e.g. Daily lease adjustment or invoice payment"
                    value={deductReason}
                    onChange={(e) => setDeductReason(e.target.value)}
                  />
                </div>
              </div>

              <div className="clean-modal-footer topup-modal-footer">
                <button
                  type="button"
                  className="btn-modal-cancel"
                  onClick={() => setShowDeductModal(false)}
                  disabled={isProcessing}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-modal-submit"
                  style={{ background: 'linear-gradient(135deg, #dc2626, #b91c1c)', borderColor: '#dc2626' }}
                  disabled={isProcessing}
                >
                  {isProcessing ? (
                    <span>Processing Deduction...</span>
                  ) : (
                    <span>Deduct ₹{parseFloat(deductAmount || 0).toLocaleString('en-IN')} from Wallet →</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
