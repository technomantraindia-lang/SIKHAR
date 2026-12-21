import React, { useState, useEffect, useCallback } from 'react';
import {
  AlertTriangle,
  Search,
  Plus,
  Clock,
  CheckCircle2,
  Car,
  MapPin,
  FileText,
  Phone,
  ArrowLeft,
  ChevronDown,
  Shield,
  Wrench,
  Wallet,
  Receipt,
  Check,
  Truck,
  Scan
} from '../common/Icons';
import DocumentOcrScannerModal from '../common/DocumentOcrScannerModal';
import {
  fetchEscalationsApi,
  createEscalationApi,
  resolveEscalationApi,
  updateEscalationApi,
  fetchFleetTowerApi,
  fetchAvailableSwapVehiclesApi,
  sendEscalationToMaintenanceApi,
  swapEscalationVehicleApi
} from '../../services/api';
import AdminOptionSelect from '../common/AdminOptionSelect';

export default function EscalationMasterPage({ onNavigate, onBackToDashboard }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [tickets, setTickets] = useState([]);
  const [categories, setCategories] = useState([]);
  const [kpis, setKpis] = useState({
    openTickets: 12,
    p1Critical: 2,
    slaBreached: 3,
    resolvedToday: 7,
    avgResolution: '2h 18m'
  });

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [slaBreachedFilter, setSlaBreachedFilter] = useState(false);

  // Modals & Drawers
  const [selectedTicket, setSelectedTicket] = useState(null);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState(null);
  const [showOcrModal, setShowOcrModal] = useState(false);

  // Maintenance & Swap Controls inside Detail Page
  const [availableSwapVehicles, setAvailableSwapVehicles] = useState([]);
  const [maintSeverity, setMaintSeverity] = useState('Minor');
  const [maintEstimatedDays, setMaintEstimatedDays] = useState(1);
  const [maintWorkshop, setMaintWorkshop] = useState('Sikhar Central Hub Workshop');
  const [maintSubmitting, setMaintSubmitting] = useState(false);
  const [swapSearchQuery, setSwapSearchQuery] = useState('');
  const [swapSelectedPlate, setSwapSelectedPlate] = useState('');
  const [swapDurationDays, setSwapDurationDays] = useState(3);
  const [swapSubmitting, setSwapSubmitting] = useState(false);

  // Resolution Dialog state inside Detail
  const [isResolving, setIsResolving] = useState(false);
  const [resolutionNote, setResolutionNote] = useState('');
  const [driverConfirmed, setDriverConfirmed] = useState(true);
  const [releaseMaintenanceCheck, setReleaseMaintenanceCheck] = useState(true);
  const [releaseSwapCheck, setReleaseSwapCheck] = useState(true);

  // Fleet Registry for Auto-filling Vehicle Models & Drivers
  const [fleetVehicles, setFleetVehicles] = useState([]);
  const [matchedVehicleInfo, setMatchedVehicleInfo] = useState(null);

  // New Ticket Form State
  const [createForm, setCreateForm] = useState({
    driver: '',
    driverPhone: '',
    vehicle: '',
    vehicleModel: '',
    category: 'Vehicle Breakdown',
    priority: 'P1',
    problem: '',
    impact: '',
    location: 'Sec 44, Gurgaon',
    team: 'Fleet Operations',
    owner: 'Auto Assign'
  });

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const handleOcrExtracted = (extracted) => {
    if (!extracted) return;
    const targetVeh = extracted.registration || extracted.vehicle;
    if (targetVeh) {
      handleVehicleChange(targetVeh);
    }
    setCreateForm(prev => {
      const updated = { ...prev };
      if (extracted.detectedType === 'challan') {
        updated.category = 'Traffic Challan / Fine';
        updated.problem = `Traffic Violation: ${extracted.offence || 'Fine Issued'} (Challan #${extracted.challanNumber || 'Notice'}) - Amount: ${extracted.amount || 'Pending'}`;
        updated.priority = 'P2';
      } else if (extracted.detectedType === 'maintenance') {
        updated.category = 'Maintenance';
        updated.problem = `Workshop repair issue (${extracted.workshopName || 'Hub'}) - Inv #${extracted.invoiceNumber || 'Pending'} - Total: ₹${extracted.totalAmount || '0'}`;
        updated.priority = 'P2';
      } else if (extracted.offence) {
        updated.problem = extracted.offence;
      }
      return updated;
    });
    showToast(`✓ OCR Scanned: Auto-filled ${extracted.docType || 'Document'} details.`);
  };

  const handleVehicleChange = (val) => {
    const rawVal = val || '';
    const cleanInput = rawVal.trim().toUpperCase().replace(/\s+/g, '');

    const matched = fleetVehicles.find(v => {
      const reg = (v.registration || v.id || '').toUpperCase().replace(/\s+/g, '');
      return reg === cleanInput;
    });

    if (matched) {
      const modelFormatted = matched.model ? `${matched.model}${matched.type ? ` (${matched.type})` : ''}` : '';
      setCreateForm(prev => ({
        ...prev,
        vehicle: rawVal.toUpperCase(),
        vehicleModel: modelFormatted || prev.vehicleModel,
        driver: (matched.driver && matched.driver !== 'Unassigned') ? matched.driver : prev.driver,
        driverPhone: (matched.driverPhone && matched.driverPhone !== '—') ? matched.driverPhone : prev.driverPhone,
        location: matched.location || prev.location
      }));
      setMatchedVehicleInfo({
        found: true,
        model: matched.model,
        type: matched.type,
        driver: matched.driver,
        driverPhone: matched.driverPhone,
        status: matched.status,
        location: matched.location,
        isMaintenance: matched.status === 'At Workshop' || matched.status === 'In Maintenance'
      });
    } else {
      setCreateForm(prev => ({
        ...prev,
        vehicle: rawVal.toUpperCase()
      }));
      setMatchedVehicleInfo(null);
    }
  };

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const [res, fleetRes, swapVehRes] = await Promise.all([
        fetchEscalationsApi({
          status: statusFilter,
          priority: priorityFilter,
          category: categoryFilter,
          search: searchQuery,
          slaBreached: slaBreachedFilter
        }),
        fetchFleetTowerApi('all').catch(err => {
          console.warn('Fleet Tower fetch skipped:', err);
          return null;
        }),
        fetchAvailableSwapVehiclesApi().catch(() => [])
      ]);

      if (res && res.success) {
        setTickets(res.tickets || []);
        if (res.kpis) setKpis(res.kpis);
        if (res.categories) setCategories(res.categories);
      }
      if (fleetRes && fleetRes.vehicles) {
        setFleetVehicles(fleetRes.vehicles);
      }
      if (Array.isArray(swapVehRes)) {
        setAvailableSwapVehicles(swapVehRes);
      }
    } catch (err) {
      console.error('Failed to load escalations:', err);
      setError('Unable to load escalations. Please verify server connectivity.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, priorityFilter, categoryFilter, searchQuery, slaBreachedFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Keep selected ticket fresh if list updates & initialize maintenance/swap controls
  useEffect(() => {
    if (selectedTicket) {
      const updated = tickets.find(t => t.id === selectedTicket.id);
      if (updated) setSelectedTicket(updated);
    }
  }, [tickets, selectedTicket]);

  const selectedTicketId = selectedTicket?.id || '';
  useEffect(() => {
    if (!selectedTicket) return;
    const sev = selectedTicket.maintenanceState?.severity || selectedTicket.maintenanceType || 'Minor';
    setMaintSeverity(sev);
    setMaintEstimatedDays(selectedTicket.maintenanceState?.estimatedDays || (sev === 'Major' ? 3 : 1));
    setMaintWorkshop(selectedTicket.maintenanceState?.workshop || 'Sikhar Central Hub Workshop');
    setSwapSearchQuery('');
    setSwapSelectedPlate(selectedTicket.swapAssignment?.vehicleRegistration || '');
    setSwapDurationDays(selectedTicket.swapAssignment?.durationDays || selectedTicket.maintenanceState?.estimatedDays || 3);
    setReleaseMaintenanceCheck(true);
    setReleaseSwapCheck(true);
    // Refresh free swap list when opening a ticket
    fetchAvailableSwapVehiclesApi().then(list => setAvailableSwapVehicles(list)).catch(() => {});
  }, [selectedTicketId]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleOpenCreateModal = (cat = 'Vehicle Breakdown') => {
    // If fleet vehicles available, pre-populate with first vehicle or keep ready for plate input
    const initialVeh = fleetVehicles.find(v => v.status === 'Breakdown') || fleetVehicles[0];
    if (initialVeh) {
      const modelFormatted = initialVeh.model ? `${initialVeh.model}${initialVeh.type ? ` (${initialVeh.type})` : ''}` : '';
      setCreateForm({
        driver: initialVeh.driver && initialVeh.driver !== 'Unassigned' ? initialVeh.driver : '',
        driverPhone: initialVeh.driverPhone && initialVeh.driverPhone !== '—' ? initialVeh.driverPhone : '',
        vehicle: initialVeh.registration || '',
        vehicleModel: modelFormatted,
        category: cat,
        priority: cat === 'Vehicle Breakdown' || cat === 'Driver Safety' ? 'P1' : 'P2',
        problem: '',
        impact: '',
        location: initialVeh.location || 'Sec 44, Gurgaon',
        team: cat === 'Wallet / Deduction' ? 'Finance' : cat === 'Payment / Earnings' || cat === 'Lease / Agreement' ? 'Driver Support' : 'Fleet Operations',
        owner: 'Auto Assign'
      });
      setMatchedVehicleInfo({
        found: true,
        model: initialVeh.model,
        type: initialVeh.type,
        driver: initialVeh.driver,
        status: initialVeh.status,
        location: initialVeh.location,
        isMaintenance: initialVeh.status === 'At Workshop' || initialVeh.status === 'In Maintenance'
      });
    } else {
      setCreateForm({
        driver: '',
        driverPhone: '',
        vehicle: '',
        vehicleModel: '',
        category: cat,
        priority: cat === 'Vehicle Breakdown' || cat === 'Driver Safety' ? 'P1' : 'P2',
        problem: '',
        impact: '',
        location: 'Sec 44, Gurgaon',
        team: cat === 'Wallet / Deduction' ? 'Finance' : cat === 'Payment / Earnings' || cat === 'Lease / Agreement' ? 'Driver Support' : 'Fleet Operations',
        owner: 'Auto Assign'
      });
      setMatchedVehicleInfo(null);
    }
    setIsCreateModalOpen(true);
  };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    if (!createForm.problem.trim()) {
      showToast('⚠️ Please write the problem details.');
      return;
    }
    try {
      const res = await createEscalationApi(createForm);
      if (res && res.success) {
        showToast(`✓ Ticket ${res.ticket.id} created successfully!`);
        setIsCreateModalOpen(false);
        await loadData();
        setSelectedTicket(res.ticket);
      }
    } catch (err) {
      showToast(`Error: ${err.message}`);
    }
  };

  const handleResolveTicket = async () => {
    if (!selectedTicket) return;
    try {
      const res = await resolveEscalationApi(
        selectedTicket.id,
        resolutionNote || 'Issue addressed, operational verify completed.',
        driverConfirmed,
        {
          releaseMaintenanceVehicle: releaseMaintenanceCheck,
          releaseSwapVehicle: releaseSwapCheck
        }
      );
      if (res && res.success) {
        showToast(`✓ ${res.message || `Ticket ${selectedTicket.id} marked as Resolved.`}`);
        setIsResolving(false);
        setResolutionNote('');
        await loadData();
      }
    } catch (err) {
      showToast(`Error: ${err.message}`);
    }
  };

  const handleSendToMaintenance = async () => {
    if (!selectedTicket) return;
    try {
      setMaintSubmitting(true);
      const res = await sendEscalationToMaintenanceApi(selectedTicket.id, {
        severity: maintSeverity,
        estimatedDays: Number(maintEstimatedDays) || 1,
        workshop: maintWorkshop || 'Sikhar Central Hub Workshop'
      });
      if (res && res.success) {
        showToast(`✓ ${res.message}`);
        await loadData();
        if (res.ticket) setSelectedTicket(res.ticket);
      }
    } catch (err) {
      showToast(`Error: ${err.message}`);
    } finally {
      setMaintSubmitting(false);
    }
  };

  const handleAssignSwapVehicle = async () => {
    if (!selectedTicket || !swapSelectedPlate) {
      showToast('⚠️ Please pick a free replacement car first.');
      return;
    }
    try {
      setSwapSubmitting(true);
      const res = await swapEscalationVehicleApi(selectedTicket.id, {
        swapRegistration: swapSelectedPlate,
        durationDays: Number(swapDurationDays) || 1
      });
      if (res && res.success) {
        showToast(`✓ ${res.message}`);
        await loadData();
        if (res.ticket) setSelectedTicket(res.ticket);
      }
    } catch (err) {
      showToast(`Error: ${err.message}`);
    } finally {
      setSwapSubmitting(false);
    }
  };

  const handleStatusChange = async (newStatus) => {
    if (!selectedTicket) return;
    try {
      const res = await updateEscalationApi(selectedTicket.id, { status: newStatus });
      if (res && res.success) {
        showToast(`✓ Status updated to ${newStatus}.`);
        await loadData();
      }
    } catch (err) {
      showToast(`Error: ${err.message}`);
    }
  };

  const handleExport = () => {
    const csvContent = [
      ['Ticket ID', 'Driver', 'Vehicle', 'Category', 'Priority', 'Status', 'Owner', 'SLA', 'Problem', 'Location'],
      ...tickets.map(t => [
        t.id,
        t.driver,
        t.vehicle,
        t.category,
        t.priority,
        t.status,
        t.owner,
        t.sla,
        `"${(t.problem || '').replace(/"/g, '""')}"`,
        t.location
      ])
    ]
      .map(row => row.join(','))
      .join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Sikhar_Escalations_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('✓ Escalation records exported to CSV.');
  };

  // Helper for priority badges
  const renderPriorityBadge = (p) => {
    if (p === 'P1') {
      return (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            background: '#fee2e2',
            color: '#b91c1c',
            border: '1px solid #fecaca',
            borderRadius: '999px',
            padding: '3px 9px',
            fontSize: '11px',
            fontWeight: '750'
          }}
        >
          <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#dc2626' }} />
          P1 Critical
        </span>
      );
    }
    if (p === 'P2') {
      return (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            background: '#fef3c7',
            color: '#b45309',
            border: '1px solid #fde68a',
            borderRadius: '999px',
            padding: '3px 9px',
            fontSize: '11px',
            fontWeight: '750'
          }}
        >
          P2 High
        </span>
      );
    }
    return (
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '5px',
          background: '#e0f2fe',
          color: '#0369a1',
          border: '1px solid #bae6fd',
          borderRadius: '999px',
          padding: '3px 9px',
          fontSize: '11px',
          fontWeight: '750'
        }}
      >
        P3 Normal
      </span>
    );
  };

  // Helper for status badges
  const renderStatusBadge = (s) => {
    const norm = (s || '').toLowerCase();
    if (norm === 'open') {
      return (
        <span style={{ background: '#fff1f2', color: '#e11d48', border: '1px solid #ffe4e6', borderRadius: '999px', padding: '3px 9px', fontSize: '11px', fontWeight: '750', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
          <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#e11d48' }} />
          Open
        </span>
      );
    }
    if (norm === 'in review') {
      return (
        <span style={{ background: '#eff6ff', color: '#1d4ed8', border: '1px solid #dbeafe', borderRadius: '999px', padding: '3px 9px', fontSize: '11px', fontWeight: '750', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
          <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#2563eb' }} />
          In Review
        </span>
      );
    }
    if (norm === 'waiting for driver') {
      return (
        <span style={{ background: '#faf5ff', color: '#7e22ce', border: '1px solid #f3e8ff', borderRadius: '999px', padding: '3px 9px', fontSize: '11px', fontWeight: '750', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
          <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#9333ea' }} />
          Waiting for Driver
        </span>
      );
    }
    return (
      <span style={{ background: '#ecfdf5', color: '#047857', border: '1px solid #d1fae5', borderRadius: '999px', padding: '3px 9px', fontSize: '11px', fontWeight: '750', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
        <Check size={11} strokeWidth={3} />
        Resolved
      </span>
    );
  };

  // Status Counts for Tabs
  const statusCounts = {
    all: tickets.length,
    open: tickets.filter(t => t.status === 'Open').length,
    inReview: tickets.filter(t => t.status === 'In Review').length,
    waiting: tickets.filter(t => t.status === 'Waiting for Driver').length,
    resolved: tickets.filter(t => t.status === 'Resolved' || t.status === 'Closed').length
  };

  // Helper for cross-module integration badge in table
  const renderConnectedModulePill = (ticket) => {
    const cat = ticket.category;
    if (cat === 'Vehicle Breakdown') {
      return (
        <button
          type="button"
          className="esc-module-pill maint"
          title="Open Maintenance & Workshop Job Cards"
          onClick={(e) => {
            e.stopPropagation();
            if (onNavigate) onNavigate('maintenance');
          }}
        >
          <Wrench size={11} />
          <span>Maintenance</span>
        </button>
      );
    }
    if (cat === 'Wallet / Deduction') {
      return (
        <button
          type="button"
          className="esc-module-pill wallet"
          title="Inspect Driver Wallet Health"
          onClick={(e) => {
            e.stopPropagation();
            if (onNavigate) onNavigate('wallet');
          }}
        >
          <Wallet size={11} />
          <span>Wallet Health</span>
        </button>
      );
    }
    if (cat === 'Payment / Earnings') {
      return (
        <button
          type="button"
          className="esc-module-pill general"
          title="View Invoices & Billing"
          onClick={(e) => {
            e.stopPropagation();
            if (onNavigate) onNavigate('invoices');
          }}
        >
          <Receipt size={11} />
          <span>Invoices</span>
        </button>
      );
    }
    if (cat === 'Driver Safety') {
      return (
        <button
          type="button"
          className="esc-module-pill drivers"
          title="Open Driver Control Tower"
          onClick={(e) => {
            e.stopPropagation();
            if (onNavigate) onNavigate('drivers');
          }}
        >
          <Shield size={11} />
          <span>Driver Ops</span>
        </button>
      );
    }
    if (cat === 'Vehicle Assignment') {
      return (
        <button
          type="button"
          className="esc-module-pill fleet"
          title="Manage Vehicle Assignments"
          onClick={(e) => {
            e.stopPropagation();
            if (onNavigate) onNavigate('vehicle-assignments');
          }}
        >
          <Car size={11} />
          <span>Assignments</span>
        </button>
      );
    }
    if (cat === 'Maintenance') {     
      return (  
        <button
          type="button"
          className="esc-module-pill maint"
          title="Open Maintenance Center"  
          onClick={(e) => {
            e.stopPropagation();
            if (onNavigate) onNavigate('maintenance');  
          }}
        >
          <Wrench size={11} />
          <span>Maintenance</span>
        </button>
      );
    }
    if (cat === 'Lease / Agreement') {
      return (
        <button
          type="button"
          className="esc-module-pill general"
          title="View Bookings & Leases"
          onClick={(e) => {
            e.stopPropagation();
            if (onNavigate) onNavigate('bookings');
          }}
        >
          <FileText size={11} />
          <span>Bookings</span>
        </button>
      );
    }
    return (
      <button
        type="button"
        className="esc-module-pill fleet"
        title="View in Fleet Control Tower"
        onClick={(e) => {
          e.stopPropagation();
          if (onNavigate) onNavigate('fleet');
        }}
      >
        <Truck size={11} />
        <span>Control Tower</span>
      </button>
    );
  };

  if (selectedTicket) {
    const isResolved = selectedTicket.status === 'Resolved' || selectedTicket.status === 'Closed';
    return (
      <div className="escalation-master-stage">
        {toastMessage && (
          <div className="sikhar-toast-notification">
            <span>{toastMessage}</span>
            <button onClick={() => setToastMessage(null)}>×</button>
          </div>
        )}

        {/* Top Back & Action Bar */}
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
          marginBottom: '18px',
          background: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: '12px',
          padding: '14px 18px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn small"
              onClick={() => { setSelectedTicket(null); setIsResolving(false); }}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', borderRadius: '8px' }}
            >
              <ArrowLeft size={14} />
              <span>Back to Escalations</span>
            </button>
            <h1 style={{ margin: 0, fontSize: '19px', fontWeight: 850, color: '#0f172a' }}>
              {selectedTicket.id} · {selectedTicket.category}
            </h1>
            {renderStatusBadge(selectedTicket.status)}
            {selectedTicket.maintenanceState?.active && (
              <span style={{
                fontSize: '11.5px',
                fontWeight: 800,
                background: '#fef3c7',
                color: '#b45309',
                border: '1px solid #fcd34d',
                padding: '3px 10px',
                borderRadius: '999px'
              }}>
                In {selectedTicket.maintenanceState.severity} Maintenance
              </span>
            )}
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {selectedTicket.status === 'Open' && (
              <button type="button" className="btn small" onClick={() => handleStatusChange('In Review')}>
                Mark In Review
              </button>
            )}
            {!isResolved && !isResolving && (
              <button type="button" className="btn primary small" onClick={() => setIsResolving(true)}>
                Resolve Ticket ✓
              </button>
            )}
          </div>
        </div>

        {/* Simple Summary Strip */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
          gap: '12px',
          marginBottom: '16px'
        }}>
          <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '14px 16px' }}>
            <div style={{ fontSize: '11px', fontWeight: 750, color: '#64748b', textTransform: 'uppercase' }}>Driver</div>
            <div style={{ fontSize: '15px', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>{selectedTicket.driver}</div>
            <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>{selectedTicket.driverPhone || '—'}</div>
          </div>

          <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '14px 16px' }}>
            <div style={{ fontSize: '11px', fontWeight: 750, color: '#64748b', textTransform: 'uppercase' }}>Vehicle</div>
            <div style={{ fontSize: '15px', fontWeight: 850, color: '#0f172a', marginTop: '4px' }}>{selectedTicket.vehicle || '—'}</div>
            <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>{selectedTicket.vehicleModel || 'Fleet Vehicle'}</div>
          </div>

          <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '14px 16px' }}>
            <div style={{ fontSize: '11px', fontWeight: 750, color: '#64748b', textTransform: 'uppercase' }}>Reported On</div>
            <div style={{ fontSize: '15px', fontWeight: 800, color: '#0f172a', marginTop: '4px' }}>
              {new Date(selectedTicket.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
            </div>
            <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>{selectedTicket.source || 'Driver App SOS'}</div>
          </div>
        </div>

        {/* Reported Problem Card */}
        <div style={{
          background: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: '12px',
          padding: '16px 18px',
          marginBottom: '16px'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
            <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>
              Driver Issue / Problem Description
            </span>
            {selectedTicket.location && (
              <span style={{ fontSize: '12px', color: '#64748b' }}>📍 {selectedTicket.location}</span>
            )}
          </div>
          <div style={{ fontSize: '14px', fontWeight: 600, color: '#0f172a', lineHeight: 1.55 }}>
            {selectedTicket.problem}
          </div>
        </div>

        {/* Maintenance & Replacement Car Controls */}
        <div style={{
          background: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: '12px',
          padding: '18px 20px',
          marginBottom: '16px'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '14px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Wrench size={17} color="#0f172a" />
              <h2 style={{ margin: 0, fontSize: '15px', fontWeight: 850, color: '#0f172a' }}>
                Maintenance &amp; Replacement Car
              </h2>
            </div>
            <span style={{ fontSize: '12px', color: '#64748b' }}>
              Vehicle remains in Maintenance until this ticket is resolved
            </span>
          </div>

          {selectedTicket.maintenanceState?.active && (
            <div style={{
              background: '#fffbeb',
              border: '1px solid #fcd34d',
              borderRadius: '10px',
              padding: '11px 14px',
              marginBottom: '12px',
              fontSize: '13px',
              color: '#92400e',
              display: 'flex',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '8px'
            }}>
              <div>
                <strong>{selectedTicket.vehicle}</strong> is in <strong>{selectedTicket.maintenanceState.severity} Maintenance</strong> at{' '}
                <strong>{selectedTicket.maintenanceState.workshop}</strong> ({selectedTicket.maintenanceState.estimatedDays} day(s) · expected return{' '}
                <strong>{selectedTicket.maintenanceState.expectedReturnDate}</strong>)
              </div>
              <span style={{ fontWeight: 800 }}>Job: {selectedTicket.maintenanceState.jobCardId}</span>
            </div>
          )}

          {selectedTicket.swapAssignment?.active && (
            <div style={{
              background: '#ecfdf5',
              border: '1px solid #6ee7b7',
              borderRadius: '10px',
              padding: '11px 14px',
              marginBottom: '12px',
              fontSize: '13px',
              color: '#065f46',
              display: 'flex',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '8px'
            }}>
              <div>
                Replacement car assigned: <strong>{selectedTicket.swapAssignment.vehicleRegistration}</strong> ({selectedTicket.swapAssignment.vehicleModel})
                <div style={{ fontSize: '11.5px', color: '#047857', marginTop: '2px' }}>
                  Active lease &amp; daily invoices continue continuously{selectedTicket.swapAssignment.activeLeaseNumber ? ` (${selectedTicket.swapAssignment.activeLeaseNumber})` : ''}.
                </div>
              </div>
              <div style={{ fontWeight: 800 }}>
                Driver using free car: Day {selectedTicket.swapAssignment.daysUsed || 1} of {selectedTicket.swapAssignment.durationDays} ({selectedTicket.swapAssignment.startDate} to {selectedTicket.swapAssignment.endDate})
              </div>
            </div>
          )}

          {!isResolved && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
              {/* Left: Admin selects Minor or Major & sends to Maintenance */}
              <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '14px' }}>
                <div style={{ fontSize: '13px', fontWeight: 800, color: '#0f172a', marginBottom: '10px' }}>
                  1. Select Maintenance Type ({selectedTicket.vehicle || 'Vehicle'})
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '12px' }}>
                  {[
                    { key: 'Minor', label: 'Minor Maintenance', sub: 'Quick repair / same day' },
                    { key: 'Major', label: 'Major Maintenance', sub: '2–3+ days · needs swap' }
                  ].map((opt) => {
                    const active = maintSeverity === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => {
                          setMaintSeverity(opt.key);
                          setMaintEstimatedDays(opt.key === 'Major' ? 3 : 1);
                          if (opt.key === 'Major') setSwapDurationDays(3);
                        }}
                        style={{
                          textAlign: 'left',
                          padding: '9px 10px',
                          borderRadius: '8px',
                          cursor: 'pointer',
                          border: active ? (opt.key === 'Major' ? '1.5px solid #dc2626' : '1.5px solid #1d4ed8') : '1px solid #cbd5e1',
                          background: active ? (opt.key === 'Major' ? '#fef2f2' : '#eff6ff') : '#ffffff'
                        }}
                      >
                        <div style={{ fontSize: '12.5px', fontWeight: 800, color: active ? (opt.key === 'Major' ? '#b91c1c' : '#1d4ed8') : '#0f172a' }}>
                          {opt.label}
                        </div>
                        <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>{opt.sub}</div>
                      </button>
                    );
                  })}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '100px 1fr', gap: '8px', marginBottom: '12px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>Est. Days</label>
                    <input
                      type="number"
                      min="1"
                      max="60"
                      value={maintEstimatedDays}
                      onChange={(e) => setMaintEstimatedDays(e.target.value)}
                      style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', background: '#ffffff' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>Workshop</label>
                    <input
                      type="text"
                      value={maintWorkshop}
                      onChange={(e) => setMaintWorkshop(e.target.value)}
                      style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', background: '#ffffff' }}
                    />
                  </div>
                </div>

                <button
                  type="button"
                  className="btn small"
                  disabled={maintSubmitting}
                  onClick={handleSendToMaintenance}
                  style={{
                    width: '100%',
                    justifyContent: 'center',
                    background: '#d97706',
                    color: '#ffffff',
                    borderColor: '#b45309',
                    padding: '9px 12px',
                    fontSize: '12.5px',
                    fontWeight: 750
                  }}
                >
                  {maintSubmitting ? 'Updating...' : (selectedTicket.maintenanceState?.active ? 'Update Maintenance Details' : 'Send Vehicle to Maintenance')}
                </button>
              </div>

              {/* Right: Swap Free Car */}
              <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '14px' }}>
                <div style={{ fontSize: '13px', fontWeight: 800, color: '#0f172a', marginBottom: '4px' }}>
                  2. Swap Free Unassigned Car ({availableSwapVehicles.length} free)
                </div>
                <div style={{ fontSize: '11.5px', color: '#64748b', marginBottom: '12px' }}>
                  Only unassigned free cars are shown. Driver&apos;s lease &amp; daily invoices continue continuously.
                </div>

                <div style={{ marginBottom: '12px' }}>
                  <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>
                    Search &amp; Select Free Vehicle
                  </label>
                  <div style={{ position: 'relative', marginBottom: '8px' }}>
                    <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
                    <input
                      type="text"
                      placeholder="Search vehicle no. or model (e.g. 7335, DL52, WagonR)..."
                      value={swapSearchQuery}
                      onChange={(e) => setSwapSearchQuery(e.target.value)}
                      style={{
                        width: '100%',
                        padding: '8px 28px 8px 30px',
                        borderRadius: '8px',
                        border: '1px solid #cbd5e1',
                        fontSize: '12.5px',
                        background: '#ffffff',
                        boxSizing: 'border-box'
                      }}
                    />
                    {swapSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setSwapSearchQuery('')}
                        style={{
                          position: 'absolute',
                          right: '8px',
                          top: '50%',
                          transform: 'translateY(-50%)',
                          border: 'none',
                          background: 'transparent',
                          color: '#64748b',
                          cursor: 'pointer',
                          fontSize: '13px',
                          padding: 0
                        }}
                      >
                        ✕
                      </button>
                    )}
                  </div>

                  {(() => {
                    const q = swapSearchQuery.trim().toLowerCase();
                    const baseList =
                      selectedTicket.swapAssignment?.active &&
                      !availableSwapVehicles.some((v) => v.registration === selectedTicket.swapAssignment.vehicleRegistration)
                        ? [
                            {
                              id: 'current-swap',
                              registration: selectedTicket.swapAssignment.vehicleRegistration,
                              model: selectedTicket.swapAssignment.vehicleModel,
                              type: selectedTicket.swapAssignment.vehicleType || 'EV',
                              isCurrentSwap: true
                            },
                            ...availableSwapVehicles
                          ]
                        : availableSwapVehicles;
                    const filteredList = q
                      ? baseList.filter(
                          (v) =>
                            String(v.registration || '').toLowerCase().includes(q) ||
                            String(v.model || '').toLowerCase().includes(q) ||
                            String(v.type || '').toLowerCase().includes(q)
                        )
                      : baseList;

                    return (
                      <div style={{
                        maxHeight: '165px',
                        overflowY: 'auto',
                        border: '1px solid #cbd5e1',
                        borderRadius: '8px',
                        background: '#ffffff'
                      }}>
                        {filteredList.length === 0 ? (
                          <div style={{ padding: '12px', textAlign: 'center', fontSize: '12px', color: '#64748b' }}>
                            No free unassigned vehicle matches &ldquo;{swapSearchQuery}&rdquo;
                          </div>
                        ) : (
                          filteredList.map((v) => {
                            const selected = swapSelectedPlate === v.registration;
                            return (
                              <button
                                key={v.id || v.registration}
                                type="button"
                                onClick={() => setSwapSelectedPlate(v.registration)}
                                style={{
                                  width: '100%',
                                  textAlign: 'left',
                                  padding: '8px 10px',
                                  border: 'none',
                                  borderBottom: '1px solid #f1f5f9',
                                  background: selected ? '#ecfdf5' : '#ffffff',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  gap: '8px'
                                }}
                              >
                                <div>
                                  <span style={{ fontWeight: 800, fontSize: '12.5px', color: selected ? '#065f46' : '#0f172a' }}>
                                    {v.registration}
                                  </span>
                                  <span style={{ fontSize: '11.5px', color: '#64748b', marginLeft: '6px' }}>
                                    {v.model} ({v.type})
                                  </span>
                                </div>
                                {selected ? (
                                  <span style={{ fontSize: '11px', fontWeight: 800, color: '#059669' }}>✓ Selected</span>
                                ) : v.isCurrentSwap ? (
                                  <span style={{ fontSize: '10.5px', fontWeight: 700, color: '#0369a1' }}>Active Swap</span>
                                ) : null}
                              </button>
                            );
                          })
                        )}
                      </div>
                    );
                  })()}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '100px 1fr', gap: '8px', alignItems: 'end' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>Swap Days</label>
                    <input
                      type="number"
                      min="1"
                      max="60"
                      value={swapDurationDays}
                      onChange={(e) => setSwapDurationDays(e.target.value)}
                      style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px', boxSizing: 'border-box', background: '#ffffff' }}
                    />
                  </div>
                  <button
                    type="button"
                    className="btn small"
                    disabled={swapSubmitting || !swapSelectedPlate}
                    onClick={handleAssignSwapVehicle}
                    style={{
                      justifyContent: 'center',
                      background: '#059669',
                      color: '#ffffff',
                      borderColor: '#047857',
                      padding: '9px 12px',
                      fontSize: '12.5px',
                      fontWeight: 750,
                      opacity: (!swapSelectedPlate || swapSubmitting) ? 0.6 : 1
                    }}
                  >
                    {swapSubmitting ? 'Swapping...' : (selectedTicket.swapAssignment?.active ? 'Update Swap Car' : 'Assign Swap Car →')}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Inline Resolve Section */}
        {isResolving && !isResolved && (
          <div style={{
            background: '#f0fdf4',
            border: '1px solid #86efac',
            borderRadius: '12px',
            padding: '16px 18px',
            marginBottom: '16px'
          }}>
            <h3 style={{ margin: '0 0 10px', color: '#166534', fontSize: '14px', fontWeight: 800 }}>
              Resolve Ticket &amp; Release Vehicle
            </h3>
            <textarea
              style={{ width: '100%', minHeight: '64px', padding: '10px', borderRadius: '8px', border: '1px solid #bbf7d0', font: 'inherit', fontSize: '13px', boxSizing: 'border-box', background: '#ffffff' }}
              placeholder="Write resolution note (e.g. Repair completed, vehicle returned to driver)..."
              value={resolutionNote}
              onChange={(e) => setResolutionNote(e.target.value)}
            />
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', margin: '10px 0' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', cursor: 'pointer', fontWeight: 600 }}>
                <input type="checkbox" checked={driverConfirmed} onChange={(e) => setDriverConfirmed(e.target.checked)} />
                Driver confirmed resolution
              </label>
              {(selectedTicket.maintenanceState?.active || selectedTicket.swapAssignment?.active) && (
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#065f46', background: '#dcfce7', padding: '8px 10px', borderRadius: '8px' }}>
                  ✓ Resolving will automatically assign previous vehicle <strong>{selectedTicket.vehicle}</strong> back to <strong>{selectedTicket.driver}</strong>
                  {selectedTicket.swapAssignment?.active ? ` and return swap vehicle ${selectedTicket.swapAssignment.vehicleRegistration} to the Free Pool` : ''}.
                </div>
              )}
              {selectedTicket.maintenanceState?.active && (
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', cursor: 'pointer', fontWeight: 700, color: '#92400e' }}>
                  <input type="checkbox" checked={releaseMaintenanceCheck} onChange={(e) => setReleaseMaintenanceCheck(e.target.checked)} />
                  Auto-assign {selectedTicket.vehicle} back to {selectedTicket.driver} &amp; clear Workshop lock
                </label>
              )}
              {selectedTicket.swapAssignment?.active && (
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', cursor: 'pointer', fontWeight: 700, color: '#065f46' }}>
                  <input type="checkbox" checked={releaseSwapCheck} onChange={(e) => setReleaseSwapCheck(e.target.checked)} />
                  Return swap vehicle {selectedTicket.swapAssignment.vehicleRegistration} back to Free Pool ({selectedTicket.swapAssignment.daysUsed || 1} day(s) used)
                </label>
              )}
            </div>
            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
              <button type="button" className="btn small" onClick={() => setIsResolving(false)}>Cancel</button>
              <button type="button" className="btn small green" onClick={handleResolveTicket}>Confirm &amp; Close Ticket</button>
            </div>
          </div>
        )}

        {/* Inline Resolve Section end */}
      </div>
    );
  }

  return (
    <div className="escalation-master-stage">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="sikhar-toast-notification">
          <span>{toastMessage}</span>
          <button onClick={() => setToastMessage(null)}>×</button>
        </div>
      )}

      {/* 1. Header Section */}
      <div className="esc-header-row" style={{ marginBottom: '16px' }}>
        <div className="esc-title-group" style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          {onBackToDashboard && (
            <button
              className="btn small"
              onClick={onBackToDashboard}
              title="Back to Dashboard"
              style={{ padding: '6px 10px', borderRadius: '8px', display: 'inline-flex', alignItems: 'center' }}
            >
              <ArrowLeft size={13} style={{ marginRight: '4px' }} />
              <span>Dashboard</span>
            </button>
          )}
          <h1 style={{ margin: 0, display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ color: '#ef3340', display: 'flex', alignItems: 'center' }}>
              <AlertTriangle size={22} />
            </span>
            Escalation Master
          </h1>
          <button
            className="btn primary small"
            onClick={() => handleOpenCreateModal('Vehicle Breakdown')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '7px 14px', borderRadius: '8px', fontWeight: 700 }}
          >
            <Plus size={14} />
            <span>+ Create Escalation</span>
          </button>
        </div>
      </div>

      {/* 2. Executive KPI Cards Grid */}
      <div className="esc-kpis-grid">
        <div
          className={`esc-kpi-card ${statusFilter === 'all' && priorityFilter === 'all' ? 'active-filter' : ''}`}
          onClick={() => { setStatusFilter('all'); setPriorityFilter('all'); }}
        >
          <div className="esc-kpi-top">
            <span className="esc-kpi-label">OPEN TICKETS</span>
            <div className="esc-kpi-icon-wrap" style={{ background: '#fee2e2', color: '#dc2626' }}>
              <AlertTriangle size={15} />
            </div>
          </div>
          <div className="esc-kpi-num" style={{ color: '#dc2626' }}>{kpis.openTickets}</div>
          <div className="esc-kpi-sub">Currently requiring action</div>
        </div>

        <div
          className={`esc-kpi-card ${priorityFilter === 'P1' ? 'active-filter' : ''}`}
          onClick={() => setPriorityFilter(priorityFilter === 'P1' ? 'all' : 'P1')}
        >
          <div className="esc-kpi-top">
            <span className="esc-kpi-label">P1 CRITICAL</span>
            <div className="esc-kpi-icon-wrap" style={{ background: '#fee2e2', color: '#b91c1c' }}>
              <Shield size={15} />
            </div>
          </div>
          <div className="esc-kpi-num" style={{ color: '#b91c1c' }}>{kpis.p1Critical}</div>
          <div className="esc-kpi-sub">Immediate attention (1h SLA)</div>
        </div>

        <div
          className={`esc-kpi-card ${slaBreachedFilter ? 'active-filter' : ''}`}
          onClick={() => { setStatusFilter('all'); setSlaBreachedFilter(prev => !prev); }}
        >
          <div className="esc-kpi-top">
            <span className="esc-kpi-label">SLA BREACHED</span>
            <div className="esc-kpi-icon-wrap" style={{ background: '#fef3c7', color: '#d97706' }}>
              <Clock size={15} />
            </div>
          </div>
          <div className="esc-kpi-num" style={{ color: '#d97706' }}>{kpis.slaBreached}</div>
          <div className="esc-kpi-sub">Past resolution target</div>
        </div>

        <div
          className={`esc-kpi-card ${statusFilter === 'resolved' ? 'active-filter' : ''}`}
          onClick={() => setStatusFilter(statusFilter === 'resolved' ? 'all' : 'resolved')}
        >
          <div className="esc-kpi-top">
            <span className="esc-kpi-label">RESOLVED TODAY</span>
            <div className="esc-kpi-icon-wrap" style={{ background: '#ecfdf5', color: '#059669' }}>
              <CheckCircle2 size={15} />
            </div>
          </div>
          <div className="esc-kpi-num" style={{ color: '#059669' }}>{kpis.resolvedToday}</div>
          <div className="esc-kpi-sub">Closed successfully</div>
        </div>
      </div>

      {/* 3. Compact Filter & Search Toolbar */}
      <div className="esc-filter-hub">
        <div className="esc-search-tabs-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <div className="esc-search-input-wrap">
              <Search size={14} className="esc-search-icon" />
              <input
                type="text"
                className="esc-search-input"
                placeholder="Search ticket ID, driver, plate..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery && (
                <button className="esc-search-clear" onClick={() => setSearchQuery('')}>✕</button>
              )}
            </div>

            <div className="esc-select-wrap">
              <select
                className="esc-select-custom"
                style={{ height: '36px', fontSize: '12px', paddingRight: '26px' }}
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
              >
                <option value="all">All Priorities</option>
                <option value="P1">P1 — Critical (1h SLA)</option>
                <option value="P2">P2 — High (4h SLA)</option>
                <option value="P3">P3 — Normal (24h SLA)</option>
              </select>
              <ChevronDown size={13} className="esc-select-arrow" />
            </div>

            <div className="esc-select-wrap">
              <select
                className="esc-select-custom"
                style={{ height: '36px', fontSize: '12px', paddingRight: '26px' }}
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
              >
                <option value="all">All Categories</option>
                <option value="Vehicle Maintenance / Repair">Vehicle Maintenance / Repair</option>
                <option value="Vehicle Breakdown">Vehicle Breakdown</option>
                <option value="Vehicle Mechanical / Battery">Vehicle Mechanical / Battery</option>
                <option value="Wallet / Deduction">Wallet / Deduction</option>
                <option value="Payment / Earnings">Payment / Earnings</option>
                <option value="Driver Safety">Driver Safety</option>
                <option value="Vehicle Assignment">Vehicle Assignment</option>
                <option value="Lease / Agreement">Lease / Agreement</option>
                <option value="Maintenance">Maintenance</option>
                <option value="Compliance">Compliance</option>
                <option value="Other">Other</option>
              </select>
              <ChevronDown size={13} className="esc-select-arrow" />
            </div>

            {(searchQuery || statusFilter !== 'all' || priorityFilter !== 'all' || categoryFilter !== 'all' || slaBreachedFilter) && (
              <button
                className="btn small"
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('all');
                  setPriorityFilter('all');
                  setCategoryFilter('all');
                  setSlaBreachedFilter(false);
                }}
                style={{
                  fontSize: '11px',
                  borderRadius: '7px',
                  color: '#ef4444',
                  borderColor: '#fca5a5',
                  background: '#fff5f5',
                  height: '34px'
                }}
              >
                ✕ Reset
              </button>
            )}
          </div>

          <div className="esc-status-tabs" style={{ flexWrap: 'wrap' }}>
            {[
              { id: 'all', label: 'All', count: statusCounts.all },
              { id: 'open', label: 'Open', count: statusCounts.open },
              { id: 'in review', label: 'In Review', count: statusCounts.inReview },
              { id: 'waiting for driver', label: 'Waiting', count: statusCounts.waiting },
              { id: 'resolved', label: 'Resolved', count: statusCounts.resolved }
            ].map(tab => (
              <button
                key={tab.id}
                type="button"
                className={`esc-status-tab-btn ${statusFilter === tab.id ? 'active' : ''}`}
                style={{ padding: '5px 10px', fontSize: '11.5px' }}
                onClick={() => setStatusFilter(tab.id)}
              >
                <span>{tab.label}</span>
                <span className="badge">{tab.count}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 4. Tickets Data Table Card */}
      <div className="esc-table-card">
        <div style={{ overflowX: 'auto' }}>
          <table className="esc-data-table">
            <thead>
              <tr>
                <th>TICKET</th>
                <th>DRIVER</th>
                <th>VEHICLE</th>
                <th>CATEGORY</th>
                <th>PRIORITY</th>
                <th>STATUS</th>
                <th>OWNER &amp; TEAM</th>
                <th>SLA TRACKER</th>
                <th>CONNECTED MODULE</th>
                <th>PROBLEM SUMMARY</th>
                <th style={{ textAlign: 'right' }}>ACTION</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="11" style={{ textAlign: 'center', padding: '42px', color: '#64748b' }}>
                    Syncing escalation records with central registry...
                  </td>
                </tr>
              ) : tickets.length === 0 ? (
                <tr>
                  <td colSpan="11" style={{ textAlign: 'center', padding: '48px', color: '#64748b' }}>
                    <div style={{ fontSize: '32px', marginBottom: '8px' }}>📂</div>
                    <strong style={{ fontSize: '14px', color: '#0f172a' }}>No escalation tickets match the active filters.</strong>
                    <div style={{ marginTop: '6px', fontSize: '12px' }}>
                      Try clearing filters or search query to view all records.
                    </div>
                  </td>
                </tr>
              ) : (
                tickets.map(ticket => (
                  <tr
                    key={ticket.id}
                    onClick={() => setSelectedTicket(ticket)}
                    style={{ cursor: 'pointer' }}
                  >
                    {/* Ticket Cell */}
                    <td>
                      <span className="esc-ticket-pill">{ticket.id}</span>
                      {ticket.source && (
                        <div style={{ fontSize: '9.5px', color: '#64748b', marginTop: '3px', fontWeight: 600 }}>
                          {ticket.source}
                        </div>
                      )}
                    </td>

                    {/* Driver Cell */}
                    <td>
                      <div style={{ fontWeight: 700, color: '#0f172a', fontSize: '12.5px' }}>{ticket.driver}</div>
                      <div style={{ fontSize: '10.5px', color: '#64748b', display: 'flex', alignItems: 'center', gap: '3px', marginTop: '1px' }}>
                        <Phone size={10} />
                        <span>{ticket.driverPhone || '—'}</span>
                      </div>
                    </td>

                    {/* Vehicle Cell */}
                    <td className="esc-veh-cell">
                      <div className="esc-hsrp-badge">
                        <span className="ind">IND</span>
                        <span className="plate">{ticket.vehicle || '—'}</span>
                      </div>
                      <div className="model-text" title={ticket.vehicleModel || 'TATA TIGOR EV'}>
                        {ticket.vehicleModel || 'TATA TIGOR EV'}
                      </div>
                      {ticket.maintenanceState?.active && (
                        <div style={{
                          marginTop: '4px',
                          display: 'inline-block',
                          fontSize: '10px',
                          fontWeight: 800,
                          background: '#fef3c7',
                          color: '#b45309',
                          border: '1px solid #fcd34d',
                          padding: '1px 6px',
                          borderRadius: '4px'
                        }}>
                          🔧 In {ticket.maintenanceState.severity} Maint. ({ticket.maintenanceState.estimatedDays}d)
                        </div>
                      )}
                      {ticket.swapAssignment?.active && (
                        <div style={{
                          marginTop: '3px',
                          display: 'inline-block',
                          fontSize: '10px',
                          fontWeight: 800,
                          background: '#dcfce7',
                          color: '#15803d',
                          border: '1px solid #86efac',
                          padding: '1px 6px',
                          borderRadius: '4px'
                        }}>
                          🚗 Swap: {ticket.swapAssignment.vehicleRegistration} · Day {ticket.swapAssignment.daysUsed || 1}/{ticket.swapAssignment.durationDays}
                        </div>
                      )}
                    </td>

                    {/* Category Cell */}
                    <td>
                      <span
                        style={{
                          background: '#f1f5f9',
                          color: '#334155',
                          border: '1px solid #e2e8f0',
                          borderRadius: '6px',
                          padding: '3px 8px',
                          fontSize: '11px',
                          fontWeight: 650,
                          whiteSpace: 'nowrap'
                        }}
                      >
                        {ticket.category}
                      </span>
                      {ticket.maintenanceType && (
                        <div style={{
                          marginTop: '4px',
                          fontSize: '10px',
                          fontWeight: 800,
                          color: ticket.maintenanceType === 'Major' ? '#b91c1c' : '#1d4ed8'
                        }}>
                          {ticket.maintenanceType} Issue
                        </div>
                      )}
                    </td>

                    {/* Priority Cell */}
                    <td>{renderPriorityBadge(ticket.priority)}</td>

                    {/* Status Cell */}
                    <td>{renderStatusBadge(ticket.status)}</td>

                    {/* Owner & Team */}
                    <td>
                      <div style={{ fontWeight: 700, color: '#0f172a' }}>{ticket.owner}</div>
                      <div style={{ fontSize: '10px', color: '#64748b' }}>{ticket.team}</div>
                    </td>

                    {/* SLA Tracker */}
                    <td>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          fontSize: '11px',
                          fontWeight: 750,
                          color: ticket.slaBreached ? '#dc2626' : ticket.priority === 'P1' ? '#d97706' : '#059669',
                          background: ticket.slaBreached ? '#fee2e2' : ticket.priority === 'P1' ? '#fef3c7' : '#ecfdf5',
                          padding: '3px 8px',
                          borderRadius: '6px'
                        }}
                      >
                        <Clock size={11} />
                        <span>{ticket.sla}</span>
                      </span>
                    </td>

                    {/* Connected Module Action Link */}
                    <td>
                      {renderConnectedModulePill(ticket)}
                    </td>

                    {/* Problem Summary (Max Clean 2-Line Clamping) */}
                    <td style={{ maxWidth: '300px' }}>
                      <div
                        style={{
                          fontSize: '11.5px',
                          color: '#334155',
                          lineHeight: '1.45',
                          display: '-webkit-box',
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: 'vertical',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis'
                        }}
                        title={ticket.problem}
                      >
                        {ticket.problem}
                      </div>
                      {ticket.location && (
                        <div style={{ fontSize: '10.5px', color: '#64748b', marginTop: '3px', display: 'flex', alignItems: 'center', gap: '3px' }}>
                          <MapPin size={10} style={{ color: '#94a3b8' }} />
                          <span>{ticket.location}</span>
                        </div>
                      )}
                    </td>

                    {/* Action Button */}
                    <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                      <button
                        className="esc-action-btn"
                        onClick={() => setSelectedTicket(ticket)}
                      >
                        <span>View Details</span>
                        <span style={{ fontSize: '13px', lineHeight: 1 }}>→</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Blueprint Operational Rule Notice */}
      <div className="notice" style={{ marginTop: '16px', borderRadius: '10px', padding: '12px 16px' }}>
        <strong>ⓘ SIKHAR System Blueprint — Escalation Policy:</strong>
        <div style={{ marginTop: '4px', lineHeight: '1.5' }}>
          Repeated telemetry checks reuse existing open tickets. A vehicle breakdown does not automatically suspend its driver.
          Vehicles in maintenance remain locked and cannot be assigned.
          Every escalation remains strictly linked to driver, vehicle, category, priority, owner, evidence, and audit logs.
        </div>
      </div>

      {/* ========================================================
          6. CREATE ESCALATION MODAL
          ======================================================== */}
      {isCreateModalOpen && (
        <div className="modalback" onClick={() => setIsCreateModalOpen(false)}>
          <div
            className="modal"
            style={{ width: 'min(720px, 92vw)', borderRadius: '14px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <button className="close" onClick={() => setIsCreateModalOpen(false)}>×</button>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px', flexWrap: 'wrap', gap: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ color: '#ef3340', display: 'flex' }}><AlertTriangle size={20} /></span>
                <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 850 }}>
                  Create Escalation Ticket
                </h2>
              </div>
              <button
                type="button"
                className="btn small secondary"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: '#f0f9ff', color: '#0284c7', borderColor: '#bae6fd', fontWeight: 700 }}
                onClick={() => setShowOcrModal(true)}
                title="Scan Traffic Challan or Incident Receipt with AI OCR"
              >
                <Scan size={14} color="#0284c7" />
                <span>📷 Scan Challan / Proof (AI OCR)</span>
              </button>
            </div>
            <div className="sub" style={{ marginBottom: '14px' }}>
              Log a problem, exception or operational issue with assigned SLA clock and routing.
            </div>

            <form onSubmit={handleCreateSubmit}>
              <div className="grid2">
                <div className="field">
                  <label>Driver Full Name *</label>
                  <input
                    type="text"
                    required
                    value={createForm.driver}
                    onChange={(e) => setCreateForm({ ...createForm, driver: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Driver Phone Number</label>
                  <input
                    type="text"
                    value={createForm.driverPhone}
                    onChange={(e) => setCreateForm({ ...createForm, driverPhone: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid2">
                <div className="field">
                  <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>Vehicle Registration Number *</span>
                    {matchedVehicleInfo && (
                      <span style={{ fontSize: '10.5px', color: '#16a34a', fontWeight: 700 }}>
                        ✓ Plate Recognized
                      </span>
                    )}
                  </label>
                  <input
                    type="text"
                    required
                    list="fleet-registration-list"
                    placeholder="e.g. HR55BD6737, DL52GD6605..."
                    value={createForm.vehicle}
                    onChange={(e) => handleVehicleChange(e.target.value)}
                    style={{ textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.5px' }}
                  />
                  <datalist id="fleet-registration-list">
                    {fleetVehicles.map(v => (
                      <option key={v.registration || v.id} value={v.registration}>
                        {v.registration} · {v.model} ({v.driver || 'No Driver'}) — {v.status}
                      </option>
                    ))}
                  </datalist>

                  {/* Auto-fill indicator tag */}
                  {matchedVehicleInfo && (
                    <div className={`esc-auto-pill ${matchedVehicleInfo.isMaintenance ? 'warn' : ''}`}>
                      {matchedVehicleInfo.isMaintenance ? (
                        <span>⚠️ <strong>{matchedVehicleInfo.model}</strong> is At Workshop / Maintenance (Locked for Assignment).</span>
                      ) : (
                        <span>✓ Auto-populated: <strong>{matchedVehicleInfo.model}</strong> · Driver: {matchedVehicleInfo.driver || 'Unassigned'}</span>
                      )}
                    </div>
                  )}
                </div>

                <div className="field">
                  <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>Vehicle Model / Powertrain</span>
                    <span style={{ fontSize: '10px', color: matchedVehicleInfo ? '#16a34a' : '#64748b', fontWeight: 650 }}>
                      {matchedVehicleInfo ? '● Auto-filled from Registry' : 'Editable'}
                    </span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. TATA TIGOR EV XPRESS T"
                    value={createForm.vehicleModel}
                    onChange={(e) => setCreateForm({ ...createForm, vehicleModel: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid2">
                <div className="field">
                  <label>Escalation Category *</label>
                  <AdminOptionSelect
                    group="escalation_category"
                    value={createForm.category}
                    onChange={(e) => {
                      const cat = e.target.value;
                      setCreateForm({
                        ...createForm,
                        category: cat,
                        priority: cat === 'Vehicle Breakdown' || cat === 'Driver Safety' ? 'P1' : 'P2',
                        team: cat === 'Wallet / Deduction' ? 'Finance' : cat === 'Payment / Earnings' || cat === 'Lease / Agreement' ? 'Driver Support' : 'Fleet Operations'
                      });
                    }}
                  >
                    <option value="Vehicle Breakdown">Vehicle Breakdown</option>
                    <option value="Wallet / Deduction">Wallet / Deduction</option>
                    <option value="Payment / Earnings">Payment / Earnings</option>
                    <option value="Driver Safety">Driver Safety</option>
                    <option value="Vehicle Assignment">Vehicle Assignment</option>
                    <option value="Lease / Agreement">Lease / Agreement</option>
                    <option value="Maintenance">Maintenance</option>
                    <option value="Compliance">Compliance</option>
                    <option value="Other">Other</option>
                  </AdminOptionSelect>
                </div>

                <div className="field">
                  <label>Priority Level *</label>
                  <AdminOptionSelect
                    group="escalation_priority"
                    value={createForm.priority}
                    onChange={(e) => setCreateForm({ ...createForm, priority: e.target.value })}
                  >
                    <option value="P1">P1 — Critical (1 Hour SLA)</option>
                    <option value="P2">P2 — High (4 Hours SLA)</option>
                    <option value="P3">P3 — Normal (24 Hours SLA)</option>
                  </AdminOptionSelect>
                </div>
              </div>

              {/* Problem Details Textarea (User Explicit Request) */}
              <div className="field">
                <label>Problem Statement &amp; Issue Details *</label>
                <textarea
                  required
                  style={{
                    width: '100%',
                    minHeight: '88px',
                    padding: '10px',
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                    font: 'inherit',
                    fontSize: '12px'
                  }}
                  placeholder="Write clear description of what happened, symptoms, error codes, driver complaints, or mechanical/financial faults..."
                  value={createForm.problem}
                  onChange={(e) => setCreateForm({ ...createForm, problem: e.target.value })}
                />
              </div>

              <div className="field">
                <label>Operational Impact</label>
                <input
                  type="text"
                  placeholder="e.g. Passenger trip canceled, vehicle stuck off-road, charging hold failed"
                  value={createForm.impact}
                  onChange={(e) => setCreateForm({ ...createForm, impact: e.target.value })}
                />
              </div>

              <div className="grid2">
                <div className="field">
                  <label>Current Location / Yard</label>
                  <input
                    type="text"
                    value={createForm.location}
                    onChange={(e) => setCreateForm({ ...createForm, location: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Assign Team</label>
                  <AdminOptionSelect
                    group="escalation_team"
                    value={createForm.team}
                    onChange={(e) => setCreateForm({ ...createForm, team: e.target.value })}
                  >
                    <option value="Fleet Operations">Fleet Operations</option>
                    <option value="Finance">Finance</option>
                    <option value="Maintenance">Maintenance</option>
                    <option value="Driver Support">Driver Support</option>
                  </AdminOptionSelect>
                </div>
              </div>

              <div className="notice" style={{ marginTop: '12px' }}>
                ⓘ Creating this ticket records the event, initiates the <strong>{createForm.priority}</strong> SLA timer, and links the incident to driver and vehicle records.
              </div>

              <div className="modal-foot" style={{ marginTop: '18px' }}>
                <button type="button" className="btn" onClick={() => setIsCreateModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn primary">
                  Create Escalation Ticket
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* AI Challan & Incident Document OCR Scanner Modal */}
      <DocumentOcrScannerModal
        isOpen={showOcrModal}
        onClose={() => setShowOcrModal(false)}
        targetDocType="challan"
        title="Traffic Challan & Incident Slip AI OCR Scanner"
        onDataExtracted={handleOcrExtracted}
      />
    </div>
  );
}
