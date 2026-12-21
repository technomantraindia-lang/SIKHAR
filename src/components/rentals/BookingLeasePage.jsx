import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  FileText,
  Plus,
  RefreshCw,
  Search,
  CheckCircle2,
  Clock,
  Car,
  Users,
  Shield,
  CreditCard,
  ChevronRight,
  ChevronDown,
  ArrowLeft,
  ArrowRight,
  TrendingUp,
  Receipt,
  Download,
  Eye,
  RotateCcw,
  Edit,
  Lock,
  Unlock,
  Info,
  X,
  Scan,
  Camera,
  Calendar,
  AlertTriangle,
  Phone,
  Filter
} from '../common/Icons';
import {
  fetchLeasesApi,
  createLeaseApi,
  signLeaseAgreementApi,
  confirmLeaseDepositApi,
  activateLeaseApi,
  endLeaseApi,
  fetchDriversApi,
  fetchFleetTowerApi,
  fetchAssignmentsApi,
  fetchRentalLeavesApi,
  createRentalLeaveApi
} from '../../services/api';
import AdminOptionSelect from '../common/AdminOptionSelect';
import CommercialLeaseAgreementPreviewModal from './CommercialLeaseAgreementPreviewModal';
import DocumentOcrScannerModal from '../common/DocumentOcrScannerModal';
import { exportToExcelSheet } from '../../utils/exportExcel';

const LEASE_DRAFT_STORAGE_KEY = 'sikhar_booking_lease_draft_v2';
const LEGACY_LEASE_DRAFT_STORAGE_KEY = 'sikhar_booking_lease_draft_v1';

function formatLeaseDate(value) {
  if (!value) return 'Not set';
  const str = String(value).trim();
  const match = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    const dt = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  }
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return str;
  return parsed.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function getLocalTodayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function calculateLeaseDays(startStr, endStr) {
  if (!startStr || !endStr || endStr < startStr) return 0;
  const s = new Date(`${startStr}T00:00:00`);
  const e = new Date(`${endStr}T00:00:00`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return 0;
  return Math.round((e - s) / (1000 * 60 * 60 * 24)) + 1;
}

export default function BookingLeasePage({ onNavigate, onBackToDashboard }) {
  const [loading, setLoading] = useState(true);
  const [leases, setLeases] = useState([]);
  const [summary, setSummary] = useState({});
  const [drivers, setDrivers] = useState([]);
  const [vehicles, setVehicles] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [leavesSummary, setLeavesSummary] = useState({});
  const [leaveActionId, setLeaveActionId] = useState(null);
  const [adminLeaveStart, setAdminLeaveStart] = useState(() => getLocalTodayIso());
  const [adminLeaveEnd, setAdminLeaveEnd] = useState(() => getLocalTodayIso());
  const [adminLeaveReason, setAdminLeaveReason] = useState('Driver Absent');
  const [adminLeaveNotes, setAdminLeaveNotes] = useState('');
  const [markLeaveModalLease, setMarkLeaveModalLease] = useState(null);
  const [toastMessage, setToastMessage] = useState(null);

  // Tab View: 'active' | 'new' | 'revshare'
  const [activeTab, setActiveTab] = useState(() => {
    try {
      return localStorage.getItem('sikhar_lease_active_tab') || 'active';
    } catch {
      return 'active';
    }
  });

  // Filter, Sort, Date & Pagination
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [dealFilter, setDealFilter] = useState('all');
  const [timePreset, setTimePreset] = useState('all'); // 'all' | 'active_today' | 'started_7d' | 'mtd' | 'custom'
  const [customFilterStart, setCustomFilterStart] = useState(() => `${getLocalTodayIso().slice(0, 7)}-01`);
  const [customFilterEnd, setCustomFilterEnd] = useState(() => getLocalTodayIso());
  const [showDateMenu, setShowDateMenu] = useState(false);
  const [showFiltersPanel, setShowFiltersPanel] = useState(false);
  const [depositFilter, setDepositFilter] = useState('all'); // 'all' | 'pending' | 'held'
  const [leaveOnlyFilter, setLeaveOnlyFilter] = useState(false);
  const [selectedLeaseIds, setSelectedLeaseIds] = useState(() => new Set());
  const [openLeaseMenuId, setOpenLeaseMenuId] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [leasePageSize, setLeasePageSize] = useState(10);
  const leaseDateMenuRef = useRef(null);

  useEffect(() => {
    const handleOutside = (e) => {
      if (leaseDateMenuRef.current && !leaseDateMenuRef.current.contains(e.target)) {
        setShowDateMenu(false);
      }
      if (!e.target.closest?.('[data-lease-action-root]')) {
        setOpenLeaseMenuId(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // Selected lease for agreement document inspection modal
  const [inspectLease, setInspectLease] = useState(null);

  // =========================================================================
  // 5-STAGE LEASE CREATION WIZARD STATE (PDF Page 5: Customer to Active Lease)
  // =========================================================================
  const [wizardStep, setWizardStep] = useState(1);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Driver Selection, Autocomplete & Data Locking State
  const [driverSearchQuery, setDriverSearchQuery] = useState('');
  const [selectedDriverId, setSelectedDriverId] = useState('');
  const [isDriverDropdownOpen, setIsDriverDropdownOpen] = useState(false);
  const [isEditingDetails, setIsEditingDetails] = useState(false);
  const [assignedVehicleSource, setAssignedVehicleSource] = useState('');

  // Form Fields
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [aadhaar, setAadhaar] = useState('');
  const [isAadhaarVerified, setIsAadhaarVerified] = useState(true);
  const [drivingLicence, setDrivingLicence] = useState('');
  const [referenceName, setReferenceName] = useState('');
  const [referencePhone, setReferencePhone] = useState('');
  const [address, setAddress] = useState('');
  const [hasLivePhoto, setHasLivePhoto] = useState(true);

  // Step 2: Deal configuration
  const [dealType, setDealType] = useState('Fixed Lease'); // 'Fixed Lease' | 'Revenue Share'
  const [billingFrequency, setBillingFrequency] = useState('Daily');
  const [rateAmount, setRateAmount] = useState(1000);
  const [taxPercent, setTaxPercent] = useState(5);
  const [securityDeposit, setSecurityDeposit] = useState('');
  const [driverSharePercent, setDriverSharePercent] = useState(20);
  const [sikharSharePercent, setSikharSharePercent] = useState(80);
  const [useSlabs, setUseSlabs] = useState(true);
  const [revenueSlabs, setRevenueSlabs] = useState([
    { minAmount: 0, maxAmount: 2499, driverPercent: 20, sikharPercent: 80 },
    { minAmount: 2500, maxAmount: 2999, driverPercent: 25, sikharPercent: 75 },
    { minAmount: 3000, maxAmount: 3499, driverPercent: 28, sikharPercent: 72 },
    { minAmount: 3500, maxAmount: 3999, driverPercent: 35, sikharPercent: 65 },
    { minAmount: 4000, maxAmount: '', driverPercent: 40, sikharPercent: 60 }
  ]);
  const [rapidoDriverId, setRapidoDriverId] = useState('RAPIDO-RJ1024');
  const [billingStartDate, setBillingStartDate] = useState(getLocalTodayIso());
  const [leaseEndDate, setLeaseEndDate] = useState('');

  // Step 3: Vehicle Inventory Selection
  const [selectedVehicleReg, setSelectedVehicleReg] = useState('');
  const [selectedVehicleObj, setSelectedVehicleObj] = useState(null);
  const [vehicleSearchQuery, setVehicleSearchQuery] = useState('');

  const inferVehicleFuel = (v) => {
    if (v?.type && String(v.type).trim()) return String(v.type).trim();
    const model = String(v?.model || '').toLowerCase();
    if (model.includes('cng')) return 'CNG';
    if (/(ev|tigor|tiago|nexon|xpress)/.test(model)) return 'EV';
    return 'CNG';
  };

  // Step 4: Agreement & Deposit Confirmation
  const [isAgreementSigned, setIsAgreementSigned] = useState(false);
  const [isDepositConfirmed, setIsDepositConfirmed] = useState(false);
  const [depositReceiptRef, setDepositReceiptRef] = useState('');

  const depositDisplay = securityDeposit === '' || securityDeposit === null
    ? 'Not entered'
    : `₹${Number(securityDeposit).toLocaleString('en-IN')}`;
  const numericInputValue = (value) => Number(String(value ?? '').replace(/[^0-9.]/g, ''));

  // Agreement Preview & Document OCR Modals
  const [showAgreementPreviewModal, setShowAgreementPreviewModal] = useState(false);
  const [showOcrScannerModal, setShowOcrScannerModal] = useState(false);
  const [ocrTargetType, setOcrTargetType] = useState('all');
  const [draftHydrated, setDraftHydrated] = useState(false);

  const draftPayload = JSON.stringify({
    activeTab,
    wizardStep,
    driverSearchQuery,
    selectedDriverId,
    customerName,
    customerPhone,
    aadhaar,
    isAadhaarVerified,
    drivingLicence,
    referenceName,
    referencePhone,
    address,
    hasLivePhoto,
    dealType,
    billingFrequency,
    rateAmount,
    taxPercent,
    securityDeposit,
    driverSharePercent,
    sikharSharePercent,
    rapidoDriverId,
    billingStartDate,
    leaseEndDate,
    selectedVehicleReg,
    selectedVehicleObj,
    assignedVehicleSource,
    isAgreementSigned,
    isDepositConfirmed,
    depositReceiptRef,
    isEditingDetails
  });

  useEffect(() => {
    try {
      // Remove legacy draft key so stale preselected drivers are never restored on empty search
      localStorage.removeItem(LEGACY_LEASE_DRAFT_STORAGE_KEY);
      const saved = localStorage.getItem(LEASE_DRAFT_STORAGE_KEY);
      if (!saved) return;
      const draft = JSON.parse(saved);
      if (!draft || draft.activeTab !== 'new') return;

      setActiveTab('new');
      if (draft.wizardStep) setWizardStep(draft.wizardStep);

      const hasSearchText = Boolean(draft.driverSearchQuery && String(draft.driverSearchQuery).trim().length > 0);
      if (hasSearchText) {
        setDriverSearchQuery(draft.driverSearchQuery);
        if (draft.selectedDriverId !== undefined) setSelectedDriverId(draft.selectedDriverId);
        if (draft.customerName !== undefined) setCustomerName(draft.customerName);
        if (draft.customerPhone !== undefined) setCustomerPhone(draft.customerPhone);
        if (draft.aadhaar !== undefined) setAadhaar(draft.aadhaar);
        if (draft.isAadhaarVerified !== undefined) setIsAadhaarVerified(draft.isAadhaarVerified);
        if (draft.drivingLicence !== undefined) setDrivingLicence(draft.drivingLicence);
        if (draft.referenceName !== undefined) setReferenceName(draft.referenceName);
        if (draft.referencePhone !== undefined) setReferencePhone(draft.referencePhone);
        if (draft.address !== undefined) setAddress(draft.address);
        if (draft.hasLivePhoto !== undefined) setHasLivePhoto(draft.hasLivePhoto);
        if (draft.selectedVehicleReg !== undefined) setSelectedVehicleReg(draft.selectedVehicleReg);
        if (draft.selectedVehicleObj !== undefined) setSelectedVehicleObj(draft.selectedVehicleObj);
        if (draft.assignedVehicleSource !== undefined) setAssignedVehicleSource(draft.assignedVehicleSource);
        if (draft.isEditingDetails !== undefined) setIsEditingDetails(draft.isEditingDetails);
      } else {
        setWizardStep(1);
      }

      if (draft.dealType !== undefined) setDealType(draft.dealType);
      if (draft.billingFrequency !== undefined) setBillingFrequency(draft.billingFrequency);
      if (draft.rateAmount !== undefined) setRateAmount(draft.rateAmount);
      if (draft.taxPercent !== undefined) setTaxPercent(draft.taxPercent);
      if (draft.securityDeposit !== undefined) setSecurityDeposit(draft.securityDeposit);
      if (draft.driverSharePercent !== undefined) setDriverSharePercent(draft.driverSharePercent);
      if (draft.sikharSharePercent !== undefined) setSikharSharePercent(draft.sikharSharePercent);
      if (draft.rapidoDriverId !== undefined) setRapidoDriverId(draft.rapidoDriverId);
      if (draft.billingStartDate !== undefined) {
        const todayIso = getLocalTodayIso();
        setBillingStartDate(draft.billingStartDate && draft.billingStartDate >= todayIso ? draft.billingStartDate : todayIso);
      }
      if (draft.leaseEndDate !== undefined && draft.leaseEndDate >= getLocalTodayIso()) {
        setLeaseEndDate(draft.leaseEndDate);
      }
      if (hasSearchText && draft.isAgreementSigned !== undefined) setIsAgreementSigned(draft.isAgreementSigned);
      if (hasSearchText && draft.isDepositConfirmed !== undefined) setIsDepositConfirmed(draft.isDepositConfirmed);
      if (hasSearchText && draft.depositReceiptRef !== undefined) setDepositReceiptRef(draft.depositReceiptRef);
    } catch (error) {
      console.warn('Could not restore the lease draft:', error);
    } finally {
      setDraftHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (!draftHydrated || activeTab !== 'new') return;
    localStorage.setItem(LEASE_DRAFT_STORAGE_KEY, draftPayload);
  }, [activeTab, draftHydrated, draftPayload]);

  const clearLeaseDraft = () => {
    try {
      localStorage.removeItem(LEASE_DRAFT_STORAGE_KEY);
    } catch {
      // ignore storage failures
    }
  };

  const handleOcrExtracted = (data) => {
    if (data.name) setCustomerName(data.name);
    if (data.drivingLicence) setDrivingLicence(data.drivingLicence);
    if (data.aadhaar) setAadhaar(data.aadhaar);
    if (data.address) setAddress(data.address);
    setIsEditingDetails(true);
    showToast(`✓ OCR scanned: Extracted ${data.docType || 'Document'} details.`);
  };

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3800);
  };

  // Driver Selection Handler
  const handleSelectDriver = useCallback((drv, fleetList = vehicles) => {
    if (!drv) return;
    setSelectedDriverId(drv.id || drv.name);
    setDriverSearchQuery(drv.name || '');
    setIsDriverDropdownOpen(false);

    // Populate Driver KYC fields
    setCustomerName(drv.name || '');
    setCustomerPhone(drv.phone || '');

    const kyc = drv.kyc || {};
    setAadhaar(kyc.aadhaar || '');
    setIsAadhaarVerified(kyc.aadhaarVerified !== false);
    setDrivingLicence(kyc.drivingLicence || '');
    setAddress(kyc.address || drv.location || drv.city || '');

    if (kyc.reference && kyc.reference.name) {
      setReferenceName(kyc.reference.name);
      setReferencePhone(kyc.reference.phone || '');
    } else if (drv.altPhone) {
      setReferenceName('Emergency Contact / Alt');
      setReferencePhone(drv.altPhone);
    } else {
      setReferenceName('');
      setReferencePhone('');
    }

    // Auto-fetch assigned vehicle details (Vehicle Assignment Terminal / Driver Profile)
    let assignedReg = '';
    let matchedVehObj = null;
    let source = '';

    // Priority 1: Check active vehicle assignments from the Vehicle Assignment terminal
    const asgMatch = assignments.find(
      (a) =>
        (a.driverId && a.driverId === drv.id) ||
        (a.driverName && a.driverName.toLowerCase() === drv.name?.toLowerCase())
    );

    if (asgMatch && asgMatch.assignedVehicle?.registration) {
      assignedReg = asgMatch.assignedVehicle.registration;
      matchedVehObj = {
        registration: asgMatch.assignedVehicle.registration,
        model: asgMatch.assignedVehicle.model || 'Commercial Vehicle',
        type: asgMatch.assignedVehicle.type || 'CNG',
        status: 'Assigned 1:1',
        location: 'Assigned Terminal'
      };
      source = `Directly Paired in Vehicle Assignment (${asgMatch.id})`;
    } else if (drv.vehicle && drv.vehicle.registration && drv.vehicle.registration !== 'Unassigned') {
      assignedReg = drv.vehicle.registration;
      const foundInFleet = fleetList.find(
        (v) => v.registration?.toUpperCase() === assignedReg.toUpperCase()
      );
      matchedVehObj = foundInFleet || {
        registration: assignedReg,
        model: drv.vehicle.model || 'Commercial Vehicle',
        type: drv.vehicle.type || 'CNG',
        status: drv.vehicle.status || 'Assigned 1:1',
        location: drv.location || 'Gurgaon Hub',
        odometer: '18,400 km'
      };
      source = 'Assigned via Vehicle Assignment Terminal';
    } else {
      // Check fleet for any vehicle assigned to this driver
      const fleetVeh = fleetList.find(
        (v) =>
          (v.assignedDriver &&
            (v.assignedDriver.name?.toLowerCase() === drv.name?.toLowerCase() ||
              v.assignedDriver.id === drv.id)) ||
          (v.currentDriver &&
            (v.currentDriver.name?.toLowerCase() === drv.name?.toLowerCase() ||
              v.currentDriver.id === drv.id))
      );
      if (fleetVeh) {
        assignedReg = fleetVeh.registration;
        matchedVehObj = fleetVeh;
        source = 'Assigned via Vehicle Assignment Tower';
      }
    }

    if (assignedReg && matchedVehObj) {
      setSelectedVehicleReg(assignedReg);
      setSelectedVehicleObj(matchedVehObj);
      setAssignedVehicleSource(source);
    } else {
      setSelectedVehicleReg('');
      setSelectedVehicleObj(null);
      setAssignedVehicleSource('');
    }

    // Locked by default as requested
    setIsEditingDetails(false);
  }, [vehicles, assignments]);

  const handleClearDriverSelection = () => {
    setSelectedDriverId('');
    setDriverSearchQuery('');
    setIsDriverDropdownOpen(false);
    setCustomerName('');
    setCustomerPhone('');
    setAadhaar('');
    setDrivingLicence('');
    setReferenceName('');
    setReferencePhone('');
    setAddress('');
    setSelectedVehicleReg('');
    setSelectedVehicleObj(null);
    setAssignedVehicleSource('');
    setIsEditingDetails(false);
  };

  const resetLeaseWizard = () => {
    clearLeaseDraft();
    handleClearDriverSelection();
    setDriverSearchQuery('');
    setDealType('Fixed Lease');
    setBillingFrequency('Daily');
    setRateAmount(1000);
    setTaxPercent(5);
    setSecurityDeposit('');
    setDriverSharePercent(20);
    setSikharSharePercent(80);
    setRevenueSlabs([
      { minAmount: 0, maxAmount: 2499, driverPercent: 20, sikharPercent: 80 },
      { minAmount: 2500, maxAmount: 2999, driverPercent: 25, sikharPercent: 75 },
      { minAmount: 3000, maxAmount: 3499, driverPercent: 28, sikharPercent: 72 },
      { minAmount: 3500, maxAmount: 3999, driverPercent: 35, sikharPercent: 65 },
      { minAmount: 4000, maxAmount: '', driverPercent: 40, sikharPercent: 60 }
    ]);
    setRapidoDriverId('');
    setBillingStartDate(getLocalTodayIso());
    setLeaseEndDate('');
    setIsAgreementSigned(false);
    setIsDepositConfirmed(false);
    setDepositReceiptRef('');
    setWizardStep(1);
  };

  // Load backend data
  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const [leasesRes, driversRes, fleetRes, asgRes, leavesRes] = await Promise.all([
        fetchLeasesApi('all', 'all', ''),
        fetchDriversApi('all', 'all'),
        fetchFleetTowerApi('all'),
        fetchAssignmentsApi(),
        fetchRentalLeavesApi({}).catch(() => null)
      ]);

      if (leasesRes) {
        setLeases(leasesRes.leases || (Array.isArray(leasesRes) ? leasesRes : []));
        setSummary(leasesRes.summary || {});
      }
      if (leavesRes) {
        setLeavesSummary(leavesRes.summary || {});
      }
      if (fleetRes && fleetRes.vehicles) {
        setVehicles(fleetRes.vehicles);
      }
      if (driversRes && driversRes.drivers) {
        setDrivers(driversRes.drivers);
      }
      if (asgRes && asgRes.activeAssignments) {
        setAssignments(asgRes.activeAssignments);
      }
    } catch (err) {
      console.error('Failed to load rentals data:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Handle prefill from Vehicle Assignment or other navigation
  useEffect(() => {
    try {
      const prefillDriverId = localStorage.getItem('sikhar_lease_prefill_driver_id');
      const prefillDriverName = localStorage.getItem('sikhar_lease_prefill_driver_name');
      const prefillVehReg = localStorage.getItem('sikhar_lease_prefill_veh_reg');
      const prefillVehModel = localStorage.getItem('sikhar_lease_prefill_veh_model');
      const prefillVehType = localStorage.getItem('sikhar_lease_prefill_veh_type');

      if (prefillDriverId && drivers.length > 0) {
        setActiveTab('new');
        const found = drivers.find(d => d.id === prefillDriverId || d.name.toLowerCase() === (prefillDriverName || '').toLowerCase());
        if (found) {
          handleSelectDriver(found, vehicles);
        } else {
          setCustomerName(prefillDriverName || '');
          setSelectedDriverId(prefillDriverId);
        }

        if (prefillVehReg) {
          setSelectedVehicleReg(prefillVehReg);
          setSelectedVehicleObj({
            registration: prefillVehReg,
            model: prefillVehModel || 'Commercial Vehicle',
            type: prefillVehType || 'CNG'
          });
          setAssignedVehicleSource('Directly attached from Vehicle Assignment');
        }

        localStorage.removeItem('sikhar_lease_prefill_driver_id');
        localStorage.removeItem('sikhar_lease_prefill_driver_name');
        localStorage.removeItem('sikhar_lease_prefill_driver_phone');
        localStorage.removeItem('sikhar_lease_prefill_veh_reg');
        localStorage.removeItem('sikhar_lease_prefill_veh_model');
        localStorage.removeItem('sikhar_lease_prefill_veh_type');
        localStorage.removeItem('sikhar_lease_prefill_assignment_id');
        localStorage.removeItem('sikhar_lease_active_tab');
      }
    } catch (e) {
      console.error(e);
    }
  }, [drivers, vehicles, handleSelectDriver]);

  // Direct lease activation handler for Pending Activation leases
  const handleDirectActivateLease = async (leaseId) => {
    try {
      setLoading(true);
      const res = await activateLeaseApi(leaseId);
      showToast(`✅ ${res.message || 'Lease agreement activated successfully!'}`);
      await loadData();
    } catch (err) {
      console.error('Activation error:', err);
      alert(err.message || 'Failed to activate lease.');
    } finally {
      setLoading(false);
    }
  };

  const handleEndLease = async (leaseId) => {
    try {
      setLoading(true);
      const res = await endLeaseApi(leaseId, 'Ended by Administrator');
      showToast(`✓ ${res.message || 'Lease ended and vehicle released to yard.'}`);
      await loadData();
    } catch (err) {
      console.error('End lease error:', err);
      alert(err.message || 'Failed to end lease.');
    } finally {
      setLoading(false);
    }
  };

  const handleAdminMarkLeaveSubmit = async (e, overrideLeaseId = '') => {
    if (e && e.preventDefault) e.preventDefault();
    if (!overrideLeaseId) return;
    try {
      setLeaveActionId('create-admin-leave');
      const res = await createRentalLeaveApi({
        leaseId: overrideLeaseId,
        startDate: adminLeaveStart,
        endDate: adminLeaveEnd || adminLeaveStart,
        reason: adminLeaveReason,
        notes: adminLeaveNotes,
        source: 'admin'
      });
      showToast(`✅ ${res?.message || 'Driver marked absent / on leave — no lease rent cut.'}`);
      setAdminLeaveNotes('');
      setMarkLeaveModalLease(null);
      await loadData();
    } catch (err) {
      alert(err.message || 'Could not mark driver leave.');
    } finally {
      setLeaveActionId(null);
    }
  };

  // Overlap validation helper: checks if driver, phone, or vehicle is already assigned on an active/pending lease
  const findActiveOverlapConflict = ({
    checkDriver = false,
    checkPhone = false,
    checkVehicle = '',
    startDate = billingStartDate,
    endDate = leaseEndDate
  } = {}) => {
    const todayIso = getLocalTodayIso();
    const s1 = startDate || todayIso;
    const e1 = endDate || '9999-12-31';
    const normPhone = (p) => {
      const d = String(p || '').replace(/\D/g, '');
      return d.length >= 10 ? d.slice(-10) : d;
    };
    const candPhone = normPhone(customerPhone);
    const candName = String(customerName || '').trim().toLowerCase();
    const candDriverId = String(selectedDriverId || '').trim().toLowerCase();
    const candVeh = String(checkVehicle || '').trim().toUpperCase().replace(/\s+/g, '');

    for (const l of (leases || [])) {
      const st = String(l.status || '').toLowerCase();
      if (st === 'ended' || st === 'expired' || st === 'cancelled') continue;
      const e2 = String(l.endDate || '').slice(0, 10) || '9999-12-31';
      if (e2 < todayIso) continue;
      const s2 = String(l.startDate || '').slice(0, 10) || '1970-01-01';
      if (!(s1 <= e2 && s2 <= e1)) continue;

      if (candVeh) {
        const exVeh = String(l.vehicleRegistration || '').trim().toUpperCase().replace(/\s+/g, '');
        if (exVeh && exVeh === candVeh) {
          return {
            field: 'vehicle',
            lease: l,
            leaseNumber: l.leaseNumber,
            endDate: l.endDate,
            message: `Vehicle ${l.vehicleRegistration} is already assigned to ${l.driverName || l.customerName} (${l.leaseNumber}) until ${formatLeaseDate(l.endDate)}.`
          };
        }
      }

      if (checkPhone && candPhone) {
        const exPhone = normPhone(l.driverPhone || l.customerPhone);
        if (exPhone && exPhone === candPhone) {
          return {
            field: 'phone',
            lease: l,
            leaseNumber: l.leaseNumber,
            endDate: l.endDate,
            message: `Phone number ${customerPhone} is already assigned on ${l.leaseNumber} (${l.vehicleRegistration}) until ${formatLeaseDate(l.endDate)}.`
          };
        }
      }

      if (checkDriver) {
        const exDriverId = String(l.driverId || '').trim().toLowerCase();
        const exName = String(l.driverName || l.customerName || '').trim().toLowerCase();
        if ((candDriverId && exDriverId && candDriverId === exDriverId) || (candName && exName && candName === exName)) {
          return {
            field: 'driver',
            lease: l,
            leaseNumber: l.leaseNumber,
            endDate: l.endDate,
            message: `Driver ${l.driverName || l.customerName} is already assigned on ${l.leaseNumber} (${l.vehicleRegistration}) until ${formatLeaseDate(l.endDate)}.`
          };
        }
      }
    }
    return null;
  };

  // Handle vehicle selection
  const handleSelectVehicle = (v) => {
    const conflict = findActiveOverlapConflict({ checkVehicle: v.registration });
    if (conflict) {
      alert(conflict.message);
      return;
    }
    setSelectedVehicleReg(v.registration);
    setSelectedVehicleObj(v);
  };

  // Handle revenue share percentage changes
  const handleDriverShareChange = (val) => {
    const dVal = Math.min(100, Math.max(0, Number(val) || 0));
    setDriverSharePercent(dVal);
    setSikharSharePercent(100 - dVal);
  };

  // Confirm pending security deposit
  const handleConfirmLeaseDeposit = async (leaseId, amount, ref) => {
    try {
      setLoading(true);
      const res = await confirmLeaseDepositApi(leaseId, amount, ref);
      showToast(`✅ ${res.message || 'Security deposit confirmed!'}`);
      await loadData();
    } catch (err) {
      console.error('Deposit confirmation error:', err);
      alert(err.message || 'Failed to confirm deposit.');
    } finally {
      setLoading(false);
    }
  };

  // Complete and submit lease creation
  const handleActivateLease = async () => {
    if (!selectedDriverId || !customerName.trim() || !customerPhone.trim()) {
      alert('Please select a registered driver and confirm the customer contact details.');
      return;
    }
    if (!selectedVehicleReg) {
      alert('Please select a vehicle asset from inventory.');
      return;
    }
    const normalizedDealType = String(dealType || '').trim();
    const normalizedBillingFrequency = String(billingFrequency || '').trim() || (normalizedDealType ? 'Daily' : '');
    const normalizedRateAmount = numericInputValue(rateAmount);
    const normalizedSecurityDeposit = numericInputValue(securityDeposit);
    const isRevShareDeal = normalizedDealType.toLowerCase().includes('revenue');
    const cleanTaxPct = Math.max(0, Number(taxPercent) || 0);
    const gstPerDayAmount = isRevShareDeal
      ? 0
      : Math.round(normalizedRateAmount * (cleanTaxPct / 100) * 100) / 100;
    const totalRateWithGst = isRevShareDeal
      ? 0
      : Math.round((normalizedRateAmount + gstPerDayAmount) * 100) / 100;

    if (!normalizedDealType || !normalizedBillingFrequency || normalizedRateAmount <= 0 || normalizedSecurityDeposit <= 0) {
      alert('Please complete the lease model, billing frequency, rate, and security deposit.');
      return;
    }
    if (!billingStartDate || !leaseEndDate) {
      alert('Please select both the Lease Start Date and Lease End Date.');
      return;
    }
    if (leaseEndDate < billingStartDate) {
      alert('Lease End Date cannot be earlier than the Lease Start Date.');
      return;
    }
    if (!isAgreementSigned) {
      alert('Agreement must be signed before activation.');
      return;
    }

    try {
      setIsSubmitting(true);
      const payload = {
        customerName,
        customerPhone,
        aadhaar,
        drivingLicence,
        address,
        referenceName,
        referencePhone,
        dealType: normalizedDealType,
        billingFrequency: normalizedBillingFrequency,
        baseRateAmount: normalizedRateAmount,
        gstAmountPerDay: gstPerDayAmount,
        gstIncludedInRate: !isRevShareDeal,
        rateAmount: isRevShareDeal ? normalizedRateAmount : totalRateWithGst,
        driverSharePercent: Number(driverSharePercent) || 20,
        sikharSharePercent: Number(sikharSharePercent) || 80,
        revenueSlabs: normalizedDealType.toLowerCase().includes('revenue') && useSlabs ? revenueSlabs : [],
        rapidoDriverId,
        taxPercent: cleanTaxPct,
        securityDeposit: normalizedSecurityDeposit,
        depositStatus: isDepositConfirmed ? 'Held in Escrow' : 'Pending',
        depositPaid: isDepositConfirmed ? normalizedSecurityDeposit : 0,
        depositPending: isDepositConfirmed ? 0 : normalizedSecurityDeposit,
        depositReceiptRef: isDepositConfirmed ? depositReceiptRef : '',
        isDepositConfirmed,
        agreementSigned: isAgreementSigned,
        vehicleRegistration: selectedVehicleReg,
        vehicleModel: selectedVehicleObj ? selectedVehicleObj.model : '',
        vehicleType: selectedVehicleObj ? selectedVehicleObj.type : '',
        driverId: selectedDriverId || '',
        driverName: customerName,
        driverPhone: customerPhone,
        startDate: billingStartDate,
        endDate: leaseEndDate,
        autoActivate: true
      };

      const res = await createLeaseApi(payload);
      showToast(
        res?.message ||
          (res?.data?.status === 'Active' || isDepositConfirmed
            ? 'Lease activated successfully!'
            : `Lease saved as Pending Activation — ₹${Number(securityDeposit).toLocaleString('en-IN')} security deposit will auto-activate lease once paid in full via FIFO.`)
      );
      setActiveTab('active');
      clearLeaseDraft();
      setWizardStep(1);
      setIsAgreementSigned(false);
      setIsDepositConfirmed(false);
      setVehicleSearchQuery('');
      loadData();
    } catch (err) {
      console.error('Lease creation error:', err);
      alert(err.message || 'Failed to create lease agreement.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Filtered drivers for typeahead autocomplete
  const filteredDrivers = drivers.filter((d) => {
    if (!driverSearchQuery.trim()) return true;
    const q = driverSearchQuery.toLowerCase();
    const nameMatch = d.name && d.name.toLowerCase().includes(q);
    const phoneMatch = d.phone && d.phone.includes(q);
    const regMatch =
      d.vehicle &&
      d.vehicle.registration &&
      d.vehicle.registration.toLowerCase().includes(q);
    return nameMatch || phoneMatch || regMatch;
  });

  const todayIso = getLocalTodayIso();

  // Filtered leases for instant, zero-flicker search, status, date, and extra filters
  const baseScopedLeases = leases.filter((l) => {
    if (timePreset === 'active_today') {
      const sIso = String(l.startDate || '').slice(0, 10);
      const eIso = String(l.endDate || '2999-12-31').slice(0, 10);
      if (sIso && todayIso < sIso) return false;
      if (eIso && todayIso > eIso) return false;
    } else if (timePreset === 'started_7d') {
      const sIso = String(l.startDate || '').slice(0, 10);
      const dt = new Date(`${todayIso}T00:00:00Z`);
      dt.setUTCDate(dt.getUTCDate() - 6);
      const minIso = dt.toISOString().slice(0, 10);
      if (!sIso || sIso < minIso || sIso > todayIso) return false;
    } else if (timePreset === 'mtd') {
      const sIso = String(l.startDate || '').slice(0, 10);
      const monthStart = `${todayIso.slice(0, 7)}-01`;
      if (!sIso || sIso < monthStart || sIso > todayIso) return false;
    } else if (timePreset === 'custom') {
      const sIso = String(l.startDate || '').slice(0, 10);
      const eIso = String(l.endDate || sIso || '2999-12-31').slice(0, 10);
      const fStart = customFilterStart <= customFilterEnd ? customFilterStart : customFilterEnd;
      const fEnd = customFilterStart <= customFilterEnd ? customFilterEnd : customFilterStart;
      if (sIso && sIso > fEnd) return false;
      if (eIso && eIso < fStart) return false;
    }

    if (depositFilter === 'pending' && l.depositStatus !== 'Pending') return false;
    if (depositFilter === 'held' && l.depositStatus === 'Pending') return false;
    if (leaveOnlyFilter && !l.todayOnLeave && !(Array.isArray(l.approvedLeaveDates) && l.approvedLeaveDates.length > 0)) return false;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      return (
        (l.customerName && l.customerName.toLowerCase().includes(q)) ||
        (l.customerPhone && l.customerPhone.includes(q)) ||
        (l.driverName && l.driverName.toLowerCase().includes(q)) ||
        (l.driverPhone && l.driverPhone.includes(q)) ||
        (l.vehicleRegistration && l.vehicleRegistration.toLowerCase().includes(q)) ||
        (l.vehicleModel && l.vehicleModel.toLowerCase().includes(q)) ||
        (l.id && l.id.toLowerCase().includes(q)) ||
        (l.leaseNumber && l.leaseNumber.toLowerCase().includes(q))
      );
    }
    return true;
  });

  const filteredLeases = useMemo(() => {
    const tabFiltered = baseScopedLeases.filter((l) => {
      if (statusFilter === 'active' && l.status !== 'Active') return false;
      if (statusFilter === 'pending' && !l.status?.toLowerCase().includes('pending')) return false;
      if (statusFilter === 'ended' && l.status !== 'Ended' && l.status !== 'Expired') return false;

      if (dealFilter === 'fixed' && !l.dealType?.toLowerCase().includes('fixed')) return false;
      if (dealFilter === 'revenue' && !l.dealType?.toLowerCase().includes('revenue')) return false;
      return true;
    });

    return [...tabFiltered].sort((a, b) =>
      String(b.leaseNumber || '').localeCompare(String(a.leaseNumber || '')),
    );
  }, [baseScopedLeases, statusFilter, dealFilter]);

  const timePresetLabel = useMemo(() => {
    if (timePreset === 'active_today') return 'Active Today';
    if (timePreset === 'started_7d') return 'Started Last 7D';
    if (timePreset === 'mtd') return 'Started This Month';
    if (timePreset === 'custom') return `${formatLeaseDate(customFilterStart)} – ${formatLeaseDate(customFilterEnd)}`;
    return 'All Time';
  }, [timePreset, customFilterStart, customFilterEnd]);

  const handleExportLeasesExcel = () => {
    const sourceRows = selectedLeaseIds.size > 0
      ? filteredLeases.filter((r) => selectedLeaseIds.has(r.id))
      : filteredLeases;
    if (sourceRows.length === 0) {
      showToast('No leases to export for current view.');
      return;
    }
    exportToExcelSheet({
      fileName: `Sikhar_Bookings_Leases_${todayIso}.xls`,
      sheetName: 'Bookings & Leases',
      columns: [
        { key: 'leaseNumber', label: 'Lease ID' },
        { key: 'id', label: 'Order ID' },
        { label: 'Driver / Customer', value: (l) => l.customerName || l.driverName || '' },
        { label: 'Phone', value: (l) => l.customerPhone || l.driverPhone || '' },
        { key: 'vehicleRegistration', label: 'Vehicle Plate' },
        { key: 'vehicleModel', label: 'Vehicle Model' },
        { key: 'dealType', label: 'Lease Type' },
        { label: 'Plan / Rate', value: (l) => l.rateDisplay || (l.rateAmount ? `₹${l.rateAmount} / daily` : 'Custom') },
        { label: 'Security Deposit (INR)', type: 'number', value: (l) => Number(l.securityDeposit || 0) },
        { label: 'Deposit Status', value: (l) => (l.depositStatus === 'Pending' ? 'Pending Security Deposit' : 'Security Deposit Paid') },
        { key: 'status', label: 'Status' },
        { label: 'Start Date', value: (l) => String(l.startDate || '').slice(0, 10) },
        { label: 'End Date', value: (l) => String(l.endDate || '').slice(0, 10) },
      ],
      rows: sourceRows,
    });
    showToast(`Exported ${sourceRows.length} lease records to Excel sheet.`);
  };

  const activeCount = baseScopedLeases.filter((l) => l.status === 'Active').length;
  const pendingCount = baseScopedLeases.filter((l) => l.status?.toLowerCase().includes('pending')).length;
  const endedCount = baseScopedLeases.filter((l) => l.status === 'Ended' || l.status === 'Expired').length;
  const revShareCount = baseScopedLeases.filter((l) => l.dealType?.toLowerCase().includes('revenue')).length;
  const fixedCount = baseScopedLeases.filter((l) => l.dealType?.toLowerCase().includes('fixed')).length;
  const revActiveCount = leases.filter((l) => l.status === 'Active' && l.dealType?.toLowerCase().includes('revenue')).length;
  const fixedActiveCount = leases.filter((l) => l.status === 'Active' && l.dealType?.toLowerCase().includes('fixed')).length;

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

      {/* 1. Top Breadcrumb & Page Header */}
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
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', color: '#64748b', marginBottom: '4px' }}>
            <span
              onClick={() => onBackToDashboard && onBackToDashboard()}
              style={{ cursor: 'pointer', fontWeight: 500 }}
            >
              Operations
            </span>
            <ChevronRight size={13} />
            <span style={{ color: '#0f172a', fontWeight: 600 }}>Bookings &amp; Leases</span>
          </div>
          <h1 style={{ margin: 0, fontSize: '23px', fontWeight: 700, color: '#0f172a', letterSpacing: '-0.02em' }}>
            Bookings &amp; Leases
          </h1>
          <p style={{ margin: '3px 0 0', fontSize: '13.5px', color: '#64748b' }}>
            Manage lease bookings, revenue share and fixed leases for fleet vehicles.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => onNavigate && onNavigate('driver-leaves')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
              padding: '9px 14px',
              borderRadius: '10px',
              border: Number(leavesSummary?.pendingCount || 0) > 0 ? '1px solid #f59e0b' : '1px solid #cbd5e1',
              background: Number(leavesSummary?.pendingCount || 0) > 0 ? '#fffbeb' : '#ffffff',
              color: Number(leavesSummary?.pendingCount || 0) > 0 ? '#92400e' : '#0f172a',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <Calendar size={14} />
            <span>
              Driver Leaves{Number(leavesSummary?.pendingCount || 0) > 0 ? ` (${leavesSummary.pendingCount} Pending)` : ''}
            </span>
          </button>

          <button
            type="button"
            onClick={handleExportLeasesExcel}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
              padding: '9px 14px',
              borderRadius: '10px',
              border: '1px solid #bbf7d0',
              background: '#f0fdf4',
              color: '#15803d',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
            title="Export bookings & leases data to Excel sheet (.xls)"
          >
            <Download size={14} />
            <span>Export Data (Excel)</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (activeTab === 'new') {
                setActiveTab('active');
              } else {
                resetLeaseWizard();
                setActiveTab('new');
                setWizardStep(1);
              }
            }}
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
            {activeTab === 'new' ? <FileText size={15} /> : <Plus size={15} />}
            <span>{activeTab === 'new' ? 'View Active Leases' : 'New Lease Order'}</span>
          </button>
        </div>
      </div>

      {/* 2. 3 Pastel KPI Summary Cards (100% Original Live Summary Data) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
          gap: '14px',
        }}
      >
        {/* Card 1: Total Leases (Blue) */}
        <div
          style={{
            background: 'linear-gradient(135deg, #f8fbff 0%, #eff6ff 100%)',
            border: '1px solid #bfdbfe',
            borderRadius: '12px',
            padding: '16px 18px',
            display: 'flex',
            alignItems: 'center',
            gap: '16px',
          }}
        >
          <div
            style={{
              width: '44px',
              height: '44px',
              borderRadius: '999px',
              background: '#dbeafe',
              color: '#2563eb',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <FileText size={20} />
          </div>
          <div>
            <div style={{ fontSize: '13px', fontWeight: 600, color: '#334155' }}>Total Lease Orders</div>
            <div style={{ fontSize: '26px', fontWeight: 700, color: '#0f172a', lineHeight: 1.15, marginTop: '2px', fontVariantNumeric: 'tabular-nums' }}>
              {summary.totalLeases ?? leases.length}
            </div>
            <div style={{ fontSize: '12px', color: '#64748b', marginTop: '3px' }}>
              {summary.activeLeases ?? 0} Active · {summary.pendingActivation ?? 0} Pending · {summary.endedLeases ?? 0} Ended
            </div>
          </div>
        </div>

        {/* Card 2: Revenue Share (Green) */}
        <div
          style={{
            background: 'linear-gradient(135deg, #f6fef9 0%, #ecfdf5 100%)',
            border: '1px solid #a7f3d0',
            borderRadius: '12px',
            padding: '16px 18px',
            display: 'flex',
            alignItems: 'center',
            gap: '16px',
          }}
        >
          <div
            style={{
              width: '44px',
              height: '44px',
              borderRadius: '999px',
              background: '#d1fae5',
              color: '#059669',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Car size={20} />
          </div>
          <div>
            <div style={{ fontSize: '13px', fontWeight: 600, color: '#334155' }}>
              Rapido Sharing ({revActiveCount} Active)
            </div>
            <div style={{ fontSize: '26px', fontWeight: 700, color: '#0f172a', lineHeight: 1.15, marginTop: '2px', fontVariantNumeric: 'tabular-nums' }}>
              {summary.revenueShareLeases ?? 0}
            </div>
            <div style={{ fontSize: '12px', color: '#64748b', marginTop: '3px' }}>
              5-Slab Daily Earning Split · Not a Lease
            </div>
          </div>
        </div>

        {/* Card 3: Fixed Lease (Purple) */}
        <div
          style={{
            background: 'linear-gradient(135deg, #fcfaff 0%, #f5f3ff 100%)',
            border: '1px solid #ddd6fe',
            borderRadius: '12px',
            padding: '16px 18px',
            display: 'flex',
            alignItems: 'center',
            gap: '16px',
          }}
        >
          <div
            style={{
              width: '44px',
              height: '44px',
              borderRadius: '999px',
              background: '#ede9fe',
              color: '#7c3aed',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Calendar size={20} />
          </div>
          <div>
            <div style={{ fontSize: '13px', fontWeight: 600, color: '#334155' }}>
              Daily Lease ({fixedActiveCount} Active)
            </div>
            <div style={{ fontSize: '26px', fontWeight: 700, color: '#0f172a', lineHeight: 1.15, marginTop: '2px', fontVariantNumeric: 'tabular-nums' }}>
              {summary.fixedLeases ?? 0}
            </div>
            <div style={{ fontSize: '12px', color: '#64748b', marginTop: '3px' }}>
              Fixed Daily Rent (No Revenue Share) · Security Deposit: ₹{Number(summary.totalEscrowDeposits ?? 0).toLocaleString('en-IN')}
            </div>
          </div>
        </div>
      </div>

      {/* ========================================================
         TAB 1: LEASES DIRECTORY & TABLE (DEFAULT)
         ======================================================== */}
      {activeTab === 'active' ? (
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
          {/* Unified Filter Tabs + Time Range + Extra Filters */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '12px',
            }}
          >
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
                { id: 'all', label: `All Leases (${baseScopedLeases.length})` },
                { id: 'active', label: `Active (${activeCount})` },
                { id: 'pending', label: `Pending Activation (${pendingCount})` },
                { id: 'ended', label: `Ended (${endedCount})` },
              ].map((t) => {
                const isAct = statusFilter === t.id && dealFilter === 'all';
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setStatusFilter(t.id);
                      if (t.id === 'all') setDealFilter('all');
                      setCurrentPage(1);
                    }}
                    style={{
                      padding: '7px 13px',
                      borderRadius: '8px',
                      border: 'none',
                      background: (t.id === 'all' ? isAct : statusFilter === t.id) ? '#1d4ed8' : 'transparent',
                      color: (t.id === 'all' ? isAct : statusFilter === t.id) ? '#ffffff' : '#334155',
                      fontSize: '12.5px',
                      fontWeight: (t.id === 'all' ? isAct : statusFilter === t.id) ? 700 : 600,
                      cursor: 'pointer',
                    }}
                  >
                    {t.label}
                  </button>
                );
              })}

              <span style={{ width: '1px', height: '20px', background: '#cbd5e1', margin: '0 4px' }} />

              <button
                type="button"
                onClick={() => {
                  setDealFilter((prev) => (prev === 'revenue' ? 'all' : 'revenue'));
                  setCurrentPage(1);
                }}
                style={{
                  padding: '7px 12px',
                  borderRadius: '8px',
                  border: 'none',
                  background: dealFilter === 'revenue' ? '#7c3aed' : 'transparent',
                  color: dealFilter === 'revenue' ? '#ffffff' : '#334155',
                  fontSize: '12.5px',
                  fontWeight: dealFilter === 'revenue' ? 700 : 600,
                  cursor: 'pointer',
                }}
              >
                Rapido Sharing ({revShareCount})
              </button>

              <button
                type="button"
                onClick={() => {
                  setDealFilter((prev) => (prev === 'fixed' ? 'all' : 'fixed'));
                  setCurrentPage(1);
                }}
                style={{
                  padding: '7px 12px',
                  borderRadius: '8px',
                  border: 'none',
                  background: dealFilter === 'fixed' ? '#2563eb' : 'transparent',
                  color: dealFilter === 'fixed' ? '#ffffff' : '#334155',
                  fontSize: '12.5px',
                  fontWeight: dealFilter === 'fixed' ? 700 : 600,
                  cursor: 'pointer',
                }}
              >
                Daily Lease ({fixedCount})
              </button>
            </div>

            {/* Right Controls: Time Range + Filters + Export */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <div ref={leaseDateMenuRef} style={{ position: 'relative' }}>
                <button
                  type="button"
                  onClick={() => setShowDateMenu((prev) => !prev)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '7px',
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
                  <span>{timePresetLabel}</span>
                  <ChevronDown size={14} color="#64748b" />
                </button>

                {showDateMenu && (
                  <div
                    style={{
                      position: 'absolute',
                      top: 'calc(100% + 6px)',
                      right: 0,
                      width: '270px',
                      background: '#ffffff',
                      border: '1px solid #e2e8f0',
                      borderRadius: '12px',
                      padding: '10px',
                      boxShadow: '0 10px 25px rgba(15, 23, 42, 0.12)',
                      zIndex: 40,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '5px',
                    }}
                  >
                    {[
                      { id: 'all', label: 'All Time' },
                      { id: 'active_today', label: 'Tenure Active Today' },
                      { id: 'started_7d', label: 'Started Last 7 Days' },
                      { id: 'mtd', label: 'Started This Month (MTD)' },
                      { id: 'custom', label: 'Custom Date Window' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setTimePreset(opt.id);
                          setCurrentPage(1);
                          if (opt.id !== 'custom') setShowDateMenu(false);
                        }}
                        style={{
                          textAlign: 'left',
                          padding: '7px 10px',
                          borderRadius: '7px',
                          border: 'none',
                          background: timePreset === opt.id ? '#eff6ff' : 'transparent',
                          color: timePreset === opt.id ? '#1d4ed8' : '#334155',
                          fontSize: '12.5px',
                          fontWeight: timePreset === opt.id ? 700 : 500,
                          cursor: 'pointer',
                        }}
                      >
                        {opt.label}
                      </button>
                    ))}
                    {timePreset === 'custom' && (
                      <div style={{ marginTop: '4px', paddingTop: '8px', borderTop: '1px solid #f1f5f9', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        <label style={{ fontSize: '11px', fontWeight: 600, color: '#64748b' }}>
                          From
                          <input
                            type="date"
                            value={customFilterStart}
                            onChange={(e) => {
                              setCustomFilterStart(e.target.value);
                              setCurrentPage(1);
                            }}
                            style={{ width: '100%', marginTop: '2px', padding: '5px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '12px' }}
                          />
                        </label>
                        <label style={{ fontSize: '11px', fontWeight: 600, color: '#64748b' }}>
                          To
                          <input
                            type="date"
                            value={customFilterEnd}
                            onChange={(e) => {
                              setCustomFilterEnd(e.target.value);
                              setCurrentPage(1);
                            }}
                            style={{ width: '100%', marginTop: '2px', padding: '5px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '12px' }}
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
                  border: showFiltersPanel || depositFilter !== 'all' || leaveOnlyFilter ? '1px solid #1d4ed8' : '1px solid #cbd5e1',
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
                onClick={handleExportLeasesExcel}
                title="Export visible leases as Excel sheet (.xls)"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '8px 12px',
                  borderRadius: '9px',
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: '#0f172a',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <Download size={14} color="#475569" />
              </button>
            </div>
          </div>

          {/* Collapsible Extra Filters Panel */}
          {showFiltersPanel && (
            <div
              style={{
                padding: '10px 14px',
                borderRadius: '10px',
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                display: 'flex',
                alignItems: 'center',
                gap: '14px',
                flexWrap: 'wrap',
              }}
            >
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', fontWeight: 600, color: '#334155' }}>
                Security Deposit:
                <select
                  value={depositFilter}
                  onChange={(e) => {
                    setDepositFilter(e.target.value);
                    setCurrentPage(1);
                  }}
                  style={{ padding: '5px 10px', borderRadius: '7px', border: '1px solid #cbd5e1', background: '#ffffff', fontSize: '12.5px', color: '#0f172a' }}
                >
                  <option value="all">All Deposits</option>
                  <option value="held">Security Deposit Paid</option>
                  <option value="pending">Pending Security Deposit</option>
                </select>
              </label>

              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', fontWeight: 600, color: '#334155', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={leaveOnlyFilter}
                  onChange={(e) => {
                    setLeaveOnlyFilter(e.target.checked);
                    setCurrentPage(1);
                  }}
                  style={{ accentColor: '#1d4ed8' }}
                />
                <span>Has Leave / Absent Dates</span>
              </label>

              {(depositFilter !== 'all' || leaveOnlyFilter || timePreset !== 'all' || statusFilter !== 'all' || dealFilter !== 'all' || searchQuery) && (
                <button
                  type="button"
                  onClick={() => {
                    setDepositFilter('all');
                    setLeaveOnlyFilter(false);
                    setTimePreset('all');
                    setStatusFilter('all');
                    setDealFilter('all');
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

          {/* Search Box */}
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
              placeholder="Search by driver, customer, vehicle number, lease ID or plate..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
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
          {selectedLeaseIds.size > 0 && (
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
                <strong>{selectedLeaseIds.size}</strong> lease{selectedLeaseIds.size === 1 ? '' : 's'} selected
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <button
                  type="button"
                  onClick={handleExportLeasesExcel}
                  style={{ padding: '4px 10px', borderRadius: '6px', border: '1px solid #93c5fd', background: '#ffffff', color: '#1d4ed8', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
                >
                  Export Selected (Excel)
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedLeaseIds(new Set())}
                  style={{ padding: '4px 10px', borderRadius: '6px', border: 'none', background: 'transparent', color: '#475569', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
                >
                  Clear
                </button>
              </div>
            </div>
          )}

          {/* Leases Table */}
          {loading ? (
            <div className="loading-state-box">
              <RefreshCw size={24} className="spin-icon" color="#1d4ed8" />
              <p>Loading lease agreements...</p>
            </div>
          ) : filteredLeases.length === 0 ? (
            <div className="no-active-state-box">
              <div className="empty-graphic-circle">
                <FileText size={36} color="#1d4ed8" />
              </div>
              <h3>No Leases Found</h3>
              <p>No commercial lease agreements matched your current search filters.</p>
              <button
                className="btn primary"
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('all');
                  setDealFilter('all');
                  setTimePreset('all');
                  setDepositFilter('all');
                  setLeaveOnlyFilter(false);
                }}
              >
                Reset Filters
              </button>
            </div>
          ) : (() => {
            const totalLeasesCount = filteredLeases.length;
            const totalLeasePages = Math.max(1, Math.ceil(totalLeasesCount / leasePageSize));
            const safeLeasePage = Math.min(currentPage, totalLeasePages);
            const leaseStartIdx = (safeLeasePage - 1) * leasePageSize;
            const paginatedLeases = filteredLeases.slice(leaseStartIdx, leaseStartIdx + leasePageSize);
            const allPageChecked = paginatedLeases.length > 0 && paginatedLeases.every((l) => selectedLeaseIds.has(l.id));
            const leasePageNums = [];
            for (let i = 1; i <= totalLeasePages; i += 1) leasePageNums.push(i);

            return (
              <>
                <div style={{ overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: '10px' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
                    <thead>
                      <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', fontSize: '12px', fontWeight: 700 }}>
                        <th style={{ padding: '12px 14px', width: '36px' }}>
                          <input
                            type="checkbox"
                            checked={allPageChecked}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setSelectedLeaseIds((prev) => {
                                const next = new Set(prev);
                                paginatedLeases.forEach((l) => {
                                  if (checked) next.add(l.id);
                                  else next.delete(l.id);
                                });
                                return next;
                              });
                            }}
                            style={{ width: '15px', height: '15px', cursor: 'pointer', accentColor: '#1d4ed8' }}
                          />
                        </th>
                        <th style={{ padding: '12px 12px', whiteSpace: 'nowrap' }}>Lease ID</th>
                        <th style={{ padding: '12px 12px', whiteSpace: 'nowrap' }}>Driver / Customer</th>
                        <th style={{ padding: '12px 12px', whiteSpace: 'nowrap' }}>Vehicle (Plate)</th>
                        <th style={{ padding: '12px 12px', whiteSpace: 'nowrap' }}>Agreement Type</th>
                        <th style={{ padding: '12px 12px', whiteSpace: 'nowrap' }}>Plan / Rate</th>
                        <th style={{ padding: '12px 12px', whiteSpace: 'nowrap' }}>Security Deposit</th>
                        <th style={{ padding: '12px 12px', whiteSpace: 'nowrap' }}>Status</th>
                        <th style={{ padding: '12px 12px', whiteSpace: 'nowrap' }}>Tenure</th>
                        <th style={{ padding: '12px 14px', textAlign: 'right', whiteSpace: 'nowrap' }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedLeases.map((l) => {
                        const isRev = String(l.dealType || '').toLowerCase().includes('revenue');
                        const isActive = l.status === 'Active';
                        const isEnded = l.status === 'Ended' || l.status === 'Expired';
                        const isPending = l.status?.toLowerCase().includes('pending');
                        const isChecked = selectedLeaseIds.has(l.id);
                        const isMenuOpen = openLeaseMenuId === l.id;

                        return (
                          <tr
                            key={l.id}
                            style={{
                              borderBottom: '1px solid #f1f5f9',
                              background: isChecked ? '#f8fbff' : '#ffffff',
                            }}
                          >
                            <td style={{ padding: '11px 14px' }}>
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => {
                                  setSelectedLeaseIds((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(l.id)) next.delete(l.id);
                                    else next.add(l.id);
                                    return next;
                                  });
                                }}
                                style={{ width: '15px', height: '15px', cursor: 'pointer', accentColor: '#1d4ed8' }}
                              />
                            </td>

                            {/* Lease ID */}
                            <td style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>
                              <div
                                onClick={() => setInspectLease(l)}
                                style={{
                                  color: '#1d4ed8',
                                  fontWeight: 700,
                                  fontSize: '13px',
                                  cursor: 'pointer',
                                  fontVariantNumeric: 'tabular-nums',
                                }}
                                title="Click to inspect lease agreement"
                              >
                                {l.leaseNumber || l.id}
                              </div>
                            </td>

                            {/* Driver / Customer */}
                            <td style={{ padding: '11px 12px' }}>
                              <div style={{ fontWeight: 700, color: '#0f172a', fontSize: '13px' }}>
                                {l.customerName || l.driverName || '—'}
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11.5px', color: '#64748b', marginTop: '2px', fontVariantNumeric: 'tabular-nums' }}>
                                <Phone size={11} color="#94a3b8" />
                                <span>{l.customerPhone || l.driverPhone || '—'}</span>
                              </div>
                              {l.walletChargeStatus === 'Pending Lease' && (
                                <span style={{ display: 'inline-block', marginTop: '3px', padding: '1px 6px', borderRadius: '999px', background: '#fef3c7', color: '#b45309', fontSize: '10px', fontWeight: 700 }}>
                                  Pending Wallet Due (₹{Number(l.walletPending || l.rateAmount || 0).toLocaleString('en-IN')})
                                </span>
                              )}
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
                                {l.vehicleRegistration || '—'}
                              </span>
                              <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '3px' }}>
                                {l.vehicleModel || 'Fleet Vehicle'}
                              </div>
                            </td>

                            {/* Lease Type */}
                            <td style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  padding: '4px 10px',
                                  borderRadius: '7px',
                                  background: isRev ? '#f5f3ff' : '#eff6ff',
                                  border: isRev ? '1px solid #ddd6fe' : '1px solid #bfdbfe',
                                  color: isRev ? '#6d28d9' : '#1d4ed8',
                                  fontSize: '12px',
                                  fontWeight: 600,
                                }}
                              >
                                {isRev ? <Users size={12} /> : <Car size={12} />}
                                <span>{isRev ? 'Rapido Sharing' : 'Daily Lease'}</span>
                              </span>
                            </td>

                            {/* Plan / Rate */}
                            <td style={{ padding: '11px 12px', fontWeight: 600, color: '#0f172a', whiteSpace: 'nowrap' }}>
                              {l.rateDisplay || (l.rateAmount ? `₹${Number(l.rateAmount).toLocaleString('en-IN')} / daily` : 'Custom')}
                            </td>

                            {/* Security Deposit */}
                            <td style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>
                              <div style={{ fontWeight: 700, color: '#0f172a', fontVariantNumeric: 'tabular-nums' }}>
                                ₹{Number(l.securityDeposit || 0).toLocaleString('en-IN')}
                              </div>
                              {l.depositStatus === 'Pending' && (
                                <div style={{ fontSize: '10.5px', fontWeight: 600, color: '#d97706' }}>
                                  Pending Security Deposit
                                </div>
                              )}
                            </td>

                            {/* Status */}
                            <td style={{ padding: '11px 12px', whiteSpace: 'nowrap' }}>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', alignItems: 'flex-start' }}>
                                <span
                                  style={{
                                    display: 'inline-block',
                                    padding: '4px 10px',
                                    borderRadius: '7px',
                                    fontSize: '12px',
                                    fontWeight: 600,
                                    background: isActive ? '#dcfce7' : isEnded ? '#f1f5f9' : '#fef3c7',
                                    color: isActive ? '#15803d' : isEnded ? '#475569' : '#b45309',
                                  }}
                                >
                                  {l.status}
                                </span>
                                {l.todayOnLeave && (
                                  <span style={{ fontSize: '10px', fontWeight: 700, color: '#b91c1c', background: '#fef2f2', padding: '1px 6px', borderRadius: '999px', border: '1px solid #fecaca' }}>
                                    On Leave Today · No Rent
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* Tenure */}
                            <td style={{ padding: '11px 12px', whiteSpace: 'nowrap', fontSize: '12.5px', color: '#334155', fontVariantNumeric: 'tabular-nums' }}>
                              {l.startDate || l.endDate ? (
                                <div>{formatLeaseDate(l.startDate)} – {formatLeaseDate(l.endDate)}</div>
                              ) : '—'}
                              {l.status === 'Active' && l.endDate && String(l.endDate).slice(0, 10) === todayIso && (
                                <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#b45309' }}>Ends Today</div>
                              )}
                            </td>

                            {/* Actions */}
                            <td style={{ padding: '11px 14px', textAlign: 'right', whiteSpace: 'nowrap', position: 'relative' }} data-lease-action-root="true">
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                <button
                                  type="button"
                                  onClick={() => setInspectLease(l)}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '5px',
                                    padding: '5px 10px',
                                    borderRadius: '7px',
                                    border: '1px solid #cbd5e1',
                                    background: '#ffffff',
                                    color: '#0f172a',
                                    fontSize: '12px',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                  }}
                                  title="Inspect agreement details"
                                >
                                  <Eye size={13} color="#475569" />
                                  <span>View</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => setOpenLeaseMenuId(isMenuOpen ? null : l.id)}
                                  title="More lease actions"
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
                                    minWidth: '195px',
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
                                      setOpenLeaseMenuId(null);
                                      setInspectLease(l);
                                    }}
                                    style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 10px', borderRadius: '7px', border: 'none', background: 'transparent', color: '#0f172a', fontSize: '12.5px', fontWeight: 600, cursor: 'pointer' }}
                                  >
                                    <Eye size={14} color="#2563eb" />
                                    <span>View Lease Details</span>
                                  </button>

                                  {isActive && !isRev && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenLeaseMenuId(null);
                                        setAdminLeaveStart(todayIso);
                                        setAdminLeaveEnd(todayIso);
                                        setAdminLeaveReason('Driver Absent');
                                        setAdminLeaveNotes('');
                                        setMarkLeaveModalLease(l);
                                      }}
                                      style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 10px', borderRadius: '7px', border: 'none', background: 'transparent', color: '#1d4ed8', fontSize: '12.5px', fontWeight: 600, cursor: 'pointer' }}
                                    >
                                      <Calendar size={14} />
                                      <span>Mark Absent / Leave</span>
                                    </button>
                                  )}

                                  {l.depositStatus === 'Pending' && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenLeaseMenuId(null);
                                        const ref = prompt(`Confirm security deposit of ₹${Number(l.securityDeposit || 75000).toLocaleString('en-IN')} for ${l.customerName}? Enter Bank UTR / Reference:`, `UTR-DEP-${Date.now().toString().slice(-6)}`);
                                        if (ref) handleConfirmLeaseDeposit(l.id, l.securityDeposit, ref);
                                      }}
                                      style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 10px', borderRadius: '7px', border: 'none', background: 'transparent', color: '#b45309', fontSize: '12.5px', fontWeight: 600, cursor: 'pointer' }}
                                    >
                                      <Shield size={14} />
                                      <span>Confirm Security Deposit</span>
                                    </button>
                                  )}

                                  {isPending && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenLeaseMenuId(null);
                                        handleDirectActivateLease(l.id);
                                      }}
                                      style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 10px', borderRadius: '7px', border: 'none', background: 'transparent', color: '#059669', fontSize: '12.5px', fontWeight: 600, cursor: 'pointer' }}
                                    >
                                      <CheckCircle2 size={14} />
                                      <span>Activate Lease</span>
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenLeaseMenuId(null);
                                      try {
                                        localStorage.setItem('sikhar_invoice_target_lease_id', l.id);
                                      } catch {
                                        // ignore
                                      }
                                      if (onNavigate) onNavigate('generate-invoice');
                                    }}
                                    style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 10px', borderRadius: '7px', border: 'none', background: 'transparent', color: '#0f172a', fontSize: '12.5px', fontWeight: 600, cursor: 'pointer' }}
                                  >
                                    <FileText size={14} color="#6d28d9" />
                                    <span>Generate Invoice</span>
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Pagination Bar */}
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
                  <span style={{ fontSize: '13px', color: '#475569', fontVariantNumeric: 'tabular-nums' }}>
                    Showing <strong>{leaseStartIdx + 1}–{Math.min(leaseStartIdx + leasePageSize, totalLeasesCount)}</strong> of{' '}
                    <strong>{totalLeasesCount}</strong> leases
                  </span>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                    <select
                      value={leasePageSize}
                      onChange={(e) => {
                        setLeasePageSize(Number(e.target.value));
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
                    </select>

                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                      <button
                        type="button"
                        disabled={safeLeasePage <= 1}
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        style={{
                          width: '32px',
                          height: '32px',
                          borderRadius: '8px',
                          border: '1px solid #e2e8f0',
                          background: '#ffffff',
                          color: safeLeasePage <= 1 ? '#cbd5e1' : '#334155',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: safeLeasePage <= 1 ? 'not-allowed' : 'pointer',
                        }}
                      >
                        <ArrowLeft size={14} />
                      </button>

                      {leasePageNums.map((num) => {
                        const active = num === safeLeasePage;
                        return (
                          <button
                            key={num}
                            type="button"
                            onClick={() => setCurrentPage(num)}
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
                            {num}
                          </button>
                        );
                      })}

                      <button
                        type="button"
                        disabled={safeLeasePage >= totalLeasePages}
                        onClick={() => setCurrentPage((p) => Math.min(totalLeasePages, p + 1))}
                        style={{
                          width: '32px',
                          height: '32px',
                          borderRadius: '8px',
                          border: '1px solid #e2e8f0',
                          background: '#ffffff',
                          color: safeLeasePage >= totalLeasePages ? '#cbd5e1' : '#334155',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: safeLeasePage >= totalLeasePages ? 'not-allowed' : 'pointer',
                        }}
                      >
                        <ChevronRight size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              </>
            );
          })()}
        </div>
      ) : activeTab === 'new' ? (
        /* ========================================================
           TAB 2: 5-STAGE LEASE CREATION WIZARD (FLOW 1 - PDF PAGE 5)
           ======================================================== */
        <div className="assignment-wizard-container">
          <div className="wizard-header-banner" style={{ padding: '16px 20px', marginBottom: '16px' }}>
            <div>
              <h2 className="wizard-title" style={{ marginBottom: '4px' }}>Create Commercial Lease</h2>
              <p className="wizard-desc" style={{ margin: 0 }}>
                Select driver, set lease rate, reserve vehicle, and activate agreement.
              </p>
            </div>
            <button
              type="button"
              className="btn secondary"
              onClick={() => setActiveTab('active')}
            >
              Cancel
            </button>
          </div>

          {/* Visual 5-Step Stage Tracker */}
          <div className="lease-wizard-stepper-bar">
            {[
              { num: 1, title: 'Customer & KYC', desc: 'Identity & documents' },
              { num: 2, title: 'Deal & Billing', desc: 'Rate or revenue share' },
              { num: 3, title: 'Reserve Vehicle', desc: 'Inventory reservation' },
              { num: 4, title: 'Agreement & Deposit', desc: 'Signature & Security Deposit' },
              { num: 5, title: 'Assign & Activate', desc: 'Dispatch & billing' }
            ].map((s) => (
              <div
                key={s.num}
                className={`stepper-step-item ${wizardStep === s.num ? 'active' : wizardStep > s.num ? 'completed' : ''}`}
                onClick={() => {
                  // Allow jumping back to earlier steps
                  if (wizardStep > s.num) setWizardStep(s.num);
                }}
              >
                <div className="stepper-circle">
                  {wizardStep > s.num ? '✓' : s.num}
                </div>
                <div className="stepper-meta">
                  <span className="stepper-title">{s.title}</span>
                  <span className="stepper-desc">{s.desc}</span>
                </div>
              </div>
            ))}
          </div>

          {/* STEP 1: Customer Identity & KYC */}
          {wizardStep === 1 && (
            <div className="assignment-form-body">
              {/* Driver Registry Search & Typeahead Picker */}
              <div className="driver-picker-container">
                <div className="driver-picker-header">
                  <div className="driver-picker-title-group">
                    <div className="driver-picker-icon-badge">
                      <Users size={18} color="#2563eb" />
                    </div>
                    <div>
                      <h3 className="driver-picker-title">Select Registered Driver</h3>
                      <p className="driver-picker-subtitle">
                        Type driver name to automatically fetch verified KYC documents &amp; assigned vehicle. Details are locked by default to eliminate manual re-typing.
                      </p>
                    </div>
                  </div>

                  {selectedDriverId && (
                    <div className="driver-picker-actions">
                      <button
                        type="button"
                        className="btn-text-action"
                        onClick={handleClearDriverSelection}
                      >
                        <RotateCcw size={13} />
                        <span>Clear / Select Another</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Search Input & Live Registered Driver List */}
                <div className="driver-search-typeahead-wrapper" style={{ maxWidth: '100%' }}>
                  <div className="driver-search-input-box" style={{ maxWidth: '420px' }}>
                    <Search size={15} color="#64748b" className="search-box-icon" />
                    <input
                      type="text"
                      className="driver-search-input"
                      value={driverSearchQuery}
                      onChange={(e) => {
                        const nextVal = e.target.value;
                        setDriverSearchQuery(nextVal);
                        setIsDriverDropdownOpen(true);
                        if (nextVal.trim() === '' && (selectedDriverId || customerName)) {
                          handleClearDriverSelection();
                        }
                      }}
                      onFocus={() => setIsDriverDropdownOpen(true)}
                      placeholder="Type driver name or mobile number..."
                    />
                    {driverSearchQuery && (
                      <button
                        type="button"
                        className="search-clear-btn"
                        onClick={handleClearDriverSelection}
                      >
                        ×
                      </button>
                    )}
                  </div>

                  {/* Registered Driver List (always visible until a driver is selected, or when searching/focused) */}
                  {(!selectedDriverId || isDriverDropdownOpen) && (
                    <div
                      className="driver-typeahead-dropdown"
                      style={{
                        position: !selectedDriverId ? 'relative' : 'absolute',
                        top: !selectedDriverId ? '12px' : undefined,
                        boxShadow: !selectedDriverId ? '0 2px 10px rgba(15, 23, 42, 0.05)' : undefined
                      }}
                    >
                      <div className="dropdown-header-label">
                        <span>
                          {driverSearchQuery.trim()
                            ? `Matching Drivers (${filteredDrivers.length})`
                            : `Registered Drivers (${filteredDrivers.length})`}
                        </span>
                        {selectedDriverId && (
                          <button
                            type="button"
                            className="dropdown-close-btn"
                            onClick={() => setIsDriverDropdownOpen(false)}
                          >
                            Close ✕
                          </button>
                        )}
                      </div>
                      {filteredDrivers.length === 0 ? (
                        <div className="dropdown-empty-state">
                          <span>
                            {driverSearchQuery.trim()
                              ? `No registered drivers found matching "${driverSearchQuery}".`
                              : 'No registered drivers found.'}
                          </span>
                        </div>
                      ) : (
                        <div className="dropdown-items-scroll" style={{ maxHeight: '320px' }}>
                          {filteredDrivers.map((d) => {
                            const isSelected = selectedDriverId === d.id || selectedDriverId === d.name;
                            const hasAssignedCar = d.vehicle && d.vehicle.registration && d.vehicle.registration !== 'Unassigned';
                            return (
                              <div
                                key={d.id || d.name}
                                className={`driver-typeahead-item ${isSelected ? 'is-active' : ''}`}
                                onClick={() => handleSelectDriver(d)}
                              >
                                <div className="driver-avatar-initial">
                                  {d.name?.charAt(0) || 'D'}
                                </div>
                                <div className="driver-item-info">
                                  <div className="driver-item-row-top">
                                    <span className="driver-name-text">{d.name}</span>
                                    <span className={`driver-status-badge ${d.status === 'On Duty' ? 'good' : 'neutral'}`}>
                                      {d.status || 'Active'}
                                    </span>
                                  </div>
                                  <div className="driver-item-row-bottom">
                                    <span className="driver-phone-text">📱 {d.phone}</span>
                                    {hasAssignedCar ? (
                                      <span className="driver-veh-assigned-pill" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                                        <span className="badge-assigned-signed">✓ ASSIGNED</span>
                                        <span>{d.vehicle.registration}</span>
                                      </span>
                                    ) : (
                                      <span className="driver-veh-unassigned-pill" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                                        <span className="badge-not-assigned">NOT ASSIGNED</span>
                                      </span>
                                    )}
                                  </div>
                                </div>
                                {isSelected && (
                                  <div className="driver-selected-check">
                                    <CheckCircle2 size={16} color="#059669" />
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Only show Customer & Driver KYC Profile + Assigned Vehicle AFTER admin selects a driver */}
              {selectedDriverId && (
                <>
                  {/* Admin Data Mode Banner: Locked (Read-Only) vs. Edit Mode */}
                  <div className={`lease-data-lock-banner ${isEditingDetails ? 'editing-mode' : 'locked-mode'}`}>
                    <div className="lock-banner-left">
                      <div className="lock-banner-icon">
                        {isEditingDetails ? <Unlock size={18} color="#d97706" /> : <Lock size={18} color="#059669" />}
                      </div>
                      <div>
                        <h4 className="lock-banner-title">
                          {isEditingDetails
                            ? 'Administrative Edit Mode Active'
                            : 'Auto-Fetched Details Locked (Direct from Registry)'}
                        </h4>
                        <p className="lock-banner-desc">
                          {isEditingDetails
                            ? 'You can now modify driver KYC details below if an error was made during initial registration.'
                            : 'Driver KYC details are populated and locked by default so no manual typing is required.'}
                        </p>
                      </div>
                    </div>
                    <div className="lock-banner-right">
                      {isEditingDetails ? (
                        <button
                          type="button"
                          className="btn btn-lock-save"
                          onClick={() => {
                            setIsEditingDetails(false);
                            showToast('🔒 Edits saved and locked for lease activation.');
                          }}
                        >
                          <Lock size={14} />
                          <span>Lock &amp; Save Edits</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-unlock-edit"
                          onClick={() => setIsEditingDetails(true)}
                        >
                          <Edit size={14} />
                          <span>Edit Details</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* DRIVER KYC PROFILE */}
                  <div className="assignment-grid-columns" style={{ gridTemplateColumns: '1fr' }}>
                {/* COLUMN 1: DRIVER PROFILE & KYC */}
                <div className="assignment-section-box full-width">
                  <div className="section-box-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span className="step-number">1</span>
                      <h3>Customer &amp; Driver KYC Profile</h3>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      {isEditingDetails ? (
                        <span className="badge-edit-mode">Editable</span>
                      ) : (
                        <span className="badge-locked-mode">🔒 Auto-Fetched</span>
                      )}
                    </div>
                  </div>

                  {isEditingDetails ? (
                    /* EDITABLE FORM */
                    <div className="editable-fields-form">
                      <div className="form-field-group">
                        <label className="input-label">Customer / Primary Lessee Full Name *</label>
                        <input
                          type="text"
                          className="styled-input-text"
                          value={customerName}
                          onChange={(e) => setCustomerName(e.target.value)}
                          placeholder="e.g. Sumit / Raj Kumar"
                          required
                        />
                      </div>

                      <div className="form-field-group">
                        <label className="input-label">Mobile Number (Primary OTP Contact) *</label>
                        <input
                          type="text"
                          className="styled-input-text font-mono"
                          value={customerPhone}
                          onChange={(e) => setCustomerPhone(e.target.value)}
                          placeholder="+91 98112 34567"
                          required
                        />
                      </div>

                      <div className="form-field-group">
                        <label className="input-label">Aadhaar Card Number *</label>
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <input
                            type="text"
                            className="styled-input-text font-mono"
                            value={aadhaar}
                            onChange={(e) => setAadhaar(e.target.value)}
                          />
                          <button
                            type="button"
                            className={`btn ${isAadhaarVerified ? 'secondary' : 'primary'}`}
                            onClick={() => setIsAadhaarVerified(!isAadhaarVerified)}
                          >
                            {isAadhaarVerified ? '✓ Verified' : 'Verify'}
                          </button>
                        </div>
                      </div>

                      <div className="form-field-group">
                        <label className="input-label">Driving Licence Number (Commercial LMV) *</label>
                        <input
                          type="text"
                          className="styled-input-text font-mono"
                          value={drivingLicence}
                          onChange={(e) => setDrivingLicence(e.target.value)}
                          placeholder="DL-0420-2019-XXXX"
                          required
                        />
                      </div>

                      <div className="form-field-group">
                        <label className="input-label">Guarantor / Reference Contact</label>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                          <input
                            type="text"
                            className="styled-input-text"
                            value={referenceName}
                            onChange={(e) => setReferenceName(e.target.value)}
                            placeholder="Reference Name"
                          />
                          <input
                            type="text"
                            className="styled-input-text"
                            value={referencePhone}
                            onChange={(e) => setReferencePhone(e.target.value)}
                            placeholder="Reference Mobile"
                          />
                        </div>
                      </div>

                      <div className="form-field-group">
                        <label className="input-label">Residential Address</label>
                        <textarea
                          className="styled-input-textarea"
                          rows={2}
                          value={address}
                          onChange={(e) => setAddress(e.target.value)}
                        />
                      </div>
                    </div>
                  ) : (
                    /* LOCKED READ-ONLY SNAPSHOT (NO TYPING FORCED) */
                    <div className="locked-profile-snapshot">
                      <div className="locked-profile-hero">
                        <div className="locked-avatar-badge">
                          {customerName?.charAt(0) || 'D'}
                        </div>
                        <div className="locked-hero-meta">
                          <div className="locked-hero-name-row">
                            <h4 className="locked-hero-name">{customerName || 'No Driver Selected'}</h4>
                            <span className="verified-check-tag">✓ Verified Driver</span>
                          </div>
                          <div className="locked-hero-contact-row">
                            <span className="locked-phone-tag">📱 {customerPhone || 'N/A'}</span>
                            {selectedDriverId && (
                              <span className="locked-id-tag">ID: {selectedDriverId}</span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="locked-fields-grid">
                        <div className="locked-field-card">
                          <span className="locked-field-label">Aadhaar Card KYC</span>
                          <div className="locked-field-val-row">
                            <span className="font-mono font-semibold">{aadhaar || 'Not on file'}</span>
                            <span className="kyc-badge-pill good">✓ UIDAI Cleared</span>
                          </div>
                        </div>

                        <div className="locked-field-card">
                          <span className="locked-field-label">Driving Licence (Commercial LMV)</span>
                          <div className="locked-field-val-row">
                            <span className="font-mono font-semibold">{drivingLicence || 'Not on file'}</span>
                            <span className="kyc-badge-pill good">✓ RTO Sarathi Valid</span>
                          </div>
                        </div>

                        <div className="locked-field-card full-span">
                          <span className="locked-field-label">Registered Residential Address</span>
                          <p className="locked-address-text">{address || 'Registered Address in Hub Registry'}</p>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

                  {(() => {
                    const step1Conflict = findActiveOverlapConflict({ checkDriver: true, checkPhone: true });
                    return (
                      <>
                        {step1Conflict && (
                          <div style={{
                            marginBottom: '12px',
                            padding: '11px 14px',
                            borderRadius: '8px',
                            background: '#fef2f2',
                            border: '1px solid #fecaca',
                            color: '#b91c1c',
                            fontSize: '12.5px',
                            fontWeight: 650
                          }}>
                            ⛔ {step1Conflict.message} It cannot be assigned again until the end date is over.
                          </div>
                        )}
                        <div className="assignment-submit-bar">
                          <span className="dispatch-summary-text">
                            Step 1 of 5: Customer identity verified. Ready to configure commercial deal terms.
                          </span>
                          <button
                            type="button"
                            className="btn primary"
                            onClick={() => {
                              if (!customerName.trim()) {
                                alert('Please select or enter a Customer / Driver name.');
                                return;
                              }
                              if (step1Conflict) {
                                alert(step1Conflict.message);
                                return;
                              }
                              setWizardStep(2);
                            }}
                          >
                            <span>Continue to Deal Terms →</span>
                          </button>
                        </div>
                      </>
                    );
                  })()}
                </>
              )}
            </div>
          )}

          {/* STEP 2: Deal Configuration & Billing Schedule */}
          {wizardStep === 2 && (
            <div className="assignment-form-body">
              <div className="assignment-section-box full-width">
                <div className="section-box-title">
                  <span className="step-number">2</span>
                  <h3>Select Commercial Model: Daily Lease vs. Rapido Sharing</h3>
                </div>

                <div className="assignment-type-toggle-row">
                  <button
                    type="button"
                    className={`type-toggle-btn ${dealType === 'Fixed Lease' ? 'is-selected' : ''}`}
                    onClick={() => {
                      setDealType('Fixed Lease');
                      setBillingFrequency((current) => current || 'Daily');
                    }}
                  >
                    <div className="toggle-btn-left">
                      <Car size={18} />
                      <div className="toggle-btn-text">
                        <strong>Daily Lease (Fixed Rental)</strong>
                        <span>Driver pays fixed daily lease rental (No Revenue Share).</span>
                      </div>
                    </div>
                    {dealType === 'Fixed Lease' && <span className="selected-checkmark">✓ Selected</span>}
                  </button>

                  <button
                    type="button"
                    className={`type-toggle-btn ${dealType === 'Revenue Share' ? 'is-selected' : ''}`}
                    onClick={() => {
                      setDealType('Revenue Share');
                      setBillingFrequency((current) => current || 'Daily');
                    }}
                  >
                    <div className="toggle-btn-left">
                      <TrendingUp size={18} />
                      <div className="toggle-btn-text">
                        <strong>Rapido Sharing (5-Slab Model)</strong>
                        <span>Driver&apos;s full-day Rapido earnings split by the 5 daily slabs (Not a Lease).</span>
                      </div>
                    </div>
                    {dealType === 'Revenue Share' && <span className="selected-checkmark">✓ Selected</span>}
                  </button>
                </div>
              </div>

              {dealType === 'Fixed Lease' ? (
                /* Fixed Lease Inputs */
                <div className="assignment-grid-columns">
                  <div className="assignment-section-box">
                    <h4 className="meta-card-subheading">Fixed Rental Pricing</h4>

                    <div className="form-field-group">
                      <label className="input-label">Billing Frequency *</label>
                        <AdminOptionSelect
                          group="billing_frequency"
                        className="styled-input-select"
                        value={billingFrequency}
                        onChange={(e) => setBillingFrequency(e.target.value)}
                      >
                        <option value="Daily">Daily Debit (Standard Commercial Lease)</option>
                        <option value="Weekly">Weekly Cycle</option>
                        <option value="Monthly">Monthly Cycle</option>
                        </AdminOptionSelect>
                    </div>

                    <div className="form-field-group">
                      <label className="input-label">Rental Rate Amount (₹) *</label>
                      <div className="adp-currency-input-wrap">
                        <span className="currency-symbol">₹</span>
                        <input
                          type="number"
                          className="styled-input-text currency-field"
                          value={rateAmount}
                          onChange={(e) => setRateAmount(e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="form-field-group">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '6px' }}>
                        <label className="input-label" style={{ marginBottom: 0 }}>Tax / GST (Commercial Transport)</label>
                        <div style={{ display: 'flex', gap: '4px' }}>
                          {[0, 5, 12, 18].map((pct) => {
                            const active = Number(taxPercent) === pct;
                            return (
                              <button
                                key={pct}
                                type="button"
                                onClick={() => setTaxPercent(pct)}
                                style={{
                                  padding: '2px 8px',
                                  fontSize: '11px',
                                  fontWeight: 700,
                                  borderRadius: '6px',
                                  border: active ? '1px solid #2563eb' : '1px solid #cbd5e1',
                                  background: active ? '#eff6ff' : '#ffffff',
                                  color: active ? '#1d4ed8' : '#475569',
                                  cursor: 'pointer'
                                }}
                              >
                                {pct}%
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <div className="currency-input-wrap" style={{ flex: 1 }}>
                          <input
                            type="number"
                            className="styled-input-text"
                            min="0"
                            max="28"
                            step="0.5"
                            value={taxPercent}
                            onChange={(e) => {
                              const raw = e.target.value;
                              if (raw === '') {
                                setTaxPercent(0);
                                return;
                              }
                              const num = Math.max(0, Math.min(28, Number(raw) || 0));
                              setTaxPercent(num);
                            }}
                            style={{ paddingRight: '34px' }}
                          />
                          <span className="currency-sym" style={{ left: 'auto', right: '12px' }}>%</span>
                        </div>
                        <span style={{ fontSize: '11.5px', color: '#64748b', whiteSpace: 'nowrap' }}>
                          {Number(taxPercent) === 0 ? 'Tax Exempt' : Number(taxPercent) === 5 ? 'Standard Commercial' : 'Custom GST'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="assignment-section-box">
                    <h4 className="meta-card-subheading">Recurring Billing &amp; Lease Duration</h4>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '12px' }}>
                      <div className="form-field-group">
                        <label className="input-label">Billing Start Date *</label>
                        <input
                          type="date"
                          className="styled-input-text"
                          value={billingStartDate}
                          onChange={(e) => setBillingStartDate(e.target.value)}
                        />
                      </div>

                      <div className="form-field-group">
                        <label className="input-label">Lease End Date *</label>
                        <input
                          type="date"
                          className="styled-input-text"
                          value={leaseEndDate}
                          min={billingStartDate || undefined}
                          onChange={(e) => setLeaseEndDate(e.target.value)}
                        />
                      </div>
                    </div>

                    {(() => {
                      const baseDaily = Number(rateAmount) || 0;
                      const gstPct = Math.max(0, Number(taxPercent) || 0);
                      const gstPerDay = Math.round(baseDaily * (gstPct / 100) * 100) / 100;
                      const totalPerDay = Math.round((baseDaily + gstPerDay) * 100) / 100;
                      const leaseDays = calculateLeaseDays(billingStartDate, leaseEndDate);
                      const totalContractAmt = leaseDays > 0 ? Math.round(totalPerDay * leaseDays * 100) / 100 : totalPerDay;
                      return (
                        <div className="summary-deal-preview-box">
                          <div className="summary-row">
                            <span>Daily Rental (Base Price):</span>
                            <strong>₹{baseDaily.toLocaleString('en-IN')} / day</strong>
                          </div>
                          <div className="summary-row">
                            <span>GST {gstPct}% Added:</span>
                            <strong>+ ₹{gstPerDay.toLocaleString('en-IN')} / day</strong>
                          </div>
                          <div className="summary-row" style={{ borderTop: '1px dashed #cbd5e1', paddingTop: '6px', marginTop: '4px' }}>
                            <span style={{ fontWeight: 750, color: '#0f172a' }}>Total Per Day (Incl. GST):</span>
                            <strong style={{ color: '#1d4ed8', fontSize: '14px' }}>₹{totalPerDay.toLocaleString('en-IN')} / day</strong>
                          </div>
                          <div className="summary-row">
                            <span>Lease Period:</span>
                            <strong>
                              {leaseEndDate && leaseDays > 0
                                ? `${leaseDays} Days (Auto-ends after ${formatLeaseDate(leaseEndDate)})`
                                : 'Select Lease End Date'}
                            </strong>
                          </div>
                          {leaseEndDate && leaseDays > 0 && (
                            <div className="summary-row" style={{ borderTop: '1px solid #cbd5e1', paddingTop: '7px', marginTop: '4px' }}>
                              <span style={{ fontWeight: 800, color: '#0f172a' }}>Total Lease Amount ({leaseDays} Days, Incl. GST):</span>
                              <strong style={{ color: '#047857', fontSize: '15px' }}>₹{totalContractAmt.toLocaleString('en-IN')}</strong>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              ) : (
                /* Revenue Share (Rapido) Inputs */
                <div className="assignment-grid-columns">
                  <div className="assignment-section-box">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
                      <h4 className="meta-card-subheading" style={{ margin: 0 }}>Rapido Revenue Split Model (PDF Page 10)</h4>
                      <div style={{ display: 'inline-flex', background: '#f1f5f9', borderRadius: '8px', padding: '3px', gap: '3px' }}>
                        <button
                          type="button"
                          onClick={() => setUseSlabs(true)}
                          style={{
                            padding: '4px 10px',
                            borderRadius: '6px',
                            border: 'none',
                            fontSize: '11.5px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            background: useSlabs ? '#2563eb' : 'transparent',
                            color: useSlabs ? '#ffffff' : '#475569'
                          }}
                        >
                          Daily Earning Slabs
                        </button>
                        <button
                          type="button"
                          onClick={() => setUseSlabs(false)}
                          style={{
                            padding: '4px 10px',
                            borderRadius: '6px',
                            border: 'none',
                            fontSize: '11.5px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            background: !useSlabs ? '#2563eb' : 'transparent',
                            color: !useSlabs ? '#ffffff' : '#475569'
                          }}
                        >
                          Flat Split (%)
                        </button>
                      </div>
                    </div>

                    {useSlabs ? (
                      <div style={{ marginBottom: '12px' }}>
                        <div style={{ fontSize: '11.5px', color: '#475569', marginBottom: '8px' }}>
                          Set daily earning slabs (₹). Invoice &amp; wallet automatically split based on driver&apos;s total daily earnings.
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                          {revenueSlabs.map((slab, idx) => (
                            <div
                              key={idx}
                              style={{
                                display: 'grid',
                                gridTemplateColumns: '1fr 1fr 0.85fr 0.85fr auto',
                                gap: '6px',
                                alignItems: 'center',
                                background: '#f8fafc',
                                border: '1px solid #e2e8f0',
                                borderRadius: '8px',
                                padding: '8px'
                              }}
                            >
                              <div>
                                <label style={{ fontSize: '10px', fontWeight: 700, color: '#64748b', display: 'block' }}>Min ₹</label>
                                <input
                                  type="number"
                                  min="0"
                                  value={slab.minAmount}
                                  onChange={(e) => {
                                    const next = [...revenueSlabs];
                                    next[idx] = { ...next[idx], minAmount: e.target.value === '' ? 0 : Number(e.target.value) };
                                    setRevenueSlabs(next);
                                  }}
                                  style={{ width: '100%', padding: '5px 7px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '12px' }}
                                />
                              </div>
                              <div>
                                <label style={{ fontSize: '10px', fontWeight: 700, color: '#64748b', display: 'block' }}>Max ₹ (blank=∞)</label>
                                <input
                                  type="number"
                                  min="0"
                                  placeholder="No limit"
                                  value={slab.maxAmount === null ? '' : slab.maxAmount}
                                  onChange={(e) => {
                                    const next = [...revenueSlabs];
                                    next[idx] = { ...next[idx], maxAmount: e.target.value === '' ? '' : Number(e.target.value) };
                                    setRevenueSlabs(next);
                                  }}
                                  style={{ width: '100%', padding: '5px 7px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '12px' }}
                                />
                              </div>
                              <div>
                                <label style={{ fontSize: '10px', fontWeight: 700, color: '#15803d', display: 'block' }}>Driver %</label>
                                <input
                                  type="number"
                                  min="0"
                                  max="100"
                                  value={slab.driverPercent}
                                  onChange={(e) => {
                                    const dPct = Math.min(100, Math.max(0, Number(e.target.value) || 0));
                                    const next = [...revenueSlabs];
                                    next[idx] = { ...next[idx], driverPercent: dPct, sikharPercent: 100 - dPct };
                                    setRevenueSlabs(next);
                                  }}
                                  style={{ width: '100%', padding: '5px 7px', borderRadius: '6px', border: '1px solid #bbf7d0', fontSize: '12px', fontWeight: 700, color: '#15803d' }}
                                />
                              </div>
                              <div>
                                <label style={{ fontSize: '10px', fontWeight: 700, color: '#6d28d9', display: 'block' }}>Sikhar %</label>
                                <input
                                  type="number"
                                  value={slab.sikharPercent}
                                  readOnly
                                  style={{ width: '100%', padding: '5px 7px', borderRadius: '6px', border: '1px solid #ddd6fe', fontSize: '12px', fontWeight: 700, color: '#6d28d9', background: '#f5f3ff' }}
                                />
                              </div>
                              <button
                                type="button"
                                disabled={revenueSlabs.length <= 1}
                                onClick={() => setRevenueSlabs(revenueSlabs.filter((_, i) => i !== idx))}
                                style={{
                                  marginTop: '14px',
                                  padding: '5px 8px',
                                  borderRadius: '6px',
                                  border: '1px solid #fecaca',
                                  background: '#fef2f2',
                                  color: '#dc2626',
                                  fontSize: '11px',
                                  fontWeight: 700,
                                  cursor: revenueSlabs.length <= 1 ? 'not-allowed' : 'pointer',
                                  opacity: revenueSlabs.length <= 1 ? 0.45 : 1
                                }}
                                title="Remove slab"
                              >
                                ✕
                              </button>
                            </div>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const last = revenueSlabs[revenueSlabs.length - 1];
                            const nextMin = last && last.maxAmount !== '' && last.maxAmount !== null ? Number(last.maxAmount) + 1 : 3000;
                            setRevenueSlabs([...revenueSlabs, { minAmount: nextMin, maxAmount: '', driverPercent: 25, sikharPercent: 75 }]);
                          }}
                          style={{
                            marginTop: '8px',
                            padding: '6px 12px',
                            borderRadius: '7px',
                            border: '1px dashed #2563eb',
                            background: '#eff6ff',
                            color: '#1d4ed8',
                            fontSize: '12px',
                            fontWeight: 700,
                            cursor: 'pointer'
                          }}
                        >
                          + Add Earning Slab
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="form-field-group">
                          <label className="input-label">Driver Entitlement Share (%) *</label>
                          <input
                            type="number"
                            className="styled-input-text font-mono"
                            value={driverSharePercent}
                            onChange={(e) => handleDriverShareChange(e.target.value)}
                            min="10"
                            max="90"
                          />
                        </div>

                        <div className="form-field-group">
                          <label className="input-label">Sikhar Retained Share (%)</label>
                          <input
                            type="number"
                            className="styled-input-text font-mono"
                            value={sikharSharePercent}
                            readOnly
                          />
                        </div>
                      </>
                    )}

                    <div className="form-field-group">
                      <label className="input-label">Rapido Provider Driver ID</label>
                      <input
                        type="text"
                        className="styled-input-text font-mono"
                        value={rapidoDriverId}
                        onChange={(e) => setRapidoDriverId(e.target.value)}
                        placeholder="RAPIDO-RJ1024"
                      />
                    </div>
                  </div>

                  <div className="assignment-section-box">
                    <h4 className="meta-card-subheading">Lease Duration &amp; Settlement Preview</h4>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '12px' }}>
                      <div className="form-field-group">
                        <label className="input-label">Lease Start Date *</label>
                        <input
                          type="date"
                          className="styled-input-text"
                          value={billingStartDate}
                          onChange={(e) => setBillingStartDate(e.target.value)}
                        />
                      </div>

                      <div className="form-field-group">
                        <label className="input-label">Lease End Date *</label>
                        <input
                          type="date"
                          className="styled-input-text"
                          value={leaseEndDate}
                          min={billingStartDate || undefined}
                          onChange={(e) => setLeaseEndDate(e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="summary-deal-preview-box">
                      {useSlabs ? (
                        <>
                          <div className="summary-row">
                            <span>Configured Slabs:</span>
                            <strong>{revenueSlabs.length} Daily Tiers</strong>
                          </div>
                          {revenueSlabs.map((s, idx) => (
                            <div className="summary-row" key={idx} style={{ fontSize: '12px' }}>
                              <span>
                                ₹{Number(s.minAmount || 0).toLocaleString('en-IN')} – {s.maxAmount !== '' && s.maxAmount !== null ? `₹${Number(s.maxAmount).toLocaleString('en-IN')}` : 'Above'}:
                              </span>
                              <strong style={{ color: '#047857' }}>Driver {s.driverPercent}% · Sikhar {s.sikharPercent}%</strong>
                            </div>
                          ))}
                        </>
                      ) : (
                        <>
                          <div className="summary-row">
                            <span>Example Gross Fares:</span>
                            <strong>₹10,000</strong>
                          </div>
                          <div className="summary-row">
                            <span>Driver Payout ({driverSharePercent}%):</span>
                            <strong style={{ color: '#047857' }}>₹{Math.round(10000 * (Number(driverSharePercent) / 100)).toLocaleString('en-IN')} credited to wallet</strong>
                          </div>
                        </>
                      )}
                      <div className="summary-row">
                        <span>Lease Period:</span>
                        <strong>
                          {leaseEndDate && calculateLeaseDays(billingStartDate, leaseEndDate) > 0
                            ? `${calculateLeaseDays(billingStartDate, leaseEndDate)} Days (Ends ${formatLeaseDate(leaseEndDate)})`
                            : 'Select Lease End Date'}
                        </strong>
                      </div>
                    </div>

                    <div className="callout-notice-info">
                      <TrendingUp size={16} color="#7e22ce" />
                      <span>
                        Automatic daily settlement: system checks driver&apos;s daily Rapido earnings against the configured slab/split, generates the daily invoice, and deducts or logs pending wallet dues.
                      </span>
                    </div>
                  </div>
                </div>
              )}

              <div className="assignment-submit-bar">
                <button
                  type="button"
                  className="btn secondary"
                  onClick={() => setWizardStep(1)}
                >
                  ← Back to KYC
                </button>
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => {
                    if (!billingStartDate || !leaseEndDate) {
                      alert('Please select both the Lease Start Date and Lease End Date.');
                      return;
                    }
                    if (leaseEndDate < billingStartDate) {
                      alert('Lease End Date cannot be earlier than the Start Date.');
                      return;
                    }
                    setWizardStep(3);
                  }}
                >
                  <span>Continue to Vehicle Selection →</span>
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: Vehicle Inventory Reservation */}
          {wizardStep === 3 && (
            <div className="assignment-form-body">
              <div className="assignment-section-box full-width">
                <div className="section-box-title">
                  <span className="step-number">3</span>
                  <h3>Select Vehicle from Ready Fleet Inventory</h3>
                </div>
                <div className="callout-notice-info" style={{ marginBottom: '14px' }}>
                  <Car size={16} color="#0284c7" />
                  <span>
                    Selecting a vehicle here <strong>reserves inventory</strong> for this lease. Full driver-vehicle assignment and dispatch occurs in Step 5 after agreement signing and deposit confirmation.
                  </span>
                </div>

                {selectedVehicleReg && (
                  <div
                    className="callout-notice-success"
                    style={{
                      marginBottom: '14px',
                      background: '#ecfdf5',
                      border: '1px solid #a7f3d0',
                      borderRadius: '8px',
                      padding: '10px 14px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      color: '#065f46',
                      fontSize: '12.5px'
                    }}
                  >
                    <CheckCircle2 size={16} color="#059669" />
                    <span>
                      <strong>Pre-Selected Vehicle:</strong> Plate <code>{selectedVehicleReg}</code> ({selectedVehicleObj?.model || 'Commercial Vehicle'}) was auto-fetched from driver assignment in Step 1. It is pre-reserved for this contract. You can keep it or select another vehicle below.
                    </span>
                  </div>
                )}

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                    flexWrap: 'wrap',
                    marginTop: '4px',
                    marginBottom: '12px'
                  }}
                >
                  <div
                    style={{
                      position: 'relative',
                      flex: '1 1 320px',
                      maxWidth: '460px',
                      display: 'flex',
                      alignItems: 'center'
                    }}
                  >
                    <Search
                      size={15}
                      style={{
                        position: 'absolute',
                        left: '12px',
                        color: '#64748b',
                        pointerEvents: 'none'
                      }}
                    />
                    <input
                      type="text"
                      value={vehicleSearchQuery}
                      onChange={(e) => setVehicleSearchQuery(e.target.value)}
                      placeholder="Search car by plate (HR55...), model (WagonR, Tigor), EV/CNG, or hub..."
                      style={{
                        width: '100%',
                        padding: '9px 64px 9px 36px',
                        borderRadius: '8px',
                        border: '1px solid #cbd5e1',
                        fontSize: '13px',
                        background: '#ffffff',
                        color: '#0f172a',
                        outline: 'none'
                      }}
                    />
                    {vehicleSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setVehicleSearchQuery('')}
                        style={{
                          position: 'absolute',
                          right: '8px',
                          padding: '3px 8px',
                          borderRadius: '6px',
                          border: '1px solid #e2e8f0',
                          background: '#f8fafc',
                          color: '#475569',
                          fontSize: '11px',
                          fontWeight: 600,
                          cursor: 'pointer'
                        }}
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <span style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>
                    {(() => {
                      const q = vehicleSearchQuery.trim().toLowerCase();
                      const matchCount = q
                        ? vehicles.filter((v) =>
                            `${v.registration || ''} ${v.model || ''} ${inferVehicleFuel(v)} ${v.hub || ''} ${v.location || ''} ${v.status || ''}`
                              .toLowerCase()
                              .includes(q)
                          ).length
                        : vehicles.length;
                      return `Showing ${matchCount} of ${vehicles.length} cars`;
                    })()}
                  </span>
                </div>

                <div className="table-wrapper" style={{ marginTop: '8px', marginBottom: 0 }}>
                  <table className="enterprise-table clean-leases-table">
                    <thead>
                      <tr>
                        <th>Registration Plate</th>
                        <th>Vehicle Model</th>
                        <th>Fuel Type</th>
                        <th>Hub / Location</th>
                        <th>Status</th>
                        <th style={{ textAlign: 'right' }}>Select</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(() => {
                        const q = vehicleSearchQuery.trim().toLowerCase();
                        const filteredVehicles = [...vehicles]
                          .filter((v) => {
                            if (!q) return true;
                            const haystack = `${v.registration || ''} ${v.model || ''} ${inferVehicleFuel(v)} ${v.hub || ''} ${v.location || ''} ${v.status || ''}`.toLowerCase();
                            return haystack.includes(q);
                          })
                          .sort((a, b) => {
                            const aReady = a.status === 'Ready to Deploy' ? 0 : 1;
                            const bReady = b.status === 'Ready to Deploy' ? 0 : 1;
                            return aReady - bReady;
                          });

                        if (filteredVehicles.length === 0) {
                          return (
                            <tr>
                              <td colSpan="6" style={{ textAlign: 'center', padding: '24px', color: '#64748b' }}>
                                {vehicles.length === 0
                                  ? 'No vehicles found in fleet inventory.'
                                  : `No vehicles match "${vehicleSearchQuery}".`}
                              </td>
                            </tr>
                          );
                        }

                        return filteredVehicles.map((v) => {
                          const isSelected = selectedVehicleReg === v.registration;
                          const vehConflict = findActiveOverlapConflict({ checkVehicle: v.registration });
                          const fuelLabel = inferVehicleFuel(v);
                          return (
                            <tr
                              key={v.id || v.registration}
                              className="interactive-table-row"
                              onClick={() => !vehConflict && handleSelectVehicle(v)}
                              style={{
                                cursor: vehConflict ? 'not-allowed' : 'pointer',
                                opacity: vehConflict ? 0.65 : 1,
                                background: isSelected ? '#eff6ff' : undefined
                              }}
                            >
                              <td>
                                <span className="veh-reg-badge primary">{v.registration}</span>
                              </td>
                              <td>
                                <strong style={{ color: '#0f172a' }}>{v.model}</strong>
                              </td>
                              <td>
                                <span className={`fuel-type-pill ${fuelLabel.toLowerCase()}`}>
                                  {fuelLabel}
                                </span>
                              </td>
                            <td style={{ color: '#475569' }}>
                              {v.hub || v.location || 'Central Yard'}
                            </td>
                            <td>
                              {vehConflict ? (
                                <span className="status-pill" style={{ background: '#fef2f2', color: '#dc2626', borderColor: '#fecaca' }}>
                                  Assigned until {formatLeaseDate(vehConflict.endDate)} ({vehConflict.leaseNumber})
                                </span>
                              ) : (
                                <span className={`status-pill ${v.status === 'Ready to Deploy' ? 'good' : 'warn'}`}>
                                  {v.status || 'Available'}
                                </span>
                              )}
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              <button
                                type="button"
                                disabled={Boolean(vehConflict)}
                                className={`btn-action-pill ${isSelected ? 'primary-wallet' : 'outline-collect'}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleSelectVehicle(v);
                                }}
                                style={vehConflict ? { opacity: 0.45, cursor: 'not-allowed' } : undefined}
                              >
                                {vehConflict ? 'Locked' : isSelected ? '✓ Selected' : 'Select Vehicle'}
                              </button>
                            </td>
                          </tr>
                        );
                        });
                      })()}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="assignment-submit-bar">
                <button
                  type="button"
                  className="btn secondary"
                  onClick={() => setWizardStep(2)}
                >
                  ← Back to Deal Terms
                </button>
                <button
                  type="button"
                  className="btn primary"
                  disabled={!selectedVehicleReg}
                  onClick={() => setWizardStep(4)}
                >
                  <span>Reserve Asset &amp; Generate Agreement →</span>
                </button>
              </div>
            </div>
          )}

          {/* STEP 4: Agreement & Escrow Deposit (PDF Gate Check) */}
          {wizardStep === 4 && (
            <div className="assignment-form-body">
              <div className="assignment-grid-columns">
                {/* Agreement Document Card */}
                <div className="assignment-section-box">
                  <div className="section-box-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span className="step-number">4A</span>
                      <h3>Prefilled Commercial Lease Agreement</h3>
                    </div>
                    <button
                      type="button"
                      className="btn secondary small"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '11px', padding: '4px 10px', background: '#f0f9ff', color: '#0284c7', borderColor: '#bae6fd' }}
                      onClick={() => setShowAgreementPreviewModal(true)}
                      title="Open full legal lease agreement preview"
                    >
                      <Eye size={13} />
                      <span>Preview Full Agreement</span>
                    </button>
                  </div>

                  <div className="digital-agreement-preview-box">
                    <div className="agreement-doc-header">
                      <strong>COMMERCIAL VEHICLE LEASE AGREEMENT (v1.0)</strong>
                      <span>Sikhar Fleet Private Limited</span>
                    </div>
                    <div className="agreement-doc-body">
                      <p>
                        This Commercial Lease is made between <strong>Sikhar Fleet Private Limited</strong> (Lessor) and <strong>{customerName}</strong> (Lessee).
                      </p>
                      <ul className="agreement-bullet-list">
                        <li><strong>Vehicle Asset:</strong> {selectedVehicleObj?.model || 'Maruti WagonR'} [{selectedVehicleReg}]</li>
                        <li>
                          <strong>Commercial Deal:</strong>{' '}
                          {dealType} (
                          {dealType === 'Fixed Lease'
                            ? (() => {
                                const b = Number(rateAmount) || 0;
                                const gPct = Math.max(0, Number(taxPercent) || 0);
                                const gAmt = Math.round(b * (gPct / 100) * 100) / 100;
                                const tDay = Math.round((b + gAmt) * 100) / 100;
                                return `₹${b.toLocaleString('en-IN')} + ${gPct}% GST (₹${gAmt.toLocaleString('en-IN')}) = ₹${tDay.toLocaleString('en-IN')}/day`;
                              })()
                            : '75% Driver / 25% Sikhar'}
                          )
                        </li>
                        <li><strong>Lease Period:</strong> {formatLeaseDate(billingStartDate)} → {formatLeaseDate(leaseEndDate)} ({calculateLeaseDays(billingStartDate, leaseEndDate) || 1} Days)</li>
                        <li><strong>Security Deposit:</strong> {depositDisplay} (Refundable upon clean handover)</li>
                      </ul>
                    </div>
                    <div className="agreement-signing-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                      <span className={`status-pill ${isAgreementSigned ? 'good' : 'warn'}`}>
                        {isAgreementSigned ? '✓ Digital Agreement Signed' : 'Awaiting Digital Signature'}
                      </span>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <button
                          type="button"
                          className="btn secondary small"
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                          onClick={() => setShowAgreementPreviewModal(true)}
                        >
                          <Eye size={13} />
                          <span>Preview</span>
                        </button>
                        <button
                          type="button"
                          className={`btn ${isAgreementSigned ? 'secondary' : 'primary'} small`}
                          onClick={() => setIsAgreementSigned(!isAgreementSigned)}
                        >
                          {isAgreementSigned ? 'Undo Signature' : 'Sign Agreement Digitally'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Security Deposit Card */}
                <div className="assignment-section-box">
                  <div className="section-box-title">
                    <span className="step-number">4B</span>
                    <h3>Security Deposit</h3>
                  </div>

                  <div className="form-field-group">
                    <label className="input-label">Deposit Amount (₹)</label>
                    <input
                      type="number"
                      className="styled-input-text font-mono"
                      value={securityDeposit}
                      onChange={(e) => setSecurityDeposit(e.target.value)}
                      min="0"
                      step="1"
                      inputMode="numeric"
                      placeholder="Enter deposit amount"
                      aria-label="Deposit amount in rupees"
                    />
                  </div>

                  <div className="form-field-group">
                    <label className="input-label">Already Paid or Not?</label>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginTop: '4px' }}>
                      <button
                        type="button"
                        onClick={() => {
                          if (Number(securityDeposit) <= 0) {
                            alert('Please enter a security deposit amount first.');
                            return;
                          }
                          setIsDepositConfirmed(true);
                        }}
                        style={{
                          padding: '10px 12px',
                          borderRadius: '8px',
                          border: isDepositConfirmed ? '2px solid #16a34a' : '1px solid #cbd5e1',
                          background: isDepositConfirmed ? '#f0fdf4' : '#ffffff',
                          color: isDepositConfirmed ? '#15803d' : '#334155',
                          fontWeight: 700,
                          fontSize: '13px',
                          cursor: 'pointer',
                          textAlign: 'left'
                        }}
                      >
                        <div>✓ Already Paid</div>
                        <div style={{ fontSize: '11px', fontWeight: 500, color: isDepositConfirmed ? '#166534' : '#64748b', marginTop: '2px' }}>
                          Deposit received · Activate now
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setIsDepositConfirmed(false)}
                        style={{
                          padding: '10px 12px',
                          borderRadius: '8px',
                          border: !isDepositConfirmed ? '2px solid #d97706' : '1px solid #cbd5e1',
                          background: !isDepositConfirmed ? '#fffbeb' : '#ffffff',
                          color: !isDepositConfirmed ? '#b45309' : '#334155',
                          fontWeight: 700,
                          fontSize: '13px',
                          cursor: 'pointer',
                          textAlign: 'left'
                        }}
                      >
                        <div>⏳ Not Paid Yet</div>
                        <div style={{ fontSize: '11px', fontWeight: 500, color: !isDepositConfirmed ? '#92400e' : '#64748b', marginTop: '2px' }}>
                          Auto-activate after full FIFO payment
                        </div>
                      </button>
                    </div>
                  </div>

                  {isDepositConfirmed && (
                    <div className="form-field-group">
                      <label className="input-label">UTR / Bank Transaction Reference</label>
                      <input
                        type="text"
                        className="styled-input-text font-mono"
                        placeholder="Enter UTR / receipt reference (optional)"
                        value={depositReceiptRef}
                        onChange={(e) => setDepositReceiptRef(e.target.value)}
                      />
                    </div>
                  )}

                  <div className="callout-notice-info" style={{ background: isDepositConfirmed ? '#f0fdf4' : '#fffbeb', borderColor: isDepositConfirmed ? '#bbf7d0' : '#fde68a' }}>
                    <Shield size={16} color={isDepositConfirmed ? "#047857" : "#b45309"} />
                    <span style={{ color: isDepositConfirmed ? "#166534" : "#92400e" }}>
                      {isDepositConfirmed
                        ? `✓ Already Paid (${depositDisplay}). Lease will activate immediately upon completion.`
                        : `⏳ Not Paid Yet (${depositDisplay}). Lease will start as Pending Activation and will activate automatically as soon as the remaining deposit amount is paid in full via Wallet / FIFO.`}
                    </span>
                  </div>
                </div>
              </div>

              <div className="assignment-submit-bar">
                <button
                  type="button"
                  className="btn secondary"
                  onClick={() => setWizardStep(3)}
                >
                  ← Back to Vehicle
                </button>
                <button
                  type="button"
                  className="btn primary"
                  disabled={!isAgreementSigned}
                  onClick={() => setWizardStep(5)}
                >
                  <span>Proceed to Final Dispatch &amp; Activation →</span>
                </button>
              </div>
            </div>
          )}

          {/* STEP 5: Final Dispatch & Activation */}
          {wizardStep === 5 && (
            <div className="assignment-form-body">
              <div className="assignment-section-box full-width">
                <div className="section-box-title">
                  <span className="step-number">5</span>
                  <h3>Ready for Final Handover &amp; Lease Activation</h3>
                </div>

                <div className="final-activation-summary-grid">
                  <div className="summary-tile">
                    <span className="tile-label">CUSTOMER &amp; DRIVER</span>
                    <strong className="tile-val">{customerName}</strong>
                    <span className="tile-sub">{customerPhone}</span>
                  </div>

                  <div className="summary-tile">
                    <span className="tile-label">ALLOCATED VEHICLE</span>
                    <strong className="tile-val">{selectedVehicleReg}</strong>
                    <span className="tile-sub">{selectedVehicleObj?.model || 'Fleet Vehicle'}</span>
                  </div>

                  <div className="summary-tile">
                    <span className="tile-label">COMMERCIAL DEAL</span>
                    <strong className="tile-val">{dealType}</strong>
                    <span className="tile-sub">{dealType === 'Fixed Lease' ? `₹${rateAmount}/day` : (useSlabs ? 'Daily Collection Slabs' : `${driverSharePercent}% Driver / ${sikharSharePercent}% Sikhar`)}</span>
                    <span className="tile-sub">{formatLeaseDate(billingStartDate)} → {formatLeaseDate(leaseEndDate)}</span>
                  </div>

                  <div className="summary-tile">
                    <span className="tile-label">SECURITY DEPOSIT</span>
                    <strong className="tile-val" style={{ color: isDepositConfirmed ? '#16a34a' : '#d97706' }}>
                      {depositDisplay}
                    </strong>
                    <span className="tile-sub" style={{ color: isDepositConfirmed ? '#059669' : '#b45309' }}>
                      {isDepositConfirmed ? '✓ Already Paid' : '⏳ Not Paid Yet (Auto-Activate via FIFO)'}
                    </span>
                  </div>
                </div>

                <div className="final-checks-checklist">
                  <div className="check-line good">✓ Customer KYC and Commercial Driving Licence 100% verified</div>
                  <div className="check-line good">✓ Commercial terms and recurring billing schedule generated</div>
                  <div className="check-line good">✓ Vehicle asset {selectedVehicleReg} reserved from Central Yard</div>
                  <div className="check-line good">✓ Formal lease agreement digitally executed</div>
                  {isDepositConfirmed ? (
                    <div className="check-line good">
                      ✓ Security deposit of {depositDisplay} already paid — lease activates immediately
                    </div>
                  ) : (
                    <div className="check-line warn" style={{ color: '#b45309', background: '#fffbeb', padding: '7px 12px', borderRadius: '6px' }}>
                      ⏳ Security deposit of {depositDisplay} not paid yet — lease stays Pending Activation and activates automatically after remaining amount is paid via FIFO
                    </div>
                  )}
                </div>
              </div>

              <div className="assignment-submit-bar">
                <button
                  type="button"
                  className="btn secondary"
                  onClick={() => setWizardStep(4)}
                >
                  ← Back to Agreement
                </button>
                <button
                  type="button"
                  className="btn primary"
                  disabled={isSubmitting}
                  onClick={handleActivateLease}
                >
                  {isSubmitting ? (
                    <>
                      <RefreshCw size={15} className="spin-icon" />
                      <span>{isDepositConfirmed ? 'Activating Lease & Deploying Car...' : 'Saving Pending Lease...'}</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 size={15} />
                      <span>{isDepositConfirmed ? 'Complete Handover & Activate Lease' : 'Save Pending Lease (Auto-Activate via FIFO)'}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* ========================================================
           TAB 3: RAPIDO REVENUE SHARE CONTROL (PDF PAGE 10)
           ======================================================== */
        <div className="assignment-wizard-container">
          <div className="wizard-header-banner">
            <div>
              <div className="wizard-badge">PLATFORM PARTNER READINESS (PDF PAGE 10)</div>
              <h2 className="wizard-title">Rapido Revenue Share &amp; Split Ledger</h2>
              <p className="wizard-desc">
                In this model, the full gross earnings of the driver are received from Rapido into the Sikhar settlement flow. The system splits earnings using the configured daily collection slabs.
              </p>
            </div>
          </div>

          <div className="assignment-grid-columns">
            <div className="assignment-section-box">
              <h4 className="meta-card-subheading">Settlement Split Formula</h4>
              <div className="revshare-formula-box">
                <div className="formula-item">
                  <span className="item-pct">100%</span>
                  <strong>Gross Rapido Fares</strong>
                  <span className="item-sub">Received by Sikhar Fleet</span>
                </div>
                <span className="formula-arrow">→</span>
                <div className="formula-item green">
                  <span className="item-pct">20%–40%</span>
                  <strong>Driver Wallet Entitlement</strong>
                  <span className="item-sub">Based on daily slab</span>
                </div>
                <span className="formula-plus">+</span>
                <div className="formula-item blue">
                  <span className="item-pct">60%–80%</span>
                  <strong>Sikhar Fleet Share</strong>
                  <span className="item-sub">Retained operational margin</span>
                </div>
              </div>
            </div>

            <div className="assignment-section-box">
              <h4 className="meta-card-subheading">Mapped Revenue Share Drivers</h4>
              <div className="table-wrapper">
                <table className="enterprise-table">
                  <thead>
                    <tr>
                      <th>Driver</th>
                      <th>Rapido ID</th>
                      <th>Vehicle</th>
                      <th>Split</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td><strong>Amit Singh</strong></td>
                      <td className="mono-text">RAPIDO-AS9021</td>
                      <td>HR55BD6737</td>
                      <td>75 / 25%</td>
                      <td><span className="status-pill good">Live Sync</span></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
         AGREEMENT INSPECTION MODAL
         ======================================================== */}
      {inspectLease && (
        <div className="clean-modal-backdrop">
          <div className="clean-modal-dialog" style={{ maxWidth: '640px' }}>
            <div className="clean-modal-header">
              <div className="modal-title-wrap">
                <FileText size={18} color="#0284c7" />
                <h3>Lease Agreement · {inspectLease.leaseNumber}</h3>
              </div>
              <button className="modal-close-btn" onClick={() => setInspectLease(null)}>✕</button>
            </div>

            <div className="clean-modal-body">
              <div className="digital-agreement-preview-box">
                <div className="agreement-doc-header">
                  <strong>SIKHAR FLEET COMMERCIAL LEASE AGREEMENT</strong>
                  <span>Order Ref: {inspectLease.id}</span>
                </div>

                <div className="revert-summary-box">
                  <div className="summary-row">
                    <span>Customer Name:</span>
                    <strong>{inspectLease.customerName}</strong>
                  </div>
                  <div className="summary-row">
                    <span>Mobile Contact:</span>
                    <strong>{inspectLease.customerPhone}</strong>
                  </div>
                  <div className="summary-row">
                    <span>Vehicle Attached:</span>
                    <strong>{inspectLease.vehicleModel} [{inspectLease.vehicleRegistration}]</strong>
                  </div>
                  <div className="summary-row">
                    <span>Commercial Deal:</span>
                    <strong>{inspectLease.dealType} ({inspectLease.rateDisplay})</strong>
                  </div>
                  <div className="summary-row">
                    <span>Security Deposit:</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <strong style={{ color: inspectLease.depositStatus === 'Pending' ? '#d97706' : '#047857' }}>
                        ₹{Number(inspectLease.securityDeposit || 0).toLocaleString('en-IN')}{' '}
                        {inspectLease.depositStatus === 'Pending' ? '(⏳ Pending Security Deposit)' : '(✓ Security Deposit Paid)'}
                      </strong>
                      {inspectLease.depositStatus === 'Pending' && (
                        <button
                          type="button"
                          className="btn primary small"
                          style={{ padding: '3px 8px', fontSize: '11px', background: '#059669', borderColor: '#059669' }}
                          onClick={() => {
                            const ref = prompt(`Confirm security deposit of ₹${Number(inspectLease.securityDeposit || 75000).toLocaleString('en-IN')}? Enter Bank UTR:`, `UTR-DEP-${Date.now().toString().slice(-6)}`);
                            if (ref) {
                              handleConfirmLeaseDeposit(inspectLease.id, inspectLease.securityDeposit, ref);
                              setInspectLease(null);
                            }
                          }}
                        >
                          Confirm Now
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="summary-row">
                    <span>Agreement Version:</span>
                    <strong>{inspectLease.agreementVersion || 'v1.0 (Draft)'}</strong>
                  </div>
                  <div className="summary-row">
                    <span>Lease Start Date:</span>
                    <strong>{formatLeaseDate(inspectLease.startDate)}</strong>
                  </div>
                  <div className="summary-row">
                    <span>Lease End Date:</span>
                    <strong>{formatLeaseDate(inspectLease.endDate)}</strong>
                  </div>
                  <div className="summary-row">
                    <span>Operational Status:</span>
                    <span
                      className={`status-pill ${inspectLease.status === 'Active' ? 'good' : (inspectLease.status === 'Ended' || inspectLease.status === 'Expired') ? '' : 'warn'}`}
                      style={(inspectLease.status === 'Ended' || inspectLease.status === 'Expired') ? { background: '#f1f5f9', color: '#475569', borderColor: '#cbd5e1' } : undefined}
                    >
                      {inspectLease.status}
                    </span>
                  </div>
                  {Array.isArray(inspectLease.approvedLeaveDates) && inspectLease.approvedLeaveDates.length > 0 && (
                    <div className="summary-row">
                      <span>Approved Leave / Absent Dates:</span>
                      <strong style={{ color: '#b91c1c' }}>
                        {inspectLease.approvedLeaveDates.map(formatLeaseDate).join(', ')} (No Rent Cut)
                      </strong>
                    </div>
                  )}
                </div>

                {Array.isArray(inspectLease.revenueSlabs) && inspectLease.revenueSlabs.length > 0 && (
                  <div style={{ marginTop: '14px', border: '1px solid #e2e8f0', borderRadius: '10px', overflow: 'hidden', background: '#ffffff' }}>
                    <div style={{ background: '#f5f3ff', padding: '8px 12px', fontSize: '11.5px', fontWeight: 800, color: '#6d28d9', textTransform: 'uppercase', letterSpacing: '0.04em', borderBottom: '1px solid #ddd6fe' }}>
                      Configured Daily Earning Slabs ({inspectLease.revenueSlabs.length} Tiers)
                    </div>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                      <thead>
                        <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', textAlign: 'left' }}>
                          <th style={{ padding: '7px 10px' }}>Tier</th>
                          <th style={{ padding: '7px 10px' }}>Daily Earnings Range</th>
                          <th style={{ padding: '7px 10px', textAlign: 'right' }}>Driver Share</th>
                          <th style={{ padding: '7px 10px', textAlign: 'right' }}>Sikhar Share</th>
                        </tr>
                      </thead>
                      <tbody>
                        {inspectLease.revenueSlabs.map((s, idx) => (
                          <tr key={idx} style={{ borderBottom: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '7px 10px', fontWeight: 700, color: '#64748b' }}>#{idx + 1}</td>
                            <td style={{ padding: '7px 10px', fontWeight: 700, color: '#0f172a' }}>
                              ₹{Number(s.minAmount || 0).toLocaleString('en-IN')} – {s.maxAmount !== '' && s.maxAmount !== null && s.maxAmount !== undefined ? `₹${Number(s.maxAmount).toLocaleString('en-IN')}` : 'Above'}
                            </td>
                            <td style={{ padding: '7px 10px', textAlign: 'right', fontWeight: 750, color: '#15803d' }}>{s.driverPercent}%</td>
                            <td style={{ padding: '7px 10px', textAlign: 'right', fontWeight: 750, color: '#6d28d9' }}>{s.sikharPercent}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            <div className="clean-modal-footer">
              <button className="btn secondary" onClick={() => setInspectLease(null)}>Close</button>
              {inspectLease.status === 'Active' && !String(inspectLease.dealType || '').toLowerCase().includes('revenue') && (
                <button
                  className="btn secondary"
                  style={{ color: '#1d4ed8', borderColor: '#bfdbfe', background: '#eff6ff' }}
                  onClick={() => {
                    const target = inspectLease;
                    const today = getLocalTodayIso();
                    setInspectLease(null);
                    setAdminLeaveStart(today);
                    setAdminLeaveEnd(today);
                    setAdminLeaveReason('Driver Absent');
                    setAdminLeaveNotes('');
                    setMarkLeaveModalLease(target);
                  }}
                >
                  <Calendar size={14} />
                  <span>Mark Leave / Absent</span>
                </button>
              )}
              {inspectLease.status === 'Active' && (
                <button
                  className="btn secondary"
                  style={{ color: '#b91c1c', borderColor: '#fecaca', background: '#fef2f2' }}
                  onClick={() => {
                    const id = inspectLease.id;
                    setInspectLease(null);
                    handleEndLease(id);
                  }}
                >
                  <span>End Lease Now</span>
                </button>
              )}
              {inspectLease.status?.toLowerCase().includes('pending') && (
                <button
                  className="btn primary"
                  style={{ background: '#059669', borderColor: '#059669' }}
                  onClick={() => {
                    const id = inspectLease.id;
                    setInspectLease(null);
                    handleDirectActivateLease(id);
                  }}
                >
                  <CheckCircle2 size={14} />
                  <span>Activate Lease Now</span>
                </button>
              )}
              <button
                className="btn primary"
                onClick={() => {
                  setInspectLease(null);
                  onNavigate && onNavigate('invoices');
                }}
              >
                <span>View Invoices &amp; Ledger →</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Modal: Mark Fixed Lease Driver Absent / On Leave */}
      {markLeaveModalLease && (
        <div className="clean-modal-backdrop">
          <div className="clean-modal-dialog" style={{ maxWidth: '480px' }}>
            <div className="clean-modal-header">
              <div className="modal-title-wrap">
                <Calendar size={18} color="#1d4ed8" />
                <h3>Mark Leave / Absent · {markLeaveModalLease.leaseNumber}</h3>
              </div>
              <button className="modal-close-btn" onClick={() => setMarkLeaveModalLease(null)}>✕</button>
            </div>
            <form onSubmit={(e) => handleAdminMarkLeaveSubmit(e, markLeaveModalLease.id)}>
              <div className="clean-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '10px 12px', fontSize: '12.5px' }}>
                  <strong>{markLeaveModalLease.driverName || markLeaveModalLease.customerName}</strong> · {markLeaveModalLease.vehicleRegistration}
                  <div style={{ color: '#64748b', marginTop: '2px' }}>
                    Daily Rate: ₹{Number(markLeaveModalLease.rateAmount || 0).toLocaleString('en-IN')}/day — rent will NOT be deducted for selected leave dates.
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <div>
                    <label className="input-label">From Date</label>
                    <input
                      type="date"
                      className="styled-input-text"
                      value={adminLeaveStart}
                      min={markLeaveModalLease.startDate ? String(markLeaveModalLease.startDate).slice(0, 10) : undefined}
                      max={markLeaveModalLease.endDate ? String(markLeaveModalLease.endDate).slice(0, 10) : undefined}
                      onChange={(e) => {
                        setAdminLeaveStart(e.target.value);
                        if (adminLeaveEnd < e.target.value) setAdminLeaveEnd(e.target.value);
                      }}
                      required
                    />
                  </div>
                  <div>
                    <label className="input-label">To Date</label>
                    <input
                      type="date"
                      className="styled-input-text"
                      value={adminLeaveEnd}
                      min={adminLeaveStart}
                      max={markLeaveModalLease.endDate ? String(markLeaveModalLease.endDate).slice(0, 10) : undefined}
                      onChange={(e) => setAdminLeaveEnd(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="input-label">Reason / Status</label>
                  <select
                    className="styled-input-text"
                    value={adminLeaveReason}
                    onChange={(e) => setAdminLeaveReason(e.target.value)}
                  >
                    <option value="Driver Absent">Driver Absent</option>
                    <option value="Personal / Family">Personal / Family</option>
                    <option value="Medical / Health">Medical / Health</option>
                    <option value="Hub Approved Off">Hub Approved Off</option>
                    <option value="Vehicle Maintenance Off">Vehicle Maintenance Off</option>
                  </select>
                </div>

                <div>
                  <label className="input-label">Admin Note (Optional)</label>
                  <input
                    type="text"
                    className="styled-input-text"
                    value={adminLeaveNotes}
                    onChange={(e) => setAdminLeaveNotes(e.target.value)}
                    placeholder="Optional note..."
                  />
                </div>
              </div>
              <div className="clean-modal-footer">
                <button type="button" className="btn secondary" onClick={() => setMarkLeaveModalLease(null)}>Cancel</button>
                <button
                  type="submit"
                  className="btn primary"
                  disabled={leaveActionId === 'create-admin-leave'}
                >
                  {leaveActionId === 'create-admin-leave' ? 'Saving...' : 'Mark Absent & Exempt Rent'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Stage 4: Full Printable Commercial Lease Agreement Preview Modal */}
      <CommercialLeaseAgreementPreviewModal
        isOpen={showAgreementPreviewModal}
        onClose={() => setShowAgreementPreviewModal(false)}
        isSigned={isAgreementSigned}
        onSignAgreement={() => {
          setIsAgreementSigned(true);
          showToast('✓ Agreement digitally signed by customer.');
        }}
        agreementData={{
          customerName,
          customerPhone,
          drivingLicence,
          aadhaar,
          address,
          selectedVehicleReg,
          selectedVehicleObj,
          dealType,
          rateAmount,
          billingFrequency,
          securityDeposit,
          depositReceiptRef,
          startDate: billingStartDate,
          endDate: leaseEndDate,
          tenureMonths: 12
        }}
      />

      {/* AI Document OCR Scanner Modal (Upload & Camera Live Capture) */}
      <DocumentOcrScannerModal
        isOpen={showOcrScannerModal}
        onClose={() => setShowOcrScannerModal(false)}
        targetDocType={ocrTargetType}
        title="Driver Document OCR Scanner (Upload & Camera)"
        onDataExtracted={handleOcrExtracted}
      />
    </div>
  );
}
