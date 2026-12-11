import React, { useState, useEffect, useCallback } from 'react';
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
  Camera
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
  fetchAssignmentsApi
} from '../../services/api';
import AdminOptionSelect from '../common/AdminOptionSelect';
import CommercialLeaseAgreementPreviewModal from './CommercialLeaseAgreementPreviewModal';
import DocumentOcrScannerModal from '../common/DocumentOcrScannerModal';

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
  const [toastMessage, setToastMessage] = useState(null);

  // Tab View: 'active' | 'new' | 'revshare'
  const [activeTab, setActiveTab] = useState(() => {
    try {
      return localStorage.getItem('sikhar_lease_active_tab') || 'active';
    } catch {
      return 'active';
    }
  });

  // Filter & Search
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [dealFilter, setDealFilter] = useState('all');
  const [currentPage, setCurrentPage] = useState(1);
  const LEASE_PAGE_SIZE = 10;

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
  const [driverSharePercent, setDriverSharePercent] = useState(75);
  const [sikharSharePercent, setSikharSharePercent] = useState(25);
  const [useSlabs, setUseSlabs] = useState(true);
  const [revenueSlabs, setRevenueSlabs] = useState([
    { minAmount: 0, maxAmount: 2499, driverPercent: 20, sikharPercent: 80 },
    { minAmount: 2500, maxAmount: 2999, driverPercent: 25, sikharPercent: 75 },
    { minAmount: 3000, maxAmount: '', driverPercent: 30, sikharPercent: 70 }
  ]);
  const [rapidoDriverId, setRapidoDriverId] = useState('RAPIDO-RJ1024');
  const [billingStartDate, setBillingStartDate] = useState(getLocalTodayIso());
  const [leaseEndDate, setLeaseEndDate] = useState('');

  // Step 3: Vehicle Inventory Selection
  const [selectedVehicleReg, setSelectedVehicleReg] = useState('');
  const [selectedVehicleObj, setSelectedVehicleObj] = useState(null);

  // Step 4: Agreement & Deposit Confirmation
  const [isAgreementSigned, setIsAgreementSigned] = useState(false);
  const [isDepositConfirmed, setIsDepositConfirmed] = useState(false);
  const [depositReceiptRef, setDepositReceiptRef] = useState('');

  const depositDisplay = securityDeposit === '' || securityDeposit === null
    ? 'Not entered'
    : `₹${Number(securityDeposit).toLocaleString('en-IN')}`;
  const numericInputValue = (value) => Number(String(value ?? '').replace(/[^0-9.]/g, ''));

  const handleToggleDepositConfirmation = () => {
    if (isDepositConfirmed) {
      setIsDepositConfirmed(false);
      return;
    }
    if (Number(securityDeposit) <= 0) {
      alert('Please enter a security deposit amount before confirming escrow payment.');
      return;
    }
    if (!depositReceiptRef.trim()) {
      alert('Please enter the UTR / bank transaction reference before confirming escrow payment.');
      return;
    }
    setIsDepositConfirmed(true);
  };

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
      if (draft.billingStartDate !== undefined) setBillingStartDate(draft.billingStartDate);
      if (draft.leaseEndDate !== undefined) setLeaseEndDate(draft.leaseEndDate);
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
    setDriverSharePercent(75);
    setSikharSharePercent(25);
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
      const [leasesRes, driversRes, fleetRes, asgRes] = await Promise.all([
        fetchLeasesApi('all', 'all', ''),
        fetchDriversApi('all', 'all'),
        fetchFleetTowerApi('all'),
        fetchAssignmentsApi()
      ]);

      if (leasesRes) {
        setLeases(leasesRes.leases || (Array.isArray(leasesRes) ? leasesRes : []));
        setSummary(leasesRes.summary || {});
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

  // Confirm pending security deposit into escrow
  const handleConfirmLeaseDeposit = async (leaseId, amount, ref) => {
    try {
      setLoading(true);
      const res = await confirmLeaseDepositApi(leaseId, amount, ref);
      showToast(`✅ ${res.message || 'Security deposit confirmed and locked in escrow!'}`);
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
        rateAmount: normalizedRateAmount,
        driverSharePercent: Number(driverSharePercent) || 75,
        sikharSharePercent: Number(sikharSharePercent) || 25,
        revenueSlabs: normalizedDealType.toLowerCase().includes('revenue') && useSlabs ? revenueSlabs : [],
        rapidoDriverId,
        taxPercent: Number(taxPercent) || 0,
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
          (isDepositConfirmed
            ? 'Lease activated successfully!'
            : `Lease activated! Security deposit of ₹${Number(securityDeposit).toLocaleString('en-IN')} recorded as Pending Dues.`)
      );
      setActiveTab('active');
      clearLeaseDraft();
      setWizardStep(1);
      setIsAgreementSigned(false);
      setIsDepositConfirmed(false);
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

  // Filtered leases for instant, zero-flicker search and status filtering
  const filteredLeases = leases.filter((l) => {
    if (statusFilter === 'active' && l.status !== 'Active') return false;
    if (statusFilter === 'pending' && !l.status?.toLowerCase().includes('pending')) return false;
    if (statusFilter === 'ended' && l.status !== 'Ended' && l.status !== 'Expired') return false;

    if (dealFilter === 'fixed' && !l.dealType?.toLowerCase().includes('fixed')) return false;
    if (dealFilter === 'revenue' && !l.dealType?.toLowerCase().includes('revenue')) return false;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      return (
        (l.customerName && l.customerName.toLowerCase().includes(q)) ||
        (l.customerPhone && l.customerPhone.includes(q)) ||
        (l.driverName && l.driverName.toLowerCase().includes(q)) ||
        (l.vehicleRegistration && l.vehicleRegistration.toLowerCase().includes(q)) ||
        (l.vehicleModel && l.vehicleModel.toLowerCase().includes(q)) ||
        (l.id && l.id.toLowerCase().includes(q)) ||
        (l.leaseNumber && l.leaseNumber.toLowerCase().includes(q))
      );
    }
    return true;
  });

  return (
    <div className="terminal-content rentals-stage-container">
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

      {/* Top Breadcrumb & Page Header */}
      <div className="command-header">
        <div>
          <div className="breadcrumb-nav">
            <span className="breadcrumb-link" onClick={() => onBackToDashboard && onBackToDashboard()}>Dashboard</span>
            <ChevronRight size={13} className="breadcrumb-sep" />
            <span className="breadcrumb-link">Rentals &amp; Collections</span>
            <ChevronRight size={13} className="breadcrumb-sep" />
            <span className="breadcrumb-active">Bookings &amp; Leases</span>
          </div>
          <h1 className="executive-greeting" style={{ marginTop: '4px' }}>
            Bookings &amp; Commercial Fleet Leases
          </h1>
        </div>

        <div className="command-actions-row">
          <button
            className={`btn ${activeTab === 'new' ? 'secondary' : 'primary'}`}
            onClick={() => {
              if (activeTab === 'new') {
                setActiveTab('active');
              } else {
                resetLeaseWizard();
                setActiveTab('new');
                setWizardStep(1);
              }
            }}
          >
            {activeTab === 'new' ? <FileText size={15} /> : <Plus size={15} />}
            <span>{activeTab === 'new' ? 'View Active Leases' : 'New Lease Order'}</span>
          </button>
          <button
            className="btn secondary"
            onClick={loadData}
            title="Sync lease records"
          >
            <RefreshCw size={15} />
            <span>Sync Records</span>
          </button>
        </div>
      </div>

      {/* Metric Highlight Cards */}
      <div className="assignment-stats-strip four-col">
        <div className="assignment-stat-card">
          <div className="stat-card-top">
            <span className="stat-card-label">TOTAL LEASE ORDERS</span>
            <div className="stat-icon-bubble blue">
              <FileText size={16} />
            </div>
          </div>
          <div className="stat-card-val">{summary.totalLeases ?? leases.length}</div>
          <div className="stat-card-subline">
            <span className="subline-highlight">{summary.activeLeases ?? 0} Active</span> · {summary.pendingActivation ?? 0} Pending Handover
          </div>
        </div>

        <div className="assignment-stat-card">
          <div className="stat-card-top">
            <span className="stat-card-label">FIXED SUBSCRIPTIONS</span>
            <div className="stat-icon-bubble green">
              <Car size={16} />
            </div>
          </div>
          <div className="stat-card-val">{summary.fixedLeases ?? 0}</div>
          <div className="stat-card-subline">
            Fixed daily &amp; weekly recurring billing
          </div>
        </div>

        <div className="assignment-stat-card">
          <div className="stat-card-top">
            <span className="stat-card-label">REVENUE SHARE (RAPIDO)</span>
            <div className="stat-icon-bubble purple">
              <TrendingUp size={16} />
            </div>
          </div>
          <div className="stat-card-val">{summary.revenueShareLeases ?? 0}</div>
          <div className="stat-card-subline">
            75% Driver Entitlement · 25% Sikhar Retained
          </div>
        </div>

        <div className="assignment-stat-card">
          <div className="stat-card-top">
            <span className="stat-card-label">ESCROW DEPOSITS SECURED</span>
            <div className="stat-icon-bubble amber">
              <Shield size={16} />
            </div>
          </div>
          <div className="stat-card-val">₹{(summary.totalEscrowDeposits ?? 0).toLocaleString('en-IN')}</div>
          <div className="stat-card-subline">
            100% held in safe institutional escrow
          </div>
        </div>
      </div>

      {/* ========================================================
         TAB 1: ACTIVE LEASES DIRECTORY & TABLE (DEFAULT)
         ======================================================== */}
      {activeTab === 'active' ? (
        <div className="active-assignments-container">
          {/* Controls Bar */}
          <div className="assignment-controls-bar">
            <div className="controls-search-wrap">
              <Search size={15} color="#64748b" />
              <input
                type="text"
                placeholder="Search by customer, phone, lease ID, or plate..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                className="clean-search-input"
              />
            </div>

            <div className="controls-right-filters">
              <div className="pill-filter-group">
                <button
                  className={`pill-filter-btn ${statusFilter === 'all' ? 'active' : ''}`}
                  onClick={() => {
                    setStatusFilter('all');
                    setCurrentPage(1);
                  }}
                >
                  All ({leases.length})
                </button>
                <button
                  className={`pill-filter-btn ${statusFilter === 'active' ? 'active' : ''}`}
                  onClick={() => {
                    setStatusFilter('active');
                    setCurrentPage(1);
                  }}
                >
                  Active ({leases.filter(l => l.status === 'Active').length})
                </button>
                <button
                  className={`pill-filter-btn ${statusFilter === 'pending' ? 'active' : ''}`}
                  onClick={() => {
                    setStatusFilter('pending');
                    setCurrentPage(1);
                  }}
                >
                  Pending ({leases.filter(l => l.status?.toLowerCase().includes('pending')).length})
                </button>
                <button
                  className={`pill-filter-btn ${statusFilter === 'ended' ? 'active' : ''}`}
                  onClick={() => {
                    setStatusFilter('ended');
                    setCurrentPage(1);
                  }}
                >
                  Ended ({leases.filter(l => l.status === 'Ended' || l.status === 'Expired').length})
                </button>
              </div>

              <div className="pill-filter-group">
                <button
                  className={`pill-filter-btn ${dealFilter === 'all' ? 'active' : ''}`}
                  onClick={() => {
                    setDealFilter('all');
                    setCurrentPage(1);
                  }}
                >
                  All Deals
                </button>
                <button
                  className={`pill-filter-btn ${dealFilter === 'fixed' ? 'active' : ''}`}
                  onClick={() => {
                    setDealFilter('fixed');
                    setCurrentPage(1);
                  }}
                >
                  Fixed Lease
                </button>
                <button
                  className={`pill-filter-btn ${dealFilter === 'revenue' ? 'active' : ''}`}
                  onClick={() => {
                    setDealFilter('revenue');
                    setCurrentPage(1);
                  }}
                >
                  Revenue Share
                </button>
              </div>

              <button
                className="btn primary"
                onClick={() => {
                  resetLeaseWizard();
                  setActiveTab('new');
                  setWizardStep(1);
                }}
              >
                <Plus size={14} />
                <span>Create Lease</span>
              </button>
            </div>
          </div>

          {/* Leases Table */}
          {loading ? (
            <div className="loading-state-box">
              <RefreshCw size={24} className="spin-icon" color="#1868f0" />
              <p>Loading lease agreements...</p>
            </div>
          ) : filteredLeases.length === 0 ? (
            <div className="no-active-state-box">
              <div className="empty-graphic-circle">
                <FileText size={36} color="#0284c7" />
              </div>
              <h3>No Leases Found</h3>
              <p>No commercial lease agreements matched your current search filters.</p>
              <button
                className="btn primary"
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('all');
                  setDealFilter('all');
                }}
              >
                Reset Filters
              </button>
            </div>
          ) : (() => {
            const totalLeasesCount = filteredLeases.length;
            const totalLeasePages = Math.max(1, Math.ceil(totalLeasesCount / LEASE_PAGE_SIZE));
            const safeLeasePage = Math.min(currentPage, totalLeasePages);
            const leaseStartIdx = (safeLeasePage - 1) * LEASE_PAGE_SIZE;
            const paginatedLeases = filteredLeases.slice(leaseStartIdx, leaseStartIdx + LEASE_PAGE_SIZE);

            return (
              <div className="table-wrapper">
                <table className="enterprise-table clean-leases-table">
                  <thead>
                    <tr>
                      <th>Lease &amp; Driver</th>
                      <th>Vehicle</th>
                      <th>Deal &amp; Rate</th>
                      <th>Deposit &amp; Wallet</th>
                      <th>Status</th>
                      <th style={{ textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedLeases.map((l) => (
                      <tr key={l.id} className="interactive-table-row">
                        <td>
                          <div style={{ fontWeight: 700, color: '#0f172a' }}>{l.customerName}</div>
                          <div className="sub-cell-text">
                            <span className="mono-text" style={{ color: '#2563eb' }}>{l.leaseNumber}</span> · {l.customerPhone}
                          </div>
                        </td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            <span className="veh-reg-badge primary">{l.vehicleRegistration}</span>
                            {l.vehicleType && (
                              <span className={`fuel-type-pill ${(l.vehicleType || 'cng').toLowerCase()}`}>
                                {l.vehicleType}
                              </span>
                            )}
                          </div>
                          <div className="sub-cell-text">{l.vehicleModel}</div>
                        </td>
                        <td>
                          <span className={`pill ${l.dealType === 'Revenue Share' ? 'purple' : 'blue'}`}>
                            {l.dealType}
                          </span>
                          <div style={{ fontWeight: 700, color: '#0f172a', fontSize: '12.5px', marginTop: '4px' }}>
                            {l.rateDisplay || (l.rateAmount ? `₹${l.rateAmount} / day` : 'Custom')}
                          </div>
                        </td>
                        <td>
                          <strong style={{ color: l.depositStatus === 'Pending' ? '#d97706' : '#047857' }}>
                            ₹{Number(l.securityDeposit || 0).toLocaleString('en-IN')}
                          </strong>
                          <div className="sub-cell-text" style={{ color: l.depositStatus === 'Pending' ? '#b45309' : '#059669', fontWeight: '600' }}>
                            {l.depositStatus === 'Pending' ? 'Pending Deposit' : `✓ ${l.depositStatus || 'Held in Escrow'}`}
                          </div>
                          {l.walletChargeStatus === 'Paid from Wallet' && (
                            <span style={{
                              display: 'inline-block',
                              marginTop: '4px',
                              padding: '2px 7px',
                              borderRadius: '999px',
                              background: '#dcfce7',
                              color: '#166534',
                              fontSize: '10.5px',
                              fontWeight: 700
                            }}>
                              Paid from Wallet
                            </span>
                          )}
                          {l.walletChargeStatus === 'Pending Lease' && (
                            <span style={{
                              display: 'inline-block',
                              marginTop: '4px',
                              padding: '2px 7px',
                              borderRadius: '999px',
                              background: '#fef3c7',
                              color: '#b45309',
                              fontSize: '10.5px',
                              fontWeight: 700
                            }}>
                              Pending Lease (₹{Number(l.walletPending || l.rateAmount || 0).toLocaleString('en-IN')})
                            </span>
                          )}
                        </td>
                        <td>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', alignItems: 'flex-start' }}>
                            <span
                              className={`status-pill ${l.status === 'Active' ? 'good' : (l.status === 'Ended' || l.status === 'Expired') ? '' : 'warn'}`}
                              style={(l.status === 'Ended' || l.status === 'Expired') ? { background: '#f1f5f9', color: '#475569', borderColor: '#cbd5e1' } : undefined}
                            >
                              {l.status}
                            </span>
                            {(l.startDate || l.endDate) && (
                              <span className="sub-cell-text" style={{ fontSize: '11px', color: '#475569' }}>
                                {formatLeaseDate(l.startDate)} → {formatLeaseDate(l.endDate)}
                              </span>
                            )}
                            {l.status === 'Active' && l.endDate && String(l.endDate).slice(0, 10) === getLocalTodayIso() && (
                              <span style={{ fontSize: '10.5px', fontWeight: 700, color: '#b45309' }}>
                                Ends Today
                              </span>
                            )}
                          </div>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <div className="table-actions-cluster">
                            {l.depositStatus === 'Pending' && (
                              <button
                                className="btn-action-pill"
                                style={{ background: '#fef3c7', borderColor: '#fde68a', color: '#b45309' }}
                                onClick={() => {
                                  const ref = prompt(`Confirm escrow deposit of ₹${Number(l.securityDeposit || 75000).toLocaleString('en-IN')} for ${l.customerName}? Enter Bank UTR / Reference:`, `UTR-ESC-${Date.now().toString().slice(-6)}`);
                                  if (ref) handleConfirmLeaseDeposit(l.id, l.securityDeposit, ref);
                                }}
                                title="Confirm pending security deposit in escrow"
                              >
                                <Shield size={12} />
                                <span>Deposit</span>
                              </button>
                            )}
                            {l.status?.toLowerCase().includes('pending') && (
                              <button
                                className="btn-action-pill primary-wallet"
                                style={{ background: '#059669', borderColor: '#059669' }}
                                onClick={() => handleDirectActivateLease(l.id)}
                                title="Activate this pending lease"
                              >
                                <CheckCircle2 size={12} />
                                <span>Activate</span>
                              </button>
                            )}
                            <button
                              className="btn-action-pill outline-collect"
                              onClick={() => setInspectLease(l)}
                              title="Inspect agreement details"
                            >
                              <Eye size={12} />
                              <span>View</span>
                            </button>
                            <button
                              className="btn-action-pill primary-wallet"
                              onClick={() => {
                                try {
                                  localStorage.setItem('sikhar_invoice_target_lease_id', l.id);
                                } catch {
                                  // ignore
                                }
                                if (onNavigate) onNavigate('generate-invoice');
                              }}
                              title="Generate a rental invoice for this lease"
                            >
                              <FileText size={12} />
                              <span>+ Invoice</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '10px',
                    padding: '12px 16px',
                    borderTop: '1px solid #e2e8f0',
                    background: '#f8fafc',
                    fontSize: '12.5px',
                    color: '#475569'
                  }}
                >
                  <span>
                    Showing <strong>{leaseStartIdx + 1}–{Math.min(leaseStartIdx + LEASE_PAGE_SIZE, totalLeasesCount)}</strong> of{' '}
                    <strong>{totalLeasesCount}</strong> leases
                  </span>

                  {totalLeasePages > 1 && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <button
                        type="button"
                        className="btn-action-pill outline-collect"
                        disabled={safeLeasePage <= 1}
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        style={{ opacity: safeLeasePage <= 1 ? 0.5 : 1 }}
                      >
                        ← Previous
                      </button>
                      <span>
                        Page <strong>{safeLeasePage}</strong> of <strong>{totalLeasePages}</strong>
                      </span>
                      <button
                        type="button"
                        className="btn-action-pill outline-collect"
                        disabled={safeLeasePage >= totalLeasePages}
                        onClick={() => setCurrentPage((p) => Math.min(totalLeasePages, p + 1))}
                        style={{ opacity: safeLeasePage >= totalLeasePages ? 0.5 : 1 }}
                      >
                        Next →
                      </button>
                    </div>
                  )}
                </div>
              </div>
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
              { num: 4, title: 'Agreement & Deposit', desc: 'Signature & Escrow' },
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
              {/* Fast Lane: Pre-paired Active Vehicle Assignments */}
              {assignments && assignments.length > 0 && (
                <div style={{
                  background: 'linear-gradient(135deg, #f0fdf4 0%, #ecfdf5 100%)',
                  border: '1px solid #bbf7d0',
                  borderRadius: '12px',
                  padding: '16px 20px',
                  marginBottom: '20px',
                  boxShadow: '0 2px 8px rgba(16, 185, 129, 0.08)'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontSize: '18px' }}>⚡</span>
                      <div>
                        <strong style={{ color: '#065f46', fontSize: '14px', display: 'block' }}>
                          Fast Lane: Take Pre-Assigned Pair Directly from Vehicle Assignments
                        </strong>
                        <span style={{ color: '#047857', fontSize: '12px' }}>
                          Vehicle &amp; driver are already paired in the Vehicle Assignment terminal. Click to directly load both without manual selection.
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn-text-action"
                      style={{ color: '#059669', fontSize: '12px', fontWeight: '600' }}
                      onClick={() => onNavigate && onNavigate('vehicle-assignments')}
                    >
                      Open Vehicle Assignment Page →
                    </button>
                  </div>

                  <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                    {assignments.slice(0, 4).map((asg) => {
                      const isCurrentlyLoaded = selectedDriverId === asg.driverId || customerName === asg.driverName;
                      return (
                        <div
                          key={asg.id}
                          style={{
                            background: isCurrentlyLoaded ? '#dcfce7' : '#ffffff',
                            border: `1.5px solid ${isCurrentlyLoaded ? '#10b981' : '#d1fae5'}`,
                            borderRadius: '10px',
                            padding: '10px 14px',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '12px',
                            cursor: 'pointer',
                            transition: 'all 0.15s ease',
                            boxShadow: isCurrentlyLoaded ? '0 0 0 2px rgba(16, 185, 129, 0.3)' : 'none'
                          }}
                          onClick={() => {
                            const dMatch = drivers.find(d => d.id === asg.driverId || d.name?.toLowerCase() === asg.driverName?.toLowerCase());
                            if (dMatch) {
                              handleSelectDriver(dMatch, vehicles);
                            } else {
                              setCustomerName(asg.driverName || '');
                              setCustomerPhone(asg.driverPhone || '');
                              setSelectedDriverId(asg.driverId);
                              setDriverSearchQuery(asg.driverName || '');
                              if (asg.assignedVehicle) {
                                setSelectedVehicleReg(asg.assignedVehicle.registration);
                                setSelectedVehicleObj(asg.assignedVehicle);
                                setAssignedVehicleSource(`Directly paired in ${asg.id}`);
                              }
                            }
                            showToast(`⚡ Loaded assignment pair: ${asg.driverName} ↔ ${asg.assignedVehicle?.registration}`);
                          }}
                        >
                          <div>
                            <div style={{ fontWeight: '700', fontSize: '13px', color: '#0f172a' }}>
                              👤 {asg.driverName}
                            </div>
                            <div style={{ fontSize: '11px', color: '#059669', fontWeight: '600' }}>
                              🚗 {asg.assignedVehicle?.registration} ({asg.assignedVehicle?.model || 'Car'})
                            </div>
                          </div>
                          <span style={{
                            fontSize: '11px',
                            fontWeight: '700',
                            color: isCurrentlyLoaded ? '#047857' : '#2563eb',
                            background: isCurrentlyLoaded ? '#bbf7d0' : '#eff6ff',
                            padding: '3px 8px',
                            borderRadius: '6px'
                          }}>
                            {isCurrentlyLoaded ? '✓ Loaded' : 'Take Lease ➔'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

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

                {/* Search Input & Live Autocomplete Dropdown */}
                <div className="driver-search-typeahead-wrapper" style={{ maxWidth: '380px' }}>
                  <div className="driver-search-input-box">
                    <Search size={15} color="#64748b" className="search-box-icon" />
                    <input
                      type="text"
                      className="driver-search-input"
                      value={driverSearchQuery}
                      onChange={(e) => {
                        const nextVal = e.target.value;
                        setDriverSearchQuery(nextVal);
                        setIsDriverDropdownOpen(nextVal.trim().length > 0);
                        if (nextVal.trim() === '' && (selectedDriverId || customerName)) {
                          handleClearDriverSelection();
                        }
                      }}
                      onFocus={() => {
                        if (driverSearchQuery.trim().length > 0) {
                          setIsDriverDropdownOpen(true);
                        }
                      }}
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

                  {/* Autocomplete Suggestions Dropdown (shown only when typing) */}
                  {isDriverDropdownOpen && driverSearchQuery.trim().length > 0 && (
                    <div className="driver-typeahead-dropdown">
                      <div className="dropdown-header-label">
                        <span>Matching Drivers ({filteredDrivers.length})</span>
                        <button
                          type="button"
                          className="dropdown-close-btn"
                          onClick={() => setIsDriverDropdownOpen(false)}
                        >
                          Close ✕
                        </button>
                      </div>
                      {filteredDrivers.length === 0 ? (
                        <div className="dropdown-empty-state">
                          <span>No registered drivers found matching &ldquo;{driverSearchQuery}&rdquo;.</span>
                        </div>
                      ) : (
                        <div className="dropdown-items-scroll">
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
                            ? 'You can now modify driver KYC or assigned vehicle details below if an error was made during initial registration.'
                            : 'Driver KYC and assigned vehicle details are populated and locked by default so no manual typing is required.'}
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

                  {/* TWO COLUMN GRID: DRIVER KYC & ASSIGNED VEHICLE */}
                  <div className="assignment-grid-columns">
                {/* COLUMN 1: DRIVER PROFILE & KYC */}
                <div className="assignment-section-box">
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

                {/* COLUMN 2: AUTO-FETCHED VEHICLE ASSIGNMENT */}
                <div className="assignment-section-box">
                  <div className="section-box-title">
                    <span className="step-number">🚗</span>
                    <h3>Assigned Vehicle Details</h3>
                    {selectedVehicleReg ? (
                      <span className="badge-assigned-source">
                        {assignedVehicleSource || 'Auto-Linked'}
                      </span>
                    ) : (
                      <span className="badge-unassigned-source">Unassigned</span>
                    )}
                  </div>

                  {isEditingDetails ? (
                    /* VEHICLE EDIT MODE */
                    <div className="editable-fields-form">
                      <div className="callout-notice-info" style={{ marginBottom: '12px' }}>
                        <Info size={16} color="#0284c7" />
                        <span>
                          You can pick a ready fleet car or correct the registration plate and model assigned to this driver.
                        </span>
                      </div>

                      <div className="form-field-group">
                        <label className="input-label">Select from Ready Fleet Vehicles</label>
                        <select
                          className="styled-input-text"
                          value={selectedVehicleReg}
                          onChange={(e) => {
                            const reg = e.target.value;
                            setSelectedVehicleReg(reg);
                            const matched = vehicles.find((v) => v.registration === reg);
                            if (matched) {
                              setSelectedVehicleObj(matched);
                            }
                            setAssignedVehicleSource('Manual Selection / Edited');
                          }}
                        >
                          <option value="">-- Choose Vehicle Plate --</option>
                          {vehicles.map((v) => (
                            <option key={v.id || v.registration} value={v.registration}>
                              {v.registration} • {v.model} ({v.type || 'CNG'}) - {v.status}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="form-field-group">
                        <label className="input-label">Vehicle Registration Number</label>
                        <input
                          type="text"
                          className="styled-input-text font-mono"
                          value={selectedVehicleReg}
                          onChange={(e) => setSelectedVehicleReg(e.target.value.toUpperCase())}
                          placeholder="e.g. HR26WG4411"
                        />
                      </div>

                      <div className="form-field-group">
                        <label className="input-label">Vehicle Model Name</label>
                        <input
                          type="text"
                          className="styled-input-text"
                          value={selectedVehicleObj?.model || ''}
                          onChange={(e) => {
                            setSelectedVehicleObj((prev) => ({
                              ...(prev || {}),
                              model: e.target.value
                            }));
                          }}
                          placeholder="e.g. Maruti WagonR Tour H3 CNG"
                        />
                      </div>
                    </div>
                  ) : (
                    /* LOCKED VEHICLE READ-ONLY SNAPSHOT */
                    <div className="locked-vehicle-snapshot">
                      {selectedVehicleReg ? (
                        <div className="locked-vehicle-card-active">
                          <div className="locked-veh-top-bar">
                            <div className="locked-veh-reg-plate">
                              {selectedVehicleReg}
                            </div>
                            <span className={`fuel-type-pill ${(selectedVehicleObj?.type || 'cng').toLowerCase()}`}>
                              {selectedVehicleObj?.type || 'CNG'}
                            </span>
                          </div>

                          <h4 className="locked-veh-model-name">
                            {selectedVehicleObj?.model || 'Commercial Vehicle'}
                          </h4>

                          <div className="locked-veh-meta-grid">
                            <div className="locked-veh-meta-item">
                              <span className="meta-item-lbl">Assigned Hub / Yard</span>
                              <span className="meta-item-val">{selectedVehicleObj?.hub || selectedVehicleObj?.location || 'Central Yard'}</span>
                            </div>
                            <div className="locked-veh-meta-item">
                              <span className="meta-item-lbl">Assignment Status</span>
                              <span className="meta-item-val text-emerald">
                                ✓ {selectedVehicleObj?.status || 'Assigned 1:1'}
                              </span>
                            </div>
                          </div>

                          <div className="locked-veh-guarantee-note">
                            <Car size={15} color="#059669" />
                            <span>
                              Auto-fetched from Driver Assignment. This car is automatically locked &amp; reserved for this commercial lease contract.
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="locked-veh-unassigned-card">
                          <Car size={32} color="#94a3b8" />
                          <h4 className="unassigned-title">No Car Currently Assigned to Driver</h4>
                          <p className="unassigned-desc">
                            This driver does not have a linked car in the Driver Profile or Vehicle Assignment tower yet.
                          </p>
                          <div className="unassigned-options-row">
                            <button
                              type="button"
                              className="btn secondary btn-sm"
                              onClick={() => setIsEditingDetails(true)}
                            >
                              ✏️ Assign Car Here
                            </button>
                            <span className="unassigned-or">or</span>
                            <span className="unassigned-hint">Select from Ready Inventory in Step 3</span>
                          </div>
                        </div>
                      )}

                      <div className="callout-notice-info" style={{ marginTop: '16px' }}>
                        <Shield size={16} color="#0284c7" />
                        <span>
                          All driver documents and assigned vehicle data verified against Sikhar Fleet Registry. Ready to proceed to commercial lease contracting.
                        </span>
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
                            Step 1 of 5: Customer identity &amp; assigned vehicle verified. Ready to configure commercial deal terms.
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
                  <h3>Select Commercial Model: Fixed Lease vs. Revenue Share</h3>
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
                        <strong>Fixed Rental / Daily Subscription</strong>
                        <span>Customer pays fixed agreed rental (e.g. ₹1,000/day) on scheduled billing dates.</span>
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
                        <strong>Revenue Share (Rapido Fleet Integration)</strong>
                        <span>Gross Rapido revenue ingested into platform; split as Driver 75% / Sikhar 25%.</span>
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
                      <label className="input-label">Tax / GST (Commercial Transport)</label>
                      <input
                        type="text"
                        className="styled-input-text"
                        value={`GST ${taxPercent}% (Standard 5% Passenger Transport)`}
                        readOnly
                      />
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

                    <div className="summary-deal-preview-box">
                      <div className="summary-row">
                        <span>Daily Rental:</span>
                        <strong>₹{Number(rateAmount).toLocaleString('en-IN')} / day</strong>
                      </div>
                      <div className="summary-row">
                        <span>GST 5%:</span>
                        <strong>₹{(Math.round((rateAmount * 0.05) * 100) / 100).toLocaleString('en-IN')}</strong>
                      </div>
                      <div className="summary-row">
                        <span>Lease Period:</span>
                        <strong>
                          {leaseEndDate && calculateLeaseDays(billingStartDate, leaseEndDate) > 0
                            ? `${calculateLeaseDays(billingStartDate, leaseEndDate)} Days (Auto-ends after ${formatLeaseDate(leaseEndDate)})`
                            : 'Select Lease End Date'}
                        </strong>
                      </div>
                    </div>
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
                      {[...vehicles]
                        .sort((a, b) => {
                          const aReady = a.status === 'Ready to Deploy' ? 0 : 1;
                          const bReady = b.status === 'Ready to Deploy' ? 0 : 1;
                          return aReady - bReady;
                        })
                        .map((v) => {
                        const isSelected = selectedVehicleReg === v.registration;
                        const vehConflict = findActiveOverlapConflict({ checkVehicle: v.registration });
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
                              <span className={`fuel-type-pill ${v.type ? v.type.toLowerCase() : 'cng'}`}>
                                {v.type || 'CNG'}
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
                      })}
                      {vehicles.length === 0 && (
                        <tr>
                          <td colSpan="6" style={{ textAlign: 'center', padding: '24px', color: '#64748b' }}>
                            No vehicles found in fleet inventory.
                          </td>
                        </tr>
                      )}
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
                        <li><strong>Commercial Deal:</strong> {dealType} ({dealType === 'Fixed Lease' ? `₹${rateAmount}/day` : '75% Driver / 25% Sikhar'})</li>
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

                {/* Escrow Deposit Card */}
                <div className="assignment-section-box">
                  <div className="section-box-title">
                    <span className="step-number">4B</span>
                    <h3>Security Deposit (Escrow Guarantee)</h3>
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
                    <label className="input-label">UTR / Bank Transaction Reference</label>
                    <input
                      type="text"
                      className="styled-input-text font-mono"
                      value={depositReceiptRef}
                      onChange={(e) => setDepositReceiptRef(e.target.value)}
                    />
                  </div>

                  <div className="digital-agreement-preview-box" style={{ background: '#f8fafc' }}>
                    <div className="agreement-signing-row">
                      <div>
                        <strong>Escrow Status:</strong>
                        <span className={`status-pill ${isDepositConfirmed ? 'good' : 'warn'}`} style={{ marginLeft: '6px' }}>
                          {isDepositConfirmed ? '✓ Held in Escrow' : '⏳ Pending (Will Record as Pending Deposit Dues)'}
                        </span>
                      </div>
                      <button
                        type="button"
                        className={`btn ${isDepositConfirmed ? 'secondary' : 'primary'} small`}
                        onClick={handleToggleDepositConfirmation}
                      >
                        {isDepositConfirmed ? 'Revoke Receipt' : 'Confirm Escrow Payment'}
                      </button>
                    </div>
                  </div>

                  <div className="callout-notice-info" style={{ background: isDepositConfirmed ? '#f0fdf4' : '#fffbeb', borderColor: isDepositConfirmed ? '#bbf7d0' : '#fde68a' }}>
                    <Shield size={16} color={isDepositConfirmed ? "#047857" : "#b45309"} />
                    <span style={{ color: isDepositConfirmed ? "#166534" : "#92400e" }}>
                      {isDepositConfirmed
                        ? '✓ Security deposit confirmed. Funds will be locked in institutional escrow upon activation.'
                        : 'ℹ Optional Deposit Gate: If deposit is not confirmed now, you can still proceed with activation — the ' + depositDisplay + ' deposit will be tracked as Pending Deposit Dues against the driver.'}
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
                    <span className="tile-sub">{dealType === 'Fixed Lease' ? `₹${rateAmount}/day` : '75% Driver / 25% Sikhar'}</span>
                    <span className="tile-sub">{formatLeaseDate(billingStartDate)} → {formatLeaseDate(leaseEndDate)}</span>
                  </div>

                  <div className="summary-tile">
                    <span className="tile-label">SECURITY DEPOSIT</span>
                    <strong className="tile-val" style={{ color: isDepositConfirmed ? '#16a34a' : '#d97706' }}>
                      {depositDisplay}
                    </strong>
                    <span className="tile-sub" style={{ color: isDepositConfirmed ? '#059669' : '#b45309' }}>
                      {isDepositConfirmed ? '✓ Verified & Held in Escrow' : '⏳ Pending Deposit Dues'}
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
                      ✓ Security deposit of {depositDisplay} held in institutional escrow
                    </div>
                  ) : (
                    <div className="check-line warn" style={{ color: '#b45309', background: '#fffbeb', padding: '7px 12px', borderRadius: '6px' }}>
                      ⏳ Security deposit of {depositDisplay} pending — will be tracked as Pending Deposit Dues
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
                      <span>Activating Lease &amp; Deploying Car...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 size={15} />
                      <span>Complete Handover &amp; Activate Lease</span>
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
                In this model, the full gross earnings of the driver are received from Rapido into the Sikhar settlement flow. The system splits the earnings into Driver Entitlement (75%) and Sikhar Retained Share (25%).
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
                  <span className="item-pct">75%</span>
                  <strong>Driver Wallet Entitlement</strong>
                  <span className="item-sub">Credited once upon reconciliation</span>
                </div>
                <span className="formula-plus">+</span>
                <div className="formula-item blue">
                  <span className="item-pct">25%</span>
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
                        {inspectLease.depositStatus === 'Pending' ? '(⏳ Pending Deposit Dues)' : '(✓ Held in Escrow)'}
                      </strong>
                      {inspectLease.depositStatus === 'Pending' && (
                        <button
                          type="button"
                          className="btn primary small"
                          style={{ padding: '3px 8px', fontSize: '11px', background: '#059669', borderColor: '#059669' }}
                          onClick={() => {
                            const ref = prompt(`Confirm escrow deposit of ₹${Number(inspectLease.securityDeposit || 75000).toLocaleString('en-IN')}? Enter Bank UTR:`, `UTR-ESC-${Date.now().toString().slice(-6)}`);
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
