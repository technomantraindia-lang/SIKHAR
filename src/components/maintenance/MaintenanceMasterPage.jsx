import React, { useState, useEffect, useCallback } from 'react';
import {
  Wrench,
  Search,
  Plus,
  CheckCircle2,
  X,
  ChevronRight,
  Receipt,
  RefreshCw,
  Award,
  CreditCard,
  Scan
} from '../common/Icons';
import DocumentOcrScannerModal from '../common/DocumentOcrScannerModal';
import {
  fetchMaintenanceApi,
  createJobCardApi,
  updateJobCardApi,
  advanceMaintenanceStageApi,
  approveEstimateApi,
  submitQcApi,
  verifyMaintenanceBillApi,
  recordMaintenancePaymentApi,
  releaseVehicleApi,
  fetchFleetTowerApi
} from '../../services/api';
import AdminOptionSelect from '../common/AdminOptionSelect';

const PIPELINE_STAGES = [
  { index: 1, key: 'service-due', name: 'Service Due', label: '1 · Service Due' },
  { index: 2, key: 'job-card', name: 'Job Card Created', label: '2 · Job Card' },
  { index: 3, key: 'workshop', name: 'At Workshop', label: '3 · At Workshop' },
  { index: 4, key: 'estimate', name: 'Estimate Approval', label: '4 · Estimate Approval' },
  { index: 5, key: 'work', name: 'Work In Progress', label: '5 · Work In Progress' },
  { index: 6, key: 'qc', name: 'QC & Completion', label: '6 · QC & Completion' },
  { index: 7, key: 'bill', name: 'Final Bill Verification', label: '7 · Bill Verification' },
  { index: 8, key: 'payment', name: 'Vendor Payment', label: '8 · Vendor Payment' },
  { index: 9, key: 'closure', name: 'Job Card Closure', label: '9 · Job Card Closure' },
  { index: 10, key: 'ready', name: 'Ready to Deploy', label: '10 · Ready to Deploy' }
];

const INITIAL_CREATE_FORM = {
  vehicle: '',
  vehicleModel: '',
  driver: '',
  driverPhone: '',
  serviceType: 'Periodic Scheduled Maintenance',
  priority: 'Normal',
  workshop: '',
  odometer: '',
  expectedCompletion: 'Within 48 Hours',
  estimateAmount: '',
  initialStageIndex: 2,
  complaint: ''
};

const WORKSHOP_SUGGESTIONS = [
  'ABC Motors · Okhla Authorized Hub',
  'Sai Motors · Gurgaon Central',
  'Tata Authorized Service · Sector 34',
  'Sikhar In-House Yard Maintenance'
];

export default function MaintenanceMasterPage({ onNavigate: _onNavigate, onBackToDashboard }) {
  const [loading, setLoading] = useState(true);
  const [_error, setError] = useState(null);
  const [allJobCards, setAllJobCards] = useState([]);
  const [stages, setStages] = useState([]);
  const [selectedStageFilter, setSelectedStageFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [vehicleFilter, setVehicleFilter] = useState('all');
  const [toastMessage, setToastMessage] = useState(null);

  // Fleet list for vehicle auto-fill
  const [fleetVehicles, setFleetVehicles] = useState([]);

  // Active Job Card Detail Modal
  const [selectedJobCard, setSelectedJobCard] = useState(null);

  // Action Modals State
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isEstimateModalOpen, setIsEstimateModalOpen] = useState(false);
  const [isQcModalOpen, setIsQcModalOpen] = useState(false);
  const [isBillModalOpen, setIsBillModalOpen] = useState(false);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [isReleaseModalOpen, setIsReleaseModalOpen] = useState(false);
  const [activeActionTarget, setActiveActionTarget] = useState(null);
  const [updatingStageId, setUpdatingStageId] = useState(null);

  // Step-by-step Create / Edit Job Card Wizard state
  const [editingJobId, setEditingJobId] = useState(null);
  const [createStep, setCreateStep] = useState(1);
  const [createError, setCreateError] = useState('');
  const [vehiclePickerSearch, setVehiclePickerSearch] = useState('');
  const [creatingJob, setCreatingJob] = useState(false);

  // Forms
  const [createForm, setCreateForm] = useState(INITIAL_CREATE_FORM);

  const [estimateForm, setEstimateForm] = useState({
    labour: 1800,
    parts: 3500,
    approvedBy: 'Operations Manager',
    note: 'Approved for scheduled maintenance'
  });

  const [qcForm, setQcForm] = useState({
    testDrivePassed: true,
    technician: 'Amit · Senior Lead Technician',
    completedOdo: '30,015 km',
    qcNotes: 'All scheduled jobs verified; road test passed; battery SOH at 95%.'
  });

  const [billForm, setBillForm] = useState({
    invoiceNo: 'ABC/INV/2026/8942',
    billedAmount: 6254,
    invoiceDate: '16 Oct 2026'
  });

  const [showMaintenanceOcrModal, setShowMaintenanceOcrModal] = useState(false);

  const handleMaintenanceOcrExtracted = (extracted) => {
    if (!extracted) return;
    if (isBillModalOpen) {
      setBillForm(prev => ({
        ...prev,
        invoiceNo: extracted.invoiceNumber || prev.invoiceNo,
        billedAmount: Number(extracted.totalAmount) || prev.billedAmount
      }));
    } else if (isCreateModalOpen) {
      setCreateForm(prev => ({
        ...prev,
        vehicle: extracted.registration || prev.vehicle,
        workshop: extracted.workshopName || prev.workshop,
        driver: extracted.name || prev.driver
      }));
    }
    showToast(`✓ Workshop Document Scanned: Extracted ${extracted.docType || 'Invoice'} details.`);
  };

  const [paymentForm, setPaymentForm] = useState({
    method: 'Bank Transfer / NEFT',
    utr: 'UTR-20261016-ABC8942',
    amount: 6254
  });

  const [releaseForm, setReleaseForm] = useState({
    nextServiceKm: '40,000 km',
    nextServiceDate: '16 Jan 2027',
    closureNotes: 'Maintenance completed, bill paid, quality check verified and vehicle cleared for road deployment.'
  });

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3800);
  };

  const openCreateWizard = () => {
    setEditingJobId(null);
    setCreateForm(INITIAL_CREATE_FORM);
    setCreateStep(1);
    setCreateError('');
    setVehiclePickerSearch('');
    setIsCreateModalOpen(true);
  };

  const openEditWizard = (job) => {
    if (!job) return;
    setEditingJobId(job.id);
    setCreateForm({
      vehicle: job.vehicle || '',
      vehicleModel: job.vehicleModel || '',
      driver: job.driver && job.driver !== 'Unassigned' ? job.driver : '',
      driverPhone: job.driverPhone || '',
      serviceType: job.serviceType || 'Periodic Scheduled Maintenance',
      priority: job.priority || 'Normal',
      workshop: job.workshop || '',
      odometer: job.odometer || '',
      expectedCompletion: job.expectedCompletion || 'Within 48 Hours',
      estimateAmount: job.estimate ? String(job.estimate.total ?? ((Number(job.estimate.labour) || 0) + (Number(job.estimate.parts) || 0))) : '',
      initialStageIndex: Number(job.stageIndex) || 2,
      complaint: job.complaint || ''
    });
    setCreateStep(1);
    setCreateError('');
    setVehiclePickerSearch(job.vehicle || '');
    setIsCreateModalOpen(true);
  };

  const handleStageChange = async (job, nextStageIndex) => {
    const targetIdx = Number(nextStageIndex);
    if (!job || !targetIdx || targetIdx === job.stageIndex) return;
    try {
      setUpdatingStageId(job.id);
      const res = await advanceMaintenanceStageApi(job.id, { targetStageIndex: targetIdx });
      showToast(res.message || `Updated ${job.id} status to ${res.jobCard?.stageName || `Stage ${targetIdx}`}.`);
      if (selectedJobCard?.id === job.id && res.jobCard) {
        setSelectedJobCard(res.jobCard);
      }
      await loadMaintenance();
    } catch (err) {
      alert(`Failed to update status: ${err.message}`);
    } finally {
      setUpdatingStageId(null);
    }
  };

  // Load All Maintenance Records
  const loadMaintenance = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetchMaintenanceApi({});
      if (res && res.jobCards) {
        setAllJobCards(res.jobCards);
        if (res.stages) setStages(res.stages);
      }
    } catch (err) {
      console.error('Failed to load maintenance records:', err);
      setError(err.message || 'Failed to load maintenance records.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMaintenance();
  }, [loadMaintenance]);

  // Load Fleet Vehicles for auto-fill
  useEffect(() => {
    async function loadFleet() {
      try {
        const fleetData = await fetchFleetTowerApi('all');
        if (fleetData && fleetData.vehicles) {
          setFleetVehicles(fleetData.vehicles);
        }
      } catch (e) {
        console.warn('Could not load fleet registry:', e);
      }
    }
    loadFleet();
  }, []);

  // Handle vehicle selection in Create Job Card
  const handleVehicleSelect = (val) => {
    const matched = fleetVehicles.find(
      v => (v.registration || v.id || '').toUpperCase().replace(/\s+/g, '') === val.toUpperCase().replace(/\s+/g, '')
    );
    if (matched) {
      setCreateForm(prev => ({
        ...prev,
        vehicle: matched.registration || matched.id,
        vehicleModel: matched.model || prev.vehicleModel,
        driver: matched.driver && matched.driver !== 'Unassigned' ? matched.driver : prev.driver,
        driverPhone: matched.driverPhone && matched.driverPhone !== '—' ? matched.driverPhone : prev.driverPhone,
        odometer: matched.odometer || prev.odometer,
        batteryLevel: matched.battery || prev.batteryLevel
      }));
    } else {
      setCreateForm(prev => ({ ...prev, vehicle: val }));
    }
  };

  // Derived Dynamic Counts (Always 100% in sync)
  const counts = {
    all: allJobCards.length,
    serviceDue: allJobCards.filter(c => c.stageIndex === 1).length,
    jobCards: allJobCards.filter(c => c.stageIndex === 2).length,
    workshop: allJobCards.filter(c => c.status === 'At Workshop' || (c.stageIndex >= 3 && c.stageIndex <= 5)).length,
    qc: allJobCards.filter(c => c.stageIndex === 6).length,
    billing: allJobCards.filter(c => c.stageIndex === 7 || c.stageIndex === 8).length,
    closure: allJobCards.filter(c => c.stageIndex === 9).length,
    ready: allJobCards.filter(c => c.stageIndex === 10 || c.status === 'Ready to Deploy').length
  };

  const availableVehicles = Array.from(new Set(allJobCards.map(c => c.vehicle))).filter(Boolean).sort();

  // Smart Filter Logic
  const filteredJobs = allJobCards.filter(job => {
    // Stage Filter
    if (selectedStageFilter !== 'all') {
      if (selectedStageFilter === 'service-due' && job.stageIndex !== 1) return false;
      if (selectedStageFilter === 'job-card' && job.stageIndex !== 2) return false;
      if (selectedStageFilter === 'workshop' && (job.stageIndex < 3 || job.stageIndex > 5)) return false;
      if (selectedStageFilter === 'qc' && job.stageIndex !== 6) return false;
      if (selectedStageFilter === 'billing' && job.stageIndex !== 7 && job.stageIndex !== 8) return false;
      if (selectedStageFilter === 'closure' && job.stageIndex !== 9) return false;
      if (selectedStageFilter === 'ready' && job.stageIndex !== 10) return false;
    }

    // Vehicle Filter
    if (vehicleFilter !== 'all') {
      if ((job.vehicle || '').toUpperCase() !== vehicleFilter.toUpperCase()) return false;
    }

    // Search Query
    if (searchQuery.trim() !== '') {
      const q = searchQuery.toLowerCase().trim();
      const match =
        (job.id && job.id.toLowerCase().includes(q)) ||
        (job.vehicle && job.vehicle.toLowerCase().includes(q)) ||
        (job.driver && job.driver.toLowerCase().includes(q)) ||
        (job.workshop && job.workshop.toLowerCase().includes(q)) ||
        (job.serviceType && job.serviceType.toLowerCase().includes(q)) ||
        (job.complaint && job.complaint.toLowerCase().includes(q));
      if (!match) return false;
    }

    return true;
  });

  const handleTabChange = (stageKey) => {
    setSelectedStageFilter(stageKey);
    // Auto reset conflicting vehicle filter if 0 results
    if (stageKey !== 'all') {
      const matchingCount = allJobCards.filter(job => {
        let matchStage = false;
        if (stageKey === 'service-due') matchStage = job.stageIndex === 1;
        else if (stageKey === 'job-card') matchStage = job.stageIndex === 2;
        else if (stageKey === 'workshop') matchStage = job.stageIndex >= 3 && job.stageIndex <= 5;
        else if (stageKey === 'qc') matchStage = job.stageIndex === 6;
        else if (stageKey === 'billing') matchStage = job.stageIndex === 7 || job.stageIndex === 8;
        else if (stageKey === 'closure') matchStage = job.stageIndex === 9;
        else if (stageKey === 'ready') matchStage = job.stageIndex === 10;
        if (!matchStage) return false;

        if (vehicleFilter !== 'all' && (job.vehicle || '').toUpperCase() !== vehicleFilter.toUpperCase()) return false;
        return true;
      }).length;

      if (matchingCount === 0) {
        setVehicleFilter('all');
        setSearchQuery('');
      }
    }
  };

  // Actions
  const handleWizardNext = () => {
    setCreateError('');
    if (createStep === 1) {
      if (!String(createForm.vehicle || '').trim()) {
        setCreateError('Please select or enter a Vehicle Registration to continue.');
        return;
      }
      setCreateStep(2);
      return;
    }
    if (createStep === 2) {
      if (!String(createForm.serviceType || '').trim()) {
        setCreateError('Please choose a Service Type to continue.');
        return;
      }
      setCreateStep(3);
      return;
    }
    if (createStep === 3) {
      if (!String(createForm.workshop || '').trim()) {
        setCreateError('Please enter or pick a Workshop / Service Centre.');
        return;
      }
      if (!String(createForm.complaint || '').trim()) {
        setCreateError('Please enter the issue / repair scope details.');
        return;
      }
      setCreateStep(4);
    }
  };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    if (createStep < 4) {
      handleWizardNext();
      return;
    }
    try {
      setCreatingJob(true);
      setCreateError('');
      const payload = {
        ...createForm,
        vehicle: String(createForm.vehicle || '').toUpperCase().trim(),
        vehicleModel: createForm.vehicleModel || 'Fleet Vehicle',
        driver: createForm.driver || 'Unassigned',
        odometer: createForm.odometer || '0 km',
        estimateAmount: createForm.estimateAmount ? Number(createForm.estimateAmount) : undefined,
        initialStageIndex: Number(createForm.initialStageIndex) || 2
      };
      const res = editingJobId
        ? await updateJobCardApi(editingJobId, { ...payload, stageIndex: payload.initialStageIndex })
        : await createJobCardApi(payload);
      showToast(res.message || (editingJobId ? 'Job Card updated successfully!' : 'Job Card created successfully!'));
      if (editingJobId && selectedJobCard?.id === editingJobId && res.jobCard) {
        setSelectedJobCard(res.jobCard);
      }
      setIsCreateModalOpen(false);
      setEditingJobId(null);
      setCreateForm(INITIAL_CREATE_FORM);
      setCreateStep(1);
      loadMaintenance();
    } catch (err) {
      setCreateError(err.message || (editingJobId ? 'Error updating job card.' : 'Error creating job card.'));
    } finally {
      setCreatingJob(false);
    }
  };

  const handleApproveEstimateSubmit = async (e) => {
    e.preventDefault();
    if (!activeActionTarget) return;
    try {
      const res = await approveEstimateApi(activeActionTarget.id, estimateForm);
      showToast(res.message || 'Estimate approved. Work authorized.');
      setIsEstimateModalOpen(false);
      setActiveActionTarget(null);
      if (selectedJobCard?.id === activeActionTarget.id) setSelectedJobCard(res.jobCard);
      loadMaintenance();
    } catch (err) {
      alert(`Estimate approval failed: ${err.message}`);
    }
  };

  const handleQcSubmit = async (e) => {
    e.preventDefault();
    if (!activeActionTarget) return;
    try {
      const res = await submitQcApi(activeActionTarget.id, qcForm);
      showToast(res.message || 'QC recorded successfully.');
      setIsQcModalOpen(false);
      setActiveActionTarget(null);
      if (selectedJobCard?.id === activeActionTarget.id) setSelectedJobCard(res.jobCard);
      loadMaintenance();
    } catch (err) {
      alert(`QC submission failed: ${err.message}`);
    }
  };

  const handleBillSubmit = async (e) => {
    e.preventDefault();
    if (!activeActionTarget) return;
    try {
      const res = await verifyMaintenanceBillApi(activeActionTarget.id, billForm);
      showToast(res.message || 'Final bill verified and 3-way matched.');
      setIsBillModalOpen(false);
      setActiveActionTarget(null);
      if (selectedJobCard?.id === activeActionTarget.id) setSelectedJobCard(res.jobCard);
      loadMaintenance();
    } catch (err) {
      alert(`Bill verification failed: ${err.message}`);
    }
  };

  const handlePaymentSubmit = async (e) => {
    e.preventDefault();
    if (!activeActionTarget) return;
    try {
      const res = await recordMaintenancePaymentApi(activeActionTarget.id, paymentForm);
      showToast(res.message || 'Vendor payment reference saved.');
      setIsPaymentModalOpen(false);
      setActiveActionTarget(null);
      if (selectedJobCard?.id === activeActionTarget.id) setSelectedJobCard(res.jobCard);
      loadMaintenance();
    } catch (err) {
      alert(`Payment recording failed: ${err.message}`);
    }
  };

  const handleReleaseSubmit = async (e) => {
    e.preventDefault();
    if (!activeActionTarget) return;
    try {
      const res = await releaseVehicleApi(activeActionTarget.id, releaseForm);
      showToast(res.message || 'Vehicle released to Ready to Deploy!');
      setIsReleaseModalOpen(false);
      setActiveActionTarget(null);
      if (selectedJobCard?.id === activeActionTarget.id) setSelectedJobCard(res.jobCard);
      loadMaintenance();
    } catch (err) {
      alert(`Release failed: ${err.message}`);
    }
  };

  const _formatInr = (amt) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0
    }).format(amt || 0);
  };

  return (
    <div className="terminal-content maintenance-master-stage">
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

      {/* ========================================================
          1. TOP EXECUTIVE COMMAND HEADER
          ======================================================== */}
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
            <span className="breadcrumb-active">Maintenance Control Center</span>
          </div>
          <h1 className="executive-greeting" style={{ marginTop: '4px' }}>
            Maintenance Control Center
          </h1>
        </div>

        <div className="command-actions-row">
          <button
            type="button"
            className="btn primary"
            onClick={openCreateWizard}
          >
            <Plus size={15} />
            <span>+ Create Job Card</span>
          </button>
        </div>
      </div>

      {/* ========================================================
          2. CLEAN COMPACT FILTERS & SMALL SEARCH BAR
          ======================================================== */}
      <div className="vm-toolbar-container" style={{ padding: '12px 14px', gap: '10px', marginBottom: '16px' }}>
        {/* Compact Status Filter Pills */}
        <div
          className="vm-status-segmented-bar"
          style={{ paddingBottom: '10px', gap: '6px', flexWrap: 'wrap' }}
        >
          {[
            { id: 'all', label: 'All Jobs', count: counts.all },
            { id: 'service-due', label: 'Service Due', count: counts.serviceDue, isWarn: true },
            { id: 'workshop', label: 'At Workshop', count: counts.workshop },
            { id: 'qc', label: 'QC & Completion', count: counts.qc },
            { id: 'billing', label: 'Bills & Payments', count: counts.billing },
            { id: 'ready', label: 'Ready to Deploy', count: counts.ready, isLive: true }
          ].map(tab => {
            const isActive = selectedStageFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                className={`vm-status-tab ${isActive ? 'active' : ''}`}
                style={{
                  padding: '5px 10px',
                  fontSize: '12px',
                  gap: '6px',
                  minHeight: '30px',
                  borderRadius: '8px'
                }}
                onClick={() => handleTabChange(tab.id)}
              >
                {tab.isLive && <span className="pulse-dot green" />}
                {tab.isWarn && tab.count > 0 && <span className="pulse-dot amber" />}
                <span>{tab.label}</span>
                <span className="vm-tab-count" style={{ fontSize: '11px', padding: '1px 6px' }}>{tab.count}</span>
              </button>
            );
          })}
        </div>

        {/* Compact Search & Vehicle Filter Row */}
        <div className="vm-search-filter-row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <div
            className="vm-search-input-wrap"
            style={{ flex: '0 1 320px', minWidth: '220px', maxWidth: '320px', padding: '6px 11px', height: '36px' }}
          >
            <Search size={14} color="#94a3b8" style={{ flexShrink: 0 }} />
            <input
              type="text"
              placeholder="Search job ID, plate, driver..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{ border: 'none', background: 'transparent', outline: 'none', width: '100%', fontSize: '12px', color: '#0f172a' }}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#94a3b8', display: 'flex' }}
              >
                <X size={13} />
              </button>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {/* Vehicle Plate Filter */}
            <select
              className="search"
              style={{ height: '36px', fontSize: '12px', padding: '0 10px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#ffffff', fontWeight: 600, color: '#334155' }}
              value={vehicleFilter}
              onChange={(e) => setVehicleFilter(e.target.value)}
            >
              <option value="all">All Vehicles</option>
              {availableVehicles.map(v => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* ========================================================
          3. MAIN JOBS TABLE (TABLE ONLY)
          ======================================================== */}
      {loading ? (
        <div className="vm-empty-state-box">
          <RefreshCw size={24} className="spinning" style={{ margin: '0 auto 10px', color: '#1769ff' }} />
          <h4>Loading Fleet Maintenance Records...</h4>
          <p>Connecting to workshop job card registry and financial payable ledgers.</p>
        </div>
      ) : filteredJobs.length === 0 ? (
        <div className="vm-empty-state-box">
          <div style={{ fontSize: '32px', marginBottom: '8px' }}>🔧</div>
          <h4>No Maintenance Records Found</h4>
          <p>
            No maintenance jobs matched your active filter
            {selectedStageFilter !== 'all' ? ` for "${selectedStageFilter.toUpperCase()}"` : ''}
            {vehicleFilter !== 'all' ? ` and vehicle "${vehicleFilter}"` : ''}
            {searchQuery ? ` matching "${searchQuery}"` : ''}.
          </p>
          <button
            type="button"
            className="btn primary small"
            style={{ marginTop: '12px' }}
            onClick={() => { setSelectedStageFilter('all'); setVehicleFilter('all'); setSearchQuery(''); }}
          >
            Reset All Filters (Show All {allJobCards.length} Jobs)
          </button>
        </div>
      ) : (
        /* ================= EXECUTIVE TABLE VIEW ================= */
        <div className="terminal-panel fleet-table-panel" style={{ marginTop: '0', marginBottom: '24px' }}>
          <div className="table-responsive">
            <table className="terminal-data-table vehicle-master-table">
              <thead>
                <tr>
                  <th>Job Card &amp; Stage</th>
                  <th>Vehicle Registration</th>
                  <th>Assigned Driver</th>
                  <th>Service Type &amp; Scope</th>
                  <th>Workshop / Vendor</th>
                  <th>Odometer</th>
                  <th>Estimate / Bill</th>
                  <th>Stage Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredJobs.map(job => {
                  const isReady = job.stageIndex === 10 || job.status === 'Ready to Deploy';
                  const isDue = job.stageIndex === 1;

                  return (
                    <tr
                      key={job.id}
                      style={{ cursor: 'pointer' }}
                      onClick={() => setSelectedJobCard(job)}
                    >
                      {/* Job ID */}
                      <td>
                        <div style={{ fontWeight: 800, color: '#1769ff', fontSize: '12px' }}>
                          {job.id}
                        </div>
                        <span className="pill blue" style={{ fontSize: '9px', padding: '1px 5px', marginTop: '2px' }}>
                          Stage {job.stageIndex}/10
                        </span>
                      </td>

                      {/* Vehicle */}
                      <td>
                        <div className="cvc-plate-pill" style={{ display: 'inline-flex', marginBottom: '2px' }}>
                          <span className="cvc-plate-ind" style={{ fontSize: '8px', padding: '1px 3px' }}>IND</span>
                          <span className="cvc-plate-num" style={{ fontSize: '11px' }}>{job.vehicle}</span>
                        </div>
                        <div style={{ fontSize: '10.5px', color: '#64748b' }}>{job.vehicleModel}</div>
                      </td>

                      {/* Driver */}
                      <td>
                        <div style={{ fontWeight: 700, color: '#0f172a' }}>{job.driver}</div>
                        <div style={{ fontSize: '10.5px', color: '#64748b' }}>{job.driverPhone}</div>
                      </td>

                      {/* Scope */}
                      <td style={{ maxWidth: '240px' }}>
                        <div style={{ fontSize: '12px', fontWeight: 650, color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {job.serviceType}
                        </div>
                        <div style={{ fontSize: '11px', color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {job.complaint}
                        </div>
                      </td>

                      {/* Workshop */}
                      <td>
                        <div style={{ fontWeight: 650, color: '#0f172a', fontSize: '11.5px' }}>
                          {job.workshop}
                        </div>
                        <div style={{ fontSize: '10.5px', color: '#64748b' }}>Target: {job.expectedCompletion}</div>
                      </td>

                      {/* Odo */}
                      <td>
                        <div style={{ fontWeight: 700, color: '#0f172a' }}>{job.odometer}</div>
                        <div style={{ fontSize: '10.5px', color: '#64748b' }}>Rep: {job.reportedDate}</div>
                      </td>

                      {/* Estimate */}
                      <td>
                        {job.bill ? (
                          <div>
                            <strong style={{ color: '#0f172a' }}>₹{job.bill.billedAmount}</strong>
                            <div style={{ fontSize: '10px', color: '#16a34a' }}>Billed &amp; Matched ✓</div>
                          </div>
                        ) : job.estimate ? (
                          <div>
                            <strong style={{ color: '#0f172a' }}>₹{job.estimate.total}</strong>
                            <div style={{ fontSize: '10px', color: job.estimate.status === 'Pending Approval' ? '#b45309' : '#1769ff' }}>
                              {job.estimate.status === 'Pending Approval' ? 'Est. Pending' : 'Approved Est.'}
                            </div>
                          </div>
                        ) : (
                          <span style={{ fontSize: '11px', color: '#94a3b8' }}>Pending</span>
                        )}
                      </td>

                      {/* Status (Inline Status Changer) */}
                      <td onClick={(e) => e.stopPropagation()}>
                        <select
                          aria-label={`Change stage status for ${job.id}`}
                          value={job.stageIndex || 2}
                          disabled={updatingStageId === job.id}
                          onChange={(e) => handleStageChange(job, e.target.value)}
                          style={{
                            padding: '5px 8px',
                            borderRadius: '999px',
                            fontSize: '11px',
                            fontWeight: 750,
                            cursor: updatingStageId === job.id ? 'wait' : 'pointer',
                            border: isReady ? '1px solid #86efac' : isDue ? '1px solid #fcd34d' : '1px solid #bae6fd',
                            background: isReady ? '#f0fdf4' : isDue ? '#fffbeb' : '#eff6ff',
                            color: isReady ? '#15803d' : isDue ? '#b45309' : '#1d4ed8',
                            maxWidth: '170px'
                          }}
                        >
                          {PIPELINE_STAGES.map(st => (
                            <option key={st.index} value={st.index}>
                              {st.label}
                            </option>
                          ))}
                        </select>
                      </td>

                      {/* Actions */}
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                          <button
                            type="button"
                            className="btn small secondary"
                            onClick={(e) => {
                              e.stopPropagation();
                              openEditWizard(job);
                            }}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="btn small secondary"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedJobCard(job);
                            }}
                          >
                            Manage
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
      )}

      {/* ========================================================
          6. 360° JOB CARD DETAIL MODAL
          ======================================================== */}
      {selectedJobCard && (
        <div
          className="modalback"
          style={{ background: 'rgba(15, 23, 42, 0.72)', zIndex: 3000, backdropFilter: 'blur(4px)' }}
          onClick={() => setSelectedJobCard(null)}
        >
          <div
            className="modal"
            style={{ width: 'min(840px, 94vw)', borderRadius: '16px', padding: '24px', background: '#ffffff', opacity: 1, animation: 'none', boxShadow: '0 24px 64px rgba(15, 23, 42, 0.35)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <button className="close" onClick={() => setSelectedJobCard(null)}>×</button>

            {/* Modal Title */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginBottom: '6px', paddingRight: '28px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <div className="cvc-plate-pill">
                  <span className="cvc-plate-ind">IND</span>
                  <span className="cvc-plate-num">{selectedJobCard.vehicle}</span>
                </div>
                <h2 style={{ margin: 0, fontSize: '18.5px', fontWeight: 850, color: '#0f172a' }}>
                  {selectedJobCard.id} · {selectedJobCard.stageName}
                </h2>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <label style={{ fontSize: '11px', fontWeight: 800, color: '#475569', textTransform: 'uppercase' }}>
                  Change Status:
                </label>
                <select
                  value={selectedJobCard.stageIndex || 2}
                  disabled={updatingStageId === selectedJobCard.id}
                  onChange={(e) => handleStageChange(selectedJobCard, e.target.value)}
                  style={{
                    padding: '6px 10px',
                    borderRadius: '8px',
                    border: '1.5px solid #cbd5e1',
                    fontSize: '12px',
                    fontWeight: 700,
                    background: '#f8fafc',
                    color: '#0f172a',
                    cursor: 'pointer'
                  }}
                >
                  {PIPELINE_STAGES.map(st => (
                    <option key={st.index} value={st.index}>{st.label}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="sub" style={{ marginBottom: '16px' }}>
              Assigned Driver: <strong>{selectedJobCard.driver}</strong> ({selectedJobCard.driverPhone || 'No phone'}) · Workshop: {selectedJobCard.workshop}
            </div>

            {/* Top 3 Summary Cards */}
            <div className="grid3" style={{ marginTop: '0', marginBottom: '14px' }}>
              <div className="summary">
                <div className="metric-label">CURRENT STATUS</div>
                <div className="metric" style={{ fontSize: '17px' }}>{selectedJobCard.status}</div>
                <div className="muted">{selectedJobCard.serviceType}</div>
              </div>

              <div className="summary">
                <div className="metric-label">ODOMETER &amp; DUE</div>
                <div className="metric" style={{ fontSize: '17px' }}>{selectedJobCard.odometer}</div>
                <div className="muted">Expected: {selectedJobCard.expectedCompletion}</div>
              </div>

              <div className="summary">
                <div className="metric-label">MAINTENANCE COST</div>
                <div className="metric good" style={{ fontSize: '17px' }}>
                  {selectedJobCard.bill ? `₹${selectedJobCard.bill.billedAmount}` : selectedJobCard.estimate ? `₹${selectedJobCard.estimate.total}` : 'Est. Pending'}
                </div>
                <div className="muted">{selectedJobCard.payment ? `Paid (${selectedJobCard.payment.utr})` : 'Payment Pending'}</div>
              </div>
            </div>

            {/* 10-Stage Visual Timeline in Detail (Click any stage to switch status) */}
            <div className="panel" style={{ padding: '16px', marginBottom: '14px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                <h3 style={{ fontSize: '12px', fontWeight: 800, margin: 0 }}>10-STAGE PIPELINE AUDIT TRAIL</h3>
                <span style={{ fontSize: '11px', color: '#64748b' }}>Click any stage tile to update status</span>
              </div>
              <div style={{ display: 'flex', gap: '4px', overflowX: 'auto', paddingBottom: '6px' }}>
                {(stages.length > 0 ? stages : [
                  { index: 1, name: 'Service Due' },
                  { index: 2, name: 'Job Card' },
                  { index: 3, name: 'Workshop' },
                  { index: 4, name: 'Estimate' },
                  { index: 5, name: 'WIP Repair' },
                  { index: 6, name: 'QC & Test' },
                  { index: 7, name: 'Final Bill' },
                  { index: 8, name: 'Payment' },
                  { index: 9, name: 'Closure' },
                  { index: 10, name: 'Release' }
                ]).map((stg) => {
                  const isDone = stg.index < selectedJobCard.stageIndex;
                  const isCurr = stg.index === selectedJobCard.stageIndex;

                  return (
                    <button
                      key={stg.index}
                      type="button"
                      disabled={updatingStageId === selectedJobCard.id}
                      onClick={() => handleStageChange(selectedJobCard, stg.index)}
                      style={{
                        flex: '1 0 70px',
                        textAlign: 'center',
                        padding: '8px 4px',
                        borderRadius: '6px',
                        cursor: 'pointer',
                        background: isCurr ? '#eff6ff' : isDone ? '#f0fdf4' : '#f8fafc',
                        border: isCurr ? '1.5px solid #1769ff' : isDone ? '1px solid #bbf7d0' : '1px solid #e2e8f0'
                      }}
                    >
                      <div style={{ fontSize: '10px', fontWeight: 800, color: isCurr ? '#1769ff' : isDone ? '#16a34a' : '#94a3b8' }}>
                        {isDone ? '✓' : stg.index}
                      </div>
                      <div style={{ fontSize: '10px', fontWeight: 700, color: isCurr ? '#0f172a' : '#475569', marginTop: '2px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {stg.name}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Split Details: Scope vs Approvals */}
            <div className="grid2">
              <div className="panel" style={{ padding: '16px' }}>
                <h3 style={{ fontSize: '12px', fontWeight: 800, marginBottom: '10px' }}>COMPLAINT &amp; REPAIR SCOPE</h3>
                <div style={{ fontSize: '12px', color: '#0f172a', lineHeight: 1.5, marginBottom: '10px' }}>
                  {selectedJobCard.complaint}
                </div>
                <div className="row">
                  <span>Priority Level</span>
                  <b>{selectedJobCard.priority}</b>
                </div>
                <div className="row">
                  <span>Reported On</span>
                  <b>{selectedJobCard.reportedDate}</b>
                </div>
                <div className="row">
                  <span>Next Service Target</span>
                  <b>{selectedJobCard.nextService}</b>
                </div>
              </div>

              <div className="panel" style={{ padding: '16px' }}>
                <h3 style={{ fontSize: '12px', fontWeight: 800, marginBottom: '10px' }}>APPROVALS &amp; RELEASE GATES</h3>
                <div className="row">
                  <span>Estimate Approval</span>
                  <strong className={selectedJobCard.estimate && selectedJobCard.estimate.status !== 'Pending Approval' ? 'good' : 'warn'}>
                    {selectedJobCard.estimate
                      ? selectedJobCard.estimate.status === 'Pending Approval'
                        ? `Pending (₹${selectedJobCard.estimate.total})`
                        : `Approved (₹${selectedJobCard.estimate.total}) ✓`
                      : 'Pending'}
                  </strong>
                </div>
                <div className="row">
                  <span>Quality Check &amp; Road Test</span>
                  <strong className={selectedJobCard.checklist?.qcPassed ? 'good' : 'warn'}>
                    {selectedJobCard.checklist?.qcPassed ? 'QC Passed ✓' : 'Pending'}
                  </strong>
                </div>
                <div className="row">
                  <span>3-Way Final Bill Match</span>
                  <strong className={selectedJobCard.bill ? 'good' : 'warn'}>
                    {selectedJobCard.bill ? `Verified (₹${selectedJobCard.bill.billedAmount}) ✓` : 'Pending'}
                  </strong>
                </div>
                <div className="row">
                  <span>Vendor Payment</span>
                  <strong className={selectedJobCard.payment ? 'good' : 'warn'}>
                    {selectedJobCard.payment ? `Paid (${selectedJobCard.payment.method}) ✓` : 'Pending'}
                  </strong>
                </div>
                <div className="row" style={{ background: '#f0fdf4', padding: '6px 8px', borderRadius: '6px', marginTop: '6px' }}>
                  <span style={{ fontSize: '11px', color: '#16a34a', fontWeight: 700 }}>Driver Assignment</span>
                  <b style={{ color: '#16a34a' }}>Preserved for {selectedJobCard.driver}</b>
                </div>
              </div>
            </div>

            {/* Modal Actions Footer */}
            <div className="modal-foot" style={{ marginTop: '20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button type="button" className="btn secondary" onClick={() => setSelectedJobCard(null)}>
                  Close
                </button>
                <button
                  type="button"
                  className="btn secondary"
                  onClick={() => openEditWizard(selectedJobCard)}
                >
                  Edit Job Card
                </button>
              </div>

              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {selectedJobCard.stageIndex === 1 && (
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => handleStageChange(selectedJobCard, 2)}
                  >
                    Open Job Card (Stage 2) →
                  </button>
                )}

                {selectedJobCard.stageIndex === 2 && (
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => handleStageChange(selectedJobCard, 3)}
                  >
                    Check-In At Workshop (Stage 3) →
                  </button>
                )}

                {selectedJobCard.stageIndex === 3 && (
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => {
                      setActiveActionTarget(selectedJobCard);
                      setIsEstimateModalOpen(true);
                    }}
                  >
                    Approve Workshop Estimate →
                  </button>
                )}

                {(selectedJobCard.stageIndex === 5 || selectedJobCard.stageIndex === 4) && (
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => {
                      setActiveActionTarget(selectedJobCard);
                      setIsQcModalOpen(true);
                    }}
                  >
                    Submit QC &amp; Test Drive →
                  </button>
                )}

                {selectedJobCard.stageIndex === 6 && (
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => handleStageChange(selectedJobCard, 7)}
                  >
                    Advance to Final Bill (Stage 7) →
                  </button>
                )}

                {selectedJobCard.stageIndex === 7 && (
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => {
                      setActiveActionTarget(selectedJobCard);
                      setBillForm({
                        invoiceNo: `ABC/INV/${Date.now().toString().slice(-4)}`,
                        billedAmount: selectedJobCard.estimate ? selectedJobCard.estimate.total : 6000,
                        invoiceDate: new Date().toLocaleDateString('en-IN')
                      });
                      setIsBillModalOpen(true);
                    }}
                  >
                    Verify Final Bill (3-Way Match) →
                  </button>
                )}

                {selectedJobCard.stageIndex === 8 && (
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => {
                      setActiveActionTarget(selectedJobCard);
                      setPaymentForm({
                        method: 'Bank Transfer / NEFT',
                        utr: `UTR-${Date.now().toString().slice(-8)}`,
                        amount: selectedJobCard.bill ? selectedJobCard.bill.billedAmount : 0
                      });
                      setIsPaymentModalOpen(true);
                    }}
                  >
                    Record Vendor Payment →
                  </button>
                )}

                {selectedJobCard.stageIndex === 9 && (
                  <button
                    type="button"
                    className="btn primary green"
                    onClick={() => {
                      setActiveActionTarget(selectedJobCard);
                      setIsReleaseModalOpen(true);
                    }}
                  >
                    Close Job Card &amp; Release to Ready to Deploy ✓
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          7. CREATE JOB CARD WIZARD MODAL (STEP-BY-STEP ONE BY ONE)
          ======================================================== */}
      {isCreateModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.72)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 3000,
            padding: '20px'
          }}
          onClick={() => setIsCreateModalOpen(false)}
        >
          <div
            style={{
              width: 'min(580px, 95vw)',
              maxHeight: '92vh',
              overflowY: 'auto',
              background: '#ffffff',
              borderRadius: '16px',
              boxShadow: '0 25px 65px rgba(15, 23, 42, 0.35)',
              border: '1px solid #e2e8f0',
              padding: '24px',
              position: 'relative',
              opacity: 1
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header + Step Indicator */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', marginBottom: '16px' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    background: '#eff6ff',
                    color: '#1769ff',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center'
                  }}>
                    <Wrench size={17} />
                  </span>
                  <div>
                    <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 850, color: '#0f172a' }}>
                      {editingJobId ? `Edit Job Card · ${editingJobId}` : 'Create Maintenance Job Card'}
                    </h2>
                    <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                      Step {createStep} of 4 · {
                        createStep === 1 ? 'Select Vehicle & Driver' :
                        createStep === 2 ? 'Service Type & Priority' :
                        createStep === 3 ? 'Workshop & Issue Details' :
                        'Status & Review'
                      }
                    </div>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                style={{
                  border: 'none',
                  background: '#f1f5f9',
                  color: '#475569',
                  width: '30px',
                  height: '30px',
                  borderRadius: '8px',
                  fontSize: '18px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                ×
              </button>
            </div>

            {/* Clean Progress Bar */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px', marginBottom: '20px' }}>
              {[
                { step: 1, title: '1. Vehicle' },
                { step: 2, title: '2. Service' },
                { step: 3, title: '3. Workshop' },
                { step: 4, title: '4. Confirm' }
              ].map((s) => {
                const done = !editingJobId && s.step < createStep;
                const active = s.step === createStep;
                const clickable = Boolean(editingJobId) || s.step < createStep;
                return (
                  <button
                    key={s.step}
                    type="button"
                    disabled={!clickable}
                    onClick={() => { if (clickable) { setCreateError(''); setCreateStep(s.step); } }}
                    style={{
                      textAlign: 'left',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      border: active ? '1.5px solid #1769ff' : done ? '1px solid #86efac' : '1px solid #e2e8f0',
                      background: active ? '#eff6ff' : done ? '#f0fdf4' : '#f8fafc',
                      color: active ? '#1d4ed8' : done ? '#15803d' : editingJobId ? '#334155' : '#94a3b8',
                      fontSize: '11.5px',
                      fontWeight: 750,
                      cursor: clickable ? 'pointer' : 'default'
                    }}
                  >
                    {done ? `✓ ${s.title.slice(3)}` : s.title}
                  </button>
                );
              })}
            </div>

            <form onSubmit={handleCreateSubmit}>
              {/* STEP 1: VEHICLE SELECTION */}
              {createStep === 1 && (
                <div>
                  <div className="field" style={{ marginTop: 0 }}>
                    <label>Which vehicle needs maintenance? *</label>
                    <input
                      type="text"
                      autoFocus
                      placeholder="Type vehicle number (e.g. DL52GD6605)..."
                      value={createForm.vehicle}
                      onChange={(e) => {
                        handleVehicleSelect(e.target.value);
                        setVehiclePickerSearch(e.target.value);
                        setCreateError('');
                      }}
                      style={{ textTransform: 'uppercase', fontWeight: 800, fontSize: '14px' }}
                    />
                  </div>

                  {/* Quick Click Fleet Vehicle Suggestions */}
                  {fleetVehicles.length > 0 && (
                    <div style={{ marginTop: '10px', marginBottom: '12px' }}>
                      <div style={{ fontSize: '11px', fontWeight: 750, color: '#64748b', textTransform: 'uppercase', marginBottom: '6px' }}>
                        Pick from Fleet ({fleetVehicles.length} vehicles)
                      </div>
                      <div style={{ maxHeight: '170px', overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: '10px', background: '#f8fafc', padding: '6px', display: 'grid', gap: '5px' }}>
                        {fleetVehicles
                          .filter(v => {
                            const q = (vehiclePickerSearch || createForm.vehicle || '').trim().toLowerCase();
                            if (!q) return true;
                            return (
                              String(v.registration || '').toLowerCase().includes(q) ||
                              String(v.model || '').toLowerCase().includes(q) ||
                              String(v.driver || '').toLowerCase().includes(q)
                            );
                          })
                          .slice(0, 12)
                          .map((v) => {
                            const isPicked = String(createForm.vehicle || '').toUpperCase() === String(v.registration || '').toUpperCase();
                            return (
                              <button
                                key={v.registration || v.id}
                                type="button"
                                onClick={() => { handleVehicleSelect(v.registration); setCreateError(''); }}
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  padding: '8px 10px',
                                  borderRadius: '8px',
                                  border: isPicked ? '1.5px solid #1769ff' : '1px solid #e2e8f0',
                                  background: isPicked ? '#eff6ff' : '#ffffff',
                                  cursor: 'pointer',
                                  textAlign: 'left'
                                }}
                              >
                                <div>
                                  <span style={{ fontWeight: 800, color: '#0f172a', fontSize: '13px' }}>{v.registration}</span>
                                  <span style={{ fontSize: '11.5px', color: '#64748b', marginLeft: '8px' }}>{v.model}</span>
                                </div>
                                <span style={{ fontSize: '11px', fontWeight: 700, color: '#475569' }}>
                                  {v.driver && v.driver !== 'Unassigned' ? v.driver : 'Unassigned'}
                                </span>
                              </button>
                            );
                          })}
                      </div>
                    </div>
                  )}

                  {/* Auto-filled Vehicle & Driver Summary */}
                  {createForm.vehicle.trim() && (
                    <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '12px' }}>
                      <div style={{ fontSize: '11px', fontWeight: 800, color: '#475569', textTransform: 'uppercase', marginBottom: '8px' }}>
                        Vehicle &amp; Driver Details (Optional Edit)
                      </div>
                      <div className="grid2">
                        <div className="field" style={{ margin: '4px 0' }}>
                          <label>Model</label>
                          <input
                            type="text"
                            placeholder="e.g. TATA TIGOR EV"
                            value={createForm.vehicleModel}
                            onChange={(e) => setCreateForm({ ...createForm, vehicleModel: e.target.value })}
                          />
                        </div>
                        <div className="field" style={{ margin: '4px 0' }}>
                          <label>Driver Name</label>
                          <input
                            type="text"
                            placeholder="Unassigned"
                            value={createForm.driver}
                            onChange={(e) => setCreateForm({ ...createForm, driver: e.target.value })}
                          />
                        </div>
                      </div>
                      <div className="field" style={{ margin: '4px 0 0' }}>
                        <label>Driver Phone</label>
                        <input
                          type="text"
                          placeholder="Driver phone number"
                          value={createForm.driverPhone}
                          onChange={(e) => setCreateForm({ ...createForm, driverPhone: e.target.value })}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* STEP 2: SERVICE TYPE, PRIORITY & ODOMETER */}
              {createStep === 2 && (
                <div>
                  <div className="field" style={{ marginTop: 0 }}>
                    <label>What kind of service is required? *</label>
                    <AdminOptionSelect
                      group="maintenance_service_type"
                      value={createForm.serviceType}
                      onChange={(e) => { setCreateForm({ ...createForm, serviceType: e.target.value }); setCreateError(''); }}
                    >
                      <option value="Periodic Scheduled Maintenance">Periodic Scheduled Maintenance</option>
                      <option value="Preventive Maintenance & Inspection">Preventive Maintenance &amp; Inspection</option>
                      <option value="Breakdown Repair & Recovery">Breakdown Repair &amp; Recovery</option>
                      <option value="Battery / Electrical Inspection">Battery / Electrical Inspection</option>
                      <option value="Tyres / Wheel Alignment">Tyres / Wheel Alignment</option>
                      <option value="Bodywork & Accidental Repair">Bodywork &amp; Accidental Repair</option>
                    </AdminOptionSelect>
                  </div>

                  <div className="field">
                    <label>Priority Level *</label>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                      {[
                        { val: 'Normal', title: 'Normal', desc: 'Standard Service', tone: '#1d4ed8', bg: '#eff6ff', border: '#93c5fd' },
                        { val: 'High', title: 'High', desc: 'Same-Day / Urgent', tone: '#b45309', bg: '#fffbeb', border: '#fcd34d' },
                        { val: 'Critical', title: 'Critical', desc: 'Breakdown / Off-Road', tone: '#b91c1c', bg: '#fef2f2', border: '#fca5a5' }
                      ].map(p => {
                        const selected = createForm.priority === p.val;
                        return (
                          <button
                            key={p.val}
                            type="button"
                            onClick={() => setCreateForm({ ...createForm, priority: p.val })}
                            style={{
                              padding: '10px',
                              borderRadius: '10px',
                              textAlign: 'left',
                              cursor: 'pointer',
                              border: selected ? `2px solid ${p.tone}` : '1px solid #cbd5e1',
                              background: selected ? p.bg : '#ffffff'
                            }}
                          >
                            <div style={{ fontWeight: 800, fontSize: '13px', color: selected ? p.tone : '#0f172a' }}>{p.title}</div>
                            <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>{p.desc}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid2">
                    <div className="field">
                      <label>Current Odometer (km)</label>
                      <input
                        type="text"
                        placeholder="e.g. 32,450 km"
                        value={createForm.odometer}
                        onChange={(e) => setCreateForm({ ...createForm, odometer: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label>Expected Turnaround</label>
                      <select
                        value={createForm.expectedCompletion}
                        onChange={(e) => setCreateForm({ ...createForm, expectedCompletion: e.target.value })}
                      >
                        <option value="Within 24 Hours">Within 24 Hours</option>
                        <option value="Within 48 Hours">Within 48 Hours</option>
                        <option value="2–3 Days">2–3 Days</option>
                        <option value="5+ Days (Major Repair)">5+ Days (Major Repair)</option>
                      </select>
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 3: WORKSHOP & ISSUE DETAILS */}
              {createStep === 3 && (
                <div>
                  <div className="field" style={{ marginTop: 0 }}>
                    <label>Which Workshop / Service Centre? *</label>
                    <input
                      type="text"
                      autoFocus
                      placeholder="Enter or pick a workshop name..."
                      value={createForm.workshop}
                      onChange={(e) => { setCreateForm({ ...createForm, workshop: e.target.value }); setCreateError(''); }}
                    />
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '8px' }}>
                      {WORKSHOP_SUGGESTIONS.map((ws) => (
                        <button
                          key={ws}
                          type="button"
                          onClick={() => { setCreateForm({ ...createForm, workshop: ws }); setCreateError(''); }}
                          style={{
                            padding: '5px 10px',
                            borderRadius: '999px',
                            fontSize: '11px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            border: createForm.workshop === ws ? '1.5px solid #1769ff' : '1px solid #cbd5e1',
                            background: createForm.workshop === ws ? '#eff6ff' : '#f8fafc',
                            color: createForm.workshop === ws ? '#1d4ed8' : '#334155'
                          }}
                        >
                          {ws}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="field">
                    <label>Problem / Complaint &amp; Work Scope *</label>
                    <textarea
                      style={{ width: '100%', minHeight: '90px', padding: '10px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', font: 'inherit', fontSize: '13px', background: '#ffffff', color: '#0f172a' }}
                      placeholder="Describe the issue, parts to inspect, or work requested..."
                      value={createForm.complaint}
                      onChange={(e) => { setCreateForm({ ...createForm, complaint: e.target.value }); setCreateError(''); }}
                    />
                  </div>

                  <div className="field">
                    <label>Initial Estimate Amount (₹) (Optional)</label>
                    <input
                      type="number"
                      min="0"
                      placeholder="Leave blank if workshop will share estimate later"
                      value={createForm.estimateAmount}
                      onChange={(e) => setCreateForm({ ...createForm, estimateAmount: e.target.value })}
                    />
                  </div>
                </div>
              )}

              {/* STEP 4: INITIAL STATUS & REVIEW */}
              {createStep === 4 && (
                <div>
                  <div className="field" style={{ marginTop: 0 }}>
                    <label>{editingJobId ? 'Job Card Status *' : 'Initial Maintenance Status *'}</label>
                    <select
                      value={createForm.initialStageIndex}
                      onChange={(e) => setCreateForm({ ...createForm, initialStageIndex: Number(e.target.value) })}
                    >
                      {editingJobId ? (
                        PIPELINE_STAGES.map(st => (
                          <option key={st.index} value={st.index}>{st.label}</option>
                        ))
                      ) : (
                        <>
                          <option value={1}>1 · Service Due (Scheduled, not in workshop yet)</option>
                          <option value={2}>2 · Job Card Created (Ready for check-in)</option>
                          <option value={3}>3 · At Workshop (Marks vehicle At Workshop immediately)</option>
                        </>
                      )}
                    </select>
                  </div>

                  <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '14px', display: 'grid', gap: '8px', fontSize: '12.5px' }}>
                    <div style={{ fontSize: '11px', fontWeight: 800, color: '#475569', textTransform: 'uppercase' }}>
                      Review Job Card Summary
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: '#64748b' }}>Vehicle</span>
                      <strong style={{ color: '#0f172a' }}>{createForm.vehicle.toUpperCase()} · {createForm.vehicleModel || 'Fleet Vehicle'}</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: '#64748b' }}>Assigned Driver</span>
                      <strong style={{ color: '#0f172a' }}>{createForm.driver || 'Unassigned'}{createForm.driverPhone ? ` (${createForm.driverPhone})` : ''}</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: '#64748b' }}>Service &amp; Priority</span>
                      <strong style={{ color: '#0f172a' }}>{createForm.serviceType} · {createForm.priority}</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: '#64748b' }}>Odometer &amp; ETA</span>
                      <strong style={{ color: '#0f172a' }}>{createForm.odometer || '0 km'} · {createForm.expectedCompletion}</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: '#64748b' }}>Workshop</span>
                      <strong style={{ color: '#0f172a' }}>{createForm.workshop}</strong>
                    </div>
                    {createForm.estimateAmount && (
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ color: '#64748b' }}>Estimated Cost</span>
                        <strong style={{ color: '#1769ff' }}>₹{Number(createForm.estimateAmount).toLocaleString('en-IN')}</strong>
                      </div>
                    )}
                    <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '8px', marginTop: '2px' }}>
                      <div style={{ color: '#64748b', marginBottom: '2px' }}>Complaint / Scope</div>
                      <div style={{ color: '#0f172a', fontWeight: 600 }}>{createForm.complaint}</div>
                    </div>
                  </div>
                </div>
              )}

              {createError && (
                <div style={{
                  marginTop: '12px',
                  padding: '9px 12px',
                  borderRadius: '8px',
                  background: '#fef2f2',
                  border: '1px solid #fecaca',
                  color: '#b91c1c',
                  fontSize: '12px',
                  fontWeight: 700
                }}>
                  {createError}
                </div>
              )}

              <div className="modal-foot" style={{ marginTop: '20px', justifyContent: 'space-between' }}>
                <button
                  type="button"
                  className="btn secondary"
                  onClick={() => {
                    if (createStep > 1) {
                      setCreateError('');
                      setCreateStep(createStep - 1);
                    } else {
                      setIsCreateModalOpen(false);
                    }
                  }}
                >
                  {createStep > 1 ? '← Back' : 'Cancel'}
                </button>

                {createStep < 4 ? (
                  <button
                    type="button"
                    className="btn primary"
                    onClick={handleWizardNext}
                  >
                    Next Step →
                  </button>
                ) : (
                  <button
                    type="submit"
                    className="btn primary"
                    disabled={creatingJob}
                  >
                    {creatingJob
                      ? (editingJobId ? 'Saving Changes...' : 'Creating Job Card...')
                      : (editingJobId ? 'Save Job Card Changes ✓' : 'Create Maintenance Job Card ✓')}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================
          8. ESTIMATE APPROVAL MODAL
          ======================================================== */}
      {isEstimateModalOpen && activeActionTarget && (
        <div className="modalback" style={{ background: 'rgba(15, 23, 42, 0.72)', zIndex: 3100 }} onClick={() => setIsEstimateModalOpen(false)}>
          <div
            className="modal"
            style={{ width: 'min(640px, 92vw)', borderRadius: '14px', padding: '24px', background: '#ffffff', opacity: 1, animation: 'none' }}
            onClick={(e) => e.stopPropagation()}
          >
            <button className="close" onClick={() => setIsEstimateModalOpen(false)}>×</button>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
              <span style={{ color: '#1769ff', display: 'flex' }}><Wrench size={20} /></span>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 850 }}>
                Approve Workshop Estimate · {activeActionTarget.id}
              </h2>
            </div>
            <div className="sub" style={{ marginBottom: '16px' }}>
              Vehicle: <strong>{activeActionTarget.vehicle}</strong> · Workshop: {activeActionTarget.workshop}
            </div>

            <form onSubmit={handleApproveEstimateSubmit}>
              <div className="grid2">
                <div className="field">
                  <label>Labour Charges (₹) *</label>
                  <input
                    type="number"
                    required
                    value={estimateForm.labour}
                    onChange={(e) => setEstimateForm({ ...estimateForm, labour: Number(e.target.value) })}
                  />
                </div>

                <div className="field">
                  <label>Replacement Parts (₹) *</label>
                  <input
                    type="number"
                    required
                    value={estimateForm.parts}
                    onChange={(e) => setEstimateForm({ ...estimateForm, parts: Number(e.target.value) })}
                  />
                </div>
              </div>

              {/* Estimate Calculation Summary */}
              <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0', margin: '12px 0' }}>
                <div className="row">
                  <span>Subtotal</span>
                  <b>₹{(estimateForm.labour || 0) + (estimateForm.parts || 0)}</b>
                </div>
                <div className="row">
                  <span>GST (18%)</span>
                  <b>₹{Math.round(((estimateForm.labour || 0) + (estimateForm.parts || 0)) * 0.18)}</b>
                </div>
                <div className="row" style={{ borderTop: '1px solid #e2e8f0', paddingTop: '6px', fontSize: '14px', fontWeight: 850 }}>
                  <span>Approved Estimate Total</span>
                  <span style={{ color: '#1769ff' }}>
                    ₹{Math.round(((estimateForm.labour || 0) + (estimateForm.parts || 0)) * 1.18)}
                  </span>
                </div>
              </div>

              <div className="field">
                <label>Approving Officer *</label>
                <AdminOptionSelect
                  group="maintenance_approver"
                  value={estimateForm.approvedBy}
                  onChange={(e) => setEstimateForm({ ...estimateForm, approvedBy: e.target.value })}
                >
                  <option value="Operations Manager">Operations Manager</option>
                  <option value="Founder / Executive Admin">Founder / Executive Admin</option>
                  <option value="Workshop Fleet Supervisor">Workshop Fleet Supervisor</option>
                </AdminOptionSelect>
              </div>

              <div className="field">
                <label>Approval Notes</label>
                <input
                  type="text"
                  value={estimateForm.note}
                  onChange={(e) => setEstimateForm({ ...estimateForm, note: e.target.value })}
                />
              </div>

              <div className="modal-foot" style={{ marginTop: '18px' }}>
                <button type="button" className="btn secondary" onClick={() => setIsEstimateModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn primary">
                  Authorize Estimate &amp; Start Work
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================
          9. QC & TEST DRIVE MODAL
          ======================================================== */}
      {isQcModalOpen && activeActionTarget && (
        <div className="modalback" style={{ background: 'rgba(15, 23, 42, 0.72)', zIndex: 3100 }} onClick={() => setIsQcModalOpen(false)}>
          <div
            className="modal"
            style={{ width: 'min(640px, 92vw)', borderRadius: '14px', padding: '24px', background: '#ffffff', opacity: 1, animation: 'none' }}
            onClick={(e) => e.stopPropagation()}
          >
            <button className="close" onClick={() => setIsQcModalOpen(false)}>×</button>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
              <span style={{ color: '#16a34a', display: 'flex' }}><Award size={20} /></span>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 850 }}>
                Quality Check &amp; Road Test · {activeActionTarget.id}
              </h2>
            </div>
            <div className="sub" style={{ marginBottom: '16px' }}>
              Validate repair completeness before vendor billing and release.
            </div>

            <form onSubmit={handleQcSubmit}>
              <div className="panel" style={{ padding: '14px', marginBottom: '14px' }}>
                <div style={{ fontSize: '11px', fontWeight: 800, color: '#0f172a', marginBottom: '8px' }}>
                  SAFETY INSPECTION CHECKLIST
                </div>
                {[
                  'Brake pads & disc rotors verified',
                  'Diagnostic scan: No error codes / MIL warning lights',
                  'High voltage battery & charging verified (EV SOH > 90%)',
                  'Tyre pressure and wheel alignment checked',
                  'Road test drive completed without vibrations'
                ].map((item, idx) => (
                  <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 0', fontSize: '12px' }}>
                    <span style={{ color: '#16a34a', fontWeight: 800 }}>✓</span>
                    <span>{item}</span>
                  </div>
                ))}
              </div>

              <div className="grid2">
                <div className="field">
                  <label>Road Test Outcome *</label>
                  <AdminOptionSelect
                    group="maintenance_qc_outcome"
                    value={qcForm.testDrivePassed ? 'Passed' : 'Failed'}
                    onChange={(e) => setQcForm({ ...qcForm, testDrivePassed: e.target.value === 'Passed' })}
                  >
                    <option value="Passed">Passed — Roadworthy &amp; Cleared</option>
                    <option value="Failed">Failed — Return to Workshop for Rework</option>
                  </AdminOptionSelect>
                </div>

                <div className="field">
                  <label>Certified Technician *</label>
                  <input
                    type="text"
                    required
                    value={qcForm.technician}
                    onChange={(e) => setQcForm({ ...qcForm, technician: e.target.value })}
                  />
                </div>
              </div>

              <div className="field">
                <label>QC Remarks &amp; Certification</label>
                <input
                  type="text"
                  value={qcForm.qcNotes}
                  onChange={(e) => setQcForm({ ...qcForm, qcNotes: e.target.value })}
                />
              </div>

              <div className="modal-foot" style={{ marginTop: '18px' }}>
                <button type="button" className="btn secondary" onClick={() => setIsQcModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn primary green">
                  Certify QC &amp; Advance to Bill Verification
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================
          10. FINAL BILL 3-WAY MATCH MODAL
          ======================================================== */}
      {isBillModalOpen && activeActionTarget && (
        <div className="modalback" style={{ background: 'rgba(15, 23, 42, 0.72)', zIndex: 3100 }} onClick={() => setIsBillModalOpen(false)}>
          <div
            className="modal"
            style={{ width: 'min(640px, 92vw)', borderRadius: '14px', padding: '24px', background: '#ffffff', opacity: 1, animation: 'none' }}
            onClick={(e) => e.stopPropagation()}
          >
            <button className="close" onClick={() => setIsBillModalOpen(false)}>×</button>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px', flexWrap: 'wrap', gap: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{ color: '#1769ff', display: 'flex' }}><Receipt size={20} /></span>
                <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 850 }}>
                  Final Bill Verification (3-Way Match)
                </h2>
              </div>
              <button
                type="button"
                className="btn small secondary"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: '#eff6ff', color: '#1d4ed8', borderColor: '#bfdbfe', fontWeight: 700 }}
                onClick={() => setShowMaintenanceOcrModal(true)}
                title="Scan Workshop Invoice or Bill with AI OCR"
              >
                <Scan size={14} color="#1d4ed8" />
                <span>📷 Scan Vendor Invoice (AI OCR)</span>
              </button>
            </div>
            <div className="sub" style={{ marginBottom: '16px' }}>
              Job Card <strong>{activeActionTarget.id}</strong> · Workshop: {activeActionTarget.workshop}
            </div>

            <form onSubmit={handleBillSubmit}>
              <div className="grid2">
                <div className="field">
                  <label>Vendor Invoice Number *</label>
                  <input
                    type="text"
                    required
                    value={billForm.invoiceNo}
                    onChange={(e) => setBillForm({ ...billForm, invoiceNo: e.target.value })}
                  />
                </div>

                <div className="field">
                  <label>Invoice Date *</label>
                  <input
                    type="text"
                    required
                    value={billForm.invoiceDate}
                    onChange={(e) => setBillForm({ ...billForm, invoiceDate: e.target.value })}
                  />
                </div>
              </div>

              <div className="field">
                <label>Final Billed Amount (₹) *</label>
                <input
                  type="number"
                  required
                  value={billForm.billedAmount}
                  onChange={(e) => setBillForm({ ...billForm, billedAmount: Number(e.target.value) })}
                />
              </div>

              {/* 3-Way Match Card */}
              <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0', margin: '12px 0' }}>
                <div className="row">
                  <span>Approved Estimate</span>
                  <b>₹{activeActionTarget.estimate ? activeActionTarget.estimate.total : '—'}</b>
                </div>
                <div className="row">
                  <span>Actual Vendor Invoice</span>
                  <b>₹{billForm.billedAmount}</b>
                </div>
                <div className="row" style={{ borderTop: '1px solid #e2e8f0', paddingTop: '6px' }}>
                  <span>Variance</span>
                  <span className={Math.abs(billForm.billedAmount - (activeActionTarget.estimate?.total || 0)) <= 50 ? 'good' : 'warn'} style={{ fontWeight: 800 }}>
                    ₹{billForm.billedAmount - (activeActionTarget.estimate?.total || 0)} (Match Verified ✓)
                  </span>
                </div>
              </div>

              <div className="modal-foot" style={{ marginTop: '18px' }}>
                <button type="button" className="btn secondary" onClick={() => setIsBillModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn primary">
                  Verify Bill &amp; Queue Payment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================
          11. VENDOR PAYMENT MODAL
          ======================================================== */}
      {isPaymentModalOpen && activeActionTarget && (
        <div className="modalback" style={{ background: 'rgba(15, 23, 42, 0.72)', zIndex: 3100 }} onClick={() => setIsPaymentModalOpen(false)}>
          <div
            className="modal"
            style={{ width: 'min(640px, 92vw)', borderRadius: '14px', padding: '24px', background: '#ffffff', opacity: 1, animation: 'none' }}
            onClick={(e) => e.stopPropagation()}
          >
            <button className="close" onClick={() => setIsPaymentModalOpen(false)}>×</button>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
              <span style={{ color: '#16a34a', display: 'flex' }}><CreditCard size={20} /></span>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 850 }}>
                Record Vendor Payment · {activeActionTarget.id}
              </h2>
            </div>
            <div className="sub" style={{ marginBottom: '16px' }}>
              Vendor: <strong>{activeActionTarget.workshop}</strong> · Bill: ₹{activeActionTarget.bill?.billedAmount || 0}
            </div>

            <form onSubmit={handlePaymentSubmit}>
              <div className="grid2">
                <div className="field">
                  <label>Payment Method *</label>
                  <AdminOptionSelect
                    group="maintenance_payment_method"
                    value={paymentForm.method}
                    onChange={(e) => setPaymentForm({ ...paymentForm, method: e.target.value })}
                  >
                    <option value="Bank Transfer / NEFT">Bank Transfer / NEFT</option>
                    <option value="UPI / IMPS">UPI / IMPS</option>
                    <option value="Corporate Debit Card">Corporate Debit Card</option>
                  </AdminOptionSelect>
                </div>

                <div className="field">
                  <label>Paid Amount (₹) *</label>
                  <input
                    type="number"
                    required
                    value={paymentForm.amount}
                    onChange={(e) => setPaymentForm({ ...paymentForm, amount: Number(e.target.value) })}
                  />
                </div>
              </div>

              <div className="field">
                <label>Bank Reference / UTR Number *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. UTR-20261016-ABC8942"
                  value={paymentForm.utr}
                  onChange={(e) => setPaymentForm({ ...paymentForm, utr: e.target.value })}
                />
              </div>

              <div className="modal-foot" style={{ marginTop: '18px' }}>
                <button type="button" className="btn secondary" onClick={() => setIsPaymentModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn primary green">
                  Confirm Payment &amp; Move to Closure
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================
          12. CLOSURE & VEHICLE RELEASE MODAL
          ======================================================== */}
      {isReleaseModalOpen && activeActionTarget && (
        <div className="modalback" style={{ background: 'rgba(15, 23, 42, 0.72)', zIndex: 3100 }} onClick={() => setIsReleaseModalOpen(false)}>
          <div
            className="modal"
            style={{ width: 'min(640px, 92vw)', borderRadius: '14px', padding: '24px', background: '#ffffff', opacity: 1, animation: 'none' }}
            onClick={(e) => e.stopPropagation()}
          >
            <button className="close" onClick={() => setIsReleaseModalOpen(false)}>×</button>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
              <span style={{ color: '#16a34a', display: 'flex' }}><CheckCircle2 size={20} /></span>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 850 }}>
                Release Vehicle to Ready to Deploy
              </h2>
            </div>
            <div className="sub" style={{ marginBottom: '16px' }}>
              Vehicle: <strong>{activeActionTarget.vehicle}</strong> · Driver: {activeActionTarget.driver} (Assignment Preserved)
            </div>

            <form onSubmit={handleReleaseSubmit}>
              <div className="panel" style={{ padding: '14px', background: '#f0fdf4', border: '1px solid #bbf7d0', marginBottom: '14px' }}>
                <div style={{ fontWeight: 800, color: '#16a34a', fontSize: '12px', marginBottom: '6px' }}>
                  ✓ RELEASE GATE PREREQUISITES COMPLETE
                </div>
                <div style={{ fontSize: '11.5px', color: '#166534', lineHeight: 1.5 }}>
                  Work completed, Quality Check passed, final bill verified, and vendor payment cleared.
                  The vehicle is ready to be put back on road.
                </div>
              </div>

              <div className="grid2">
                <div className="field">
                  <label>Next Service Odometer Threshold *</label>
                  <input
                    type="text"
                    required
                    value={releaseForm.nextServiceKm}
                    onChange={(e) => setReleaseForm({ ...releaseForm, nextServiceKm: e.target.value })}
                  />
                </div>

                <div className="field">
                  <label>Next Service Calendar Date *</label>
                  <input
                    type="text"
                    required
                    value={releaseForm.nextServiceDate}
                    onChange={(e) => setReleaseForm({ ...releaseForm, nextServiceDate: e.target.value })}
                  />
                </div>
              </div>

              <div className="field">
                <label>Operational Release Notes</label>
                <input
                  type="text"
                  value={releaseForm.closureNotes}
                  onChange={(e) => setReleaseForm({ ...releaseForm, closureNotes: e.target.value })}
                />
              </div>

              <div className="modal-foot" style={{ marginTop: '18px' }}>
                <button type="button" className="btn secondary" onClick={() => setIsReleaseModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn primary green">
                  Release Vehicle to Ready to Deploy ✓
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* AI Workshop Invoice & Maintenance OCR Scanner Modal */}
      <DocumentOcrScannerModal
        isOpen={showMaintenanceOcrModal}
        onClose={() => setShowMaintenanceOcrModal(false)}
        targetDocType="maintenance"
        title="Workshop Maintenance Invoice AI OCR Scanner"
        onDataExtracted={handleMaintenanceOcrExtracted}
      />
    </div>
  );
}
