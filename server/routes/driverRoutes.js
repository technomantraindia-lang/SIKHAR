import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { uniqueSuffix } from '../utils/ids.js';
import { readJsonFile, writeJsonFile } from '../utils/jsonStore.js';
import { getTodayDateOnly, toDateOnly } from '../utils/dates.js';
import { matchesDriver as matchesDriverRecord, normalizePhone10 } from '../utils/driverMatch.js';
import { withoutSecrets } from '../utils/sessions.js';
import { findPendingItem, hasStartedCoveringLease, invoiceDue, parseRupees, reduceWalletDues, postWalletDeduction, roundMoney, summarizeInvoices, totalOutstanding } from '../utils/wallet.js';

const router = express.Router();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_FILE = path.join(__dirname, '../data/drivers.json');
const LEASES_FILE = path.join(__dirname, '../data/leases.json');
const INVOICES_FILE = path.join(__dirname, '../data/invoices.json');

function readJsonSafe(filePath, fallback) {
  return readJsonFile(filePath, fallback);
}

function writeJsonSafe(filePath, data) {
  return writeJsonFile(filePath, data);
}



function recalculateInvoicesSummary(invoicesData) {
  invoicesData.summary = { ...(invoicesData.summary || {}), ...summarizeInvoices(invoicesData.invoices) };
}

// Helper to read data safely
function readDriversData() {
  return readJsonFile(DATA_FILE);
}

// Helper to write data safely
function writeDriversData(data) {
  return writeJsonFile(DATA_FILE, data);
}

// Helper to release assigned vehicle back to available yard fleet when driver is deleted
const FLEET_DATA_FILE = path.join(__dirname, '../data/fleet.json');
function unassignVehicleInFleet(driverName, reg, driverPhone) {
  try {
    const fleetData = readJsonFile(FLEET_DATA_FILE, { vehicles: [] });
    const phone = normalizePhone10(driverPhone);
    let changed = false;
    if (Array.isArray(fleetData.vehicles)) {
      fleetData.vehicles.forEach(v => {
        // Two drivers can share a name, so the name only counts when the phone does not contradict it.
        const vehiclePhone = normalizePhone10(v.driverPhone);
        const sameDriver = driverName && v.driver === driverName && (!phone || vehiclePhone.length < 10 || vehiclePhone === phone);
        if ((reg && v.registration === reg) || sameDriver) {
          v.driver = 'Unassigned';
          v.driverPhone = '—';
          v.driverStatus = 'Available in Yard';
          v.status = 'Ready to Deploy';
          v.nextAction = 'Put on Road';
          changed = true;
        }
      });
    }
    if (changed) {
      if (fleetData.summary?.metrics?.onRoad && fleetData.summary.metrics.readyToDeploy) {
        fleetData.summary.metrics.onRoad.value = fleetData.vehicles.filter(v => v.status === 'On Road' || v.status === 'Allocated').length;
        fleetData.summary.metrics.readyToDeploy.value = fleetData.vehicles.filter(v => v.status === 'Ready to Deploy').length;
      }
      writeJsonFile(FLEET_DATA_FILE, fleetData);
    }
  } catch (err) {
    console.warn('Could not unassign vehicle in fleet data:', err.message);
  }
}

function syncVehicleAssignmentInFleet(driver, previousRegistration = '') {
  try {
    const fleetData = readJsonFile(FLEET_DATA_FILE, { vehicles: [] });
    const clean = value => String(value || '').toUpperCase().replace(/\s+/g, '');
    const previous = clean(previousRegistration);
    const current = clean(driver.vehicle?.registration);
    let changed = false;

    (fleetData.vehicles || []).forEach(vehicle => {
      const registration = clean(vehicle.registration || vehicle.id);
      if (previous && registration === previous && registration !== current) {
        vehicle.driver = 'Unassigned';
        vehicle.driverPhone = '-';
        vehicle.driverStatus = 'Available in Yard';
        vehicle.status = 'Ready to Deploy';
        changed = true;
      }
      if (current && registration === current) {
        vehicle.driver = driver.name;
        vehicle.driverPhone = driver.phone;
        vehicle.driverStatus = driver.status === 'On Leave' ? 'On Leave' : 'On Duty';
        if (vehicle.status !== 'At Workshop' && vehicle.status !== 'Breakdown') {
          vehicle.status = 'On Road';
        }
        changed = true;
      }
    });

    if (changed) writeJsonFile(FLEET_DATA_FILE, fleetData);
  } catch (err) {
    console.warn('Could not sync vehicle assignment in fleet data:', err.message);
  }
}

function findPhoneOwner(drivers, phone, exceptDriver = null) {
  const phone10 = normalizePhone10(phone);
  if (phone10.length < 10) return null;
  return (
    (drivers || []).find(
      (d) =>
        d !== exceptDriver &&
        (normalizePhone10(d.phone) === phone10 || normalizePhone10(d.altPhone) === phone10)
    ) || null
  );
}

// The phone number links a driver to leases, invoices, leave, assignments and tickets.
// When it changes, the linked records must change with it.
function updatePhoneInLinkedRecords(oldPhone, newPhone) {
  const old10 = normalizePhone10(oldPhone);
  if (old10.length < 10 || old10 === normalizePhone10(newPhone)) return;

  const update = (file, lists) => {
    const data = readJsonFile(file, {});
    let changed = false;
    lists.forEach(list => (data[list] || []).forEach(record => {
      ['driverPhone', 'customerPhone'].forEach(field => {
        if (record[field] && normalizePhone10(record[field]) === old10) {
          record[field] = newPhone;
          changed = true;
        }
      });
    }));
    if (changed) writeJsonFile(file, data);
  };
  update(LEASES_FILE, ['leases', 'leaves']);
  update(INVOICES_FILE, ['invoices']);
  update(path.join(__dirname, '../data/assignments.json'), ['activeAssignments', 'history']);
  update(path.join(__dirname, '../data/escalations.json'), ['tickets']);
}

// GET /api/drivers - List all drivers with query filters
router.get('/', (req, res) => {
  const { status, wallet, search } = req.query;
  const data = readDriversData();
  const allDrivers = data.drivers || [];

  const isAvailableCrew = (d) =>
    d.status === 'Ready' ||
    d.status === 'Standby' ||
    d.status === 'Unassigned' ||
    !d.vehicle ||
    !d.vehicle.registration ||
    d.vehicle.registration === 'Unassigned';

  const isWalletBreached = (d) =>
    Boolean(
      d.wallet &&
        (d.wallet.status === 'Breached' ||
          d.wallet.status === 'Pending Lease' ||
          Number(d.wallet.spendableBalance) < 0 ||
          Number(d.wallet.outstandingDues) > 0 ||
          Number(d.wallet.pendingLeaseDues) > 0)
    );

  const computedSummary = {
    ...(data.summary || {}),
    totalDrivers: allDrivers.length,
    activeContracts: allDrivers.filter(d => d.status !== 'Suspended').length,
    onDuty: allDrivers.filter(d => d.status === 'On Duty').length,
    onLeave: allDrivers.filter(d => d.status === 'On Leave').length,
    suspended: allDrivers.filter(d => d.status === 'Suspended').length,
    unassigned: allDrivers.filter(isAvailableCrew).length,
    ready: allDrivers.filter(d => d.status === 'Ready' || d.status === 'Standby' || d.status === 'Unassigned').length,
    walletBreached: allDrivers.filter(isWalletBreached).length
  };

  let list = [...allDrivers];

  // Filter by status (onDuty, onLeave, suspended, ready, unassigned, wallet)
  if (status && status !== 'all') {
    const sLower = status.toLowerCase();
    list = list.filter(d => {
      if (sLower === 'duty' || sLower === 'onduty') return d.status === 'On Duty';
      if (sLower === 'leave' || sLower === 'onleave') return d.status === 'On Leave';
      if (sLower === 'suspended') return d.status === 'Suspended';
      if (sLower === 'ready') return d.status === 'Ready' || d.status === 'Standby' || d.status === 'Unassigned';
      if (sLower === 'unassigned') return isAvailableCrew(d);
      if (sLower === 'wallet') return isWalletBreached(d);
      return (d.status || '').toLowerCase() === sLower;
    });
  }

  // Filter by wallet status (healthy, low, breached)
  if (wallet && wallet !== 'all') {
    const wLower = wallet.toLowerCase();
    list = list.filter(d => {
      if (wLower === 'breached') return isWalletBreached(d);
      return d.wallet && String(d.wallet.status || '').toLowerCase().includes(wLower);
    });
  }

  // Search by driver name, phone, driving licence, or vehicle registration
  if (search && search.trim() !== '') {
    const q = search.trim().toLowerCase();
    list = list.filter(d =>
      (d.name || '').toLowerCase().includes(q) ||
      (d.phone || '').toLowerCase().includes(q) ||
      (d.email || '').toLowerCase().includes(q) ||
      (d.vehicle?.registration || '').toLowerCase().includes(q) ||
      (d.kyc?.drivingLicence || '').toLowerCase().includes(q) ||
      (d.kyc?.panCard || '').toLowerCase().includes(q)
    );
  }

  res.json({
    success: true,
    data: {
      summary: computedSummary,
      actionQueue: data.actionQueue,
      drivers: list.map(withoutSecrets),
      totalCount: allDrivers.length,
      filteredCount: list.length
    }
  });
});

// GET /api/drivers/wallet-health - Complete Wallet Health Dashboard metrics & driver ledger list
router.get('/wallet-health', (req, res) => {
  const { status, search } = req.query;
  const data = readDriversData();
  const drivers = data.drivers || [];
  const invoicesData = readJsonSafe(INVOICES_FILE, { invoices: [] });
  const leasesData = readJsonSafe(LEASES_FILE, { leases: [] });
  const allInvoices = invoicesData.invoices || [];
  const allLeases = leasesData.leases || [];

  // Aggregate metrics
  const totalWallets = drivers.length;
  const activeWallets = drivers.filter(d => d.status !== 'Suspended').length;

  let totalBalance = 0;
  let healthyBalance = 0;
  let healthyCount = 0;
  let lowBalanceCount = 0;
  let breachedCount = 0;
  let breachedOutstanding = 0;

  let topupsToday = 0;
  let topupsTodayCount = 0;
  let deductionsToday = 0;
  let deductionsTodayCount = 0;
  let allTimeTopups = 0;
  let allTimeTopupsCount = 0;
  let allTimeDeductions = 0;
  let allTimeDeductionsCount = 0;

  function isTransactionToday(dateStr) {
    if (!dateStr) return false;
    return String(dateStr).trim().toLowerCase().startsWith('today') || toDateOnly(dateStr) === getTodayDateOnly();
  }

  const list = drivers.map(d => {
    const w = d.wallet || {
      postedBalance: 0,
      activeHolds: 0,
      spendableBalance: 0,
      status: 'Healthy',
      autoTopup: true,
      lastTopup: '18 Aug 2026 · ₹1,200',
      recentTransactions: []
    };

    const spendable = Number(w.spendableBalance !== undefined ? w.spendableBalance : (w.postedBalance || 0) - (w.activeHolds || 0));
    const matchingPendingInvoices = allInvoices
      .filter(inv => {
        if (inv.status === 'Paid' || inv.status === 'Waived') return false;
        const due = Number(inv.balanceDue !== undefined ? inv.balanceDue : (inv.totalAmount - (inv.amountPaid || 0)));
        return due > 0 && matchesDriverRecord(d, inv) && hasStartedCoveringLease(inv, allLeases, d);
      })
      .map(inv => ({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber || inv.id,
        leaseId: inv.leaseId || null,
        leaseNumber: inv.leaseNumber || null,
        period: inv.period || inv.dueDate || inv.invoiceDate || '',
        totalAmount: Number(inv.totalAmount || 0),
        amountPaid: Number(inv.amountPaid || 0),
        balanceDue: Math.round(Number(inv.balanceDue !== undefined ? inv.balanceDue : (inv.totalAmount - (inv.amountPaid || 0))) * 100) / 100,
        status: inv.status
      }));

    const driverLeasesAll = allLeases.filter(l => matchesDriverRecord(d, l));
    const pendingDepositLeases = driverLeasesAll
      .filter(l => l.depositStatus === 'Pending' && Number(l.depositPending ?? l.securityDeposit ?? 0) > 0)
      .map(l => ({
        leaseId: l.id,
        leaseNumber: l.leaseNumber,
        vehicleRegistration: l.vehicleRegistration,
        securityDeposit: Number(l.securityDeposit || 0),
        depositPaid: Number(l.depositPaid || 0),
        depositPending: Math.round(Number(l.depositPending ?? l.securityDeposit ?? 0) * 100) / 100
      }));
    const pendingDepositDues = pendingDepositLeases.reduce((sum, l) => sum + l.depositPending, 0);
    const escrowHeld = driverLeasesAll
      .reduce((sum, l) => sum + (l.depositStatus === 'Held in Escrow' ? Number(l.depositPaid ?? l.securityDeposit ?? 0) : Number(l.depositPaid || 0)), 0);

    const walletDues = Math.max(
      Number(w.outstandingDues || 0),
      Number(w.pendingLeaseDues || 0),
      spendable < 0 ? Math.abs(spendable) : 0
    );
    const outstanding = totalOutstanding(w, matchingPendingInvoices);
    const threshold = Number(w.lowBalanceThreshold || (outstanding > 5000 ? 2000 : outstanding > 1000 ? 1000 : 500));

    let statusComputed = 'Healthy';
    if ((w.status === 'Breached' && outstanding > 0) || spendable < 0 || outstanding > 0) {
      statusComputed = 'Breached';
      breachedCount++;
      breachedOutstanding += outstanding;
    } else if (w.status === 'Low Balance' || spendable <= threshold) {
      statusComputed = 'Low Balance';
      lowBalanceCount++;
    } else {
      statusComputed = 'Healthy';
      healthyCount++;
      healthyBalance += Math.max(0, spendable);
    }

    totalBalance += Math.max(0, spendable);

    (w.recentTransactions || []).forEach(tx => {
      const amtStr = String(tx.amount || '').replace(/[^0-9.]/g, '');
      const num = parseFloat(amtStr) || 0;
      const isTopup = tx.type?.toLowerCase().includes('top') || tx.type?.toLowerCase().includes('credit') || tx.type?.toLowerCase().includes('deposit') || String(tx.amount || '').startsWith('+');
      const isDeduction = tx.type?.toLowerCase().includes('debit') || tx.type?.toLowerCase().includes('rent') || tx.type?.toLowerCase().includes('clearance') || tx.type?.toLowerCase().includes('invoice') || tx.type?.toLowerCase().includes('deduct') || String(tx.amount || '').startsWith('-');

      if (isTopup) {
        allTimeTopups += num;
        allTimeTopupsCount++;
        if (isTransactionToday(tx.date)) {
          topupsToday += num;
          topupsTodayCount++;
        }
      } else if (isDeduction) {
        allTimeDeductions += num;
        allTimeDeductionsCount++;
        if (isTransactionToday(tx.date)) {
          deductionsToday += num;
          deductionsTodayCount++;
        }
      }
    });

    return {
      id: d.id,
      name: d.name,
      phone: d.phone,
      city: d.city,
      status: d.status,
      vehicle: d.vehicle || { registration: 'Unassigned', model: '—', type: '—' },
      deal: d.deal || {},
      wallet: {
        ...w,
        postedBalance: Number(w.postedBalance !== undefined ? w.postedBalance : spendable),
        activeHolds: Number(w.activeHolds || 0),
        spendableBalance: spendable,
        lowBalanceThreshold: threshold,
        outstandingDues: outstanding,
        walletDues,
        pendingInvoiceDues: Math.round(matchingPendingInvoices.reduce((s, i) => s + i.balanceDue, 0) * 100) / 100,
        pendingInvoices: matchingPendingInvoices,
        pendingDepositDues: Math.round(pendingDepositDues * 100) / 100,
        pendingDepositLeases,
        escrowHeld: Math.round(escrowHeld * 100) / 100,
        autoTopup: w.autoTopup !== undefined ? w.autoTopup : true,
        status: statusComputed,
        lastTopup: w.lastTopup || '18 Aug 2026 · ₹1,200 (UPI)',
        recentTransactions: w.recentTransactions || []
      }
    };
  });

  let filtered = list;
  if (status && status !== 'all') {
    const sLower = status.toLowerCase();
    filtered = filtered.filter(d => d.wallet.status.toLowerCase().includes(sLower));
  }

  if (search && search.trim() !== '') {
    const q = search.trim().toLowerCase();
    filtered = filtered.filter(d =>
      d.name.toLowerCase().includes(q) ||
      d.phone.toLowerCase().includes(q) ||
      (d.vehicle?.registration && d.vehicle.registration.toLowerCase().includes(q)) ||
      (d.vehicle?.model && d.vehicle.model.toLowerCase().includes(q))
    );
  }

  res.json({
    success: true,
    data: {
      metrics: {
        totalWallets,
        activeWallets,
        healthyCount,
        healthyBalance,
        lowBalanceCount,
        breachedCount,
        breachedOutstanding,
        totalBalance,
        topupsToday,
        topupsTodayCount,
        deductionsToday,
        deductionsTodayCount,
        allTimeTopups,
        allTimeTopupsCount,
        allTimeDeductions,
        allTimeDeductionsCount
      },
      drivers: filtered
    }
  });
});

// GET /api/drivers/:id - Single Driver 360° Profile
router.get('/:id', (req, res) => {
  const { id } = req.params;
  const data = readDriversData();
  const driver = (data.drivers || []).find(d => d.id === id);

  if (!driver) {
    return res.status(404).json({ success: false, message: 'Driver not found.' });
  }

  res.json({
    success: true,
    data: withoutSecrets(driver)
  });
});

// PUT /api/drivers/:id - Edit the driver master/profile record
router.put('/:id', (req, res) => {
  const { id } = req.params;
  const input = req.body || {};
  const data = readDriversData();
  const index = (data.drivers || []).findIndex(d => d.id === id);

  if (index === -1) {
    return res.status(404).json({ success: false, message: 'Driver not found.' });
  }

  const driver = data.drivers[index];
  const previousRegistration = driver.vehicle?.registration || '';
  const has = (field) => Object.prototype.hasOwnProperty.call(input, field);
  const clean = (value) => String(value ?? '').trim();
  const previousPhone = driver.phone;
  const nextPhone = has('phone') ? clean(input.phone) : driver.phone;
  const nextAltPhone = has('altPhone') ? clean(input.altPhone) : driver.altPhone;

  if (has('phone')) {
    const phone10 = normalizePhone10(nextPhone);
    if (phone10.length < 10) {
      return res.status(400).json({ success: false, message: 'Please enter a valid 10-digit mobile number.' });
    }
    const owner = findPhoneOwner(data.drivers, nextPhone, driver);
    if (owner) {
      return res.status(409).json({
        success: false,
        message: `Driver already exists: ${owner.name} (${owner.id}) is already registered with mobile number ${nextPhone}.`
      });
    }
  }

  if (has('altPhone') && nextAltPhone) {
    const alt10 = normalizePhone10(nextAltPhone);
    if (alt10.length < 10) {
      return res.status(400).json({ success: false, message: 'Please enter a valid 10-digit alternate mobile number.' });
    }
    if (alt10 === normalizePhone10(nextPhone)) {
      return res.status(400).json({ success: false, message: 'Alternate mobile number cannot be the same as primary mobile number.' });
    }
    const altOwner = findPhoneOwner(data.drivers, nextAltPhone, driver);
    if (altOwner) {
      return res.status(409).json({
        success: false,
        message: `Driver already exists: ${altOwner.name} (${altOwner.id}) is already registered with number ${nextAltPhone}.`
      });
    }
  }

  if (has('name') && clean(input.name)) driver.name = clean(input.name);
  if (has('email')) driver.email = clean(input.email).toLowerCase();
  if (has('phone')) driver.phone = clean(input.phone);
  if (has('altPhone')) driver.altPhone = clean(input.altPhone);
  if (has('city')) {
    driver.city = clean(input.city);
    driver.location = clean(input.city);
  }
  if (has('photoUrl')) driver.photo = input.photoUrl || '';
  if (has('shiftType')) driver.shiftType = input.shiftType || '';
  if (has('coDriver')) driver.coDriver = input.coDriver ? clean(input.coDriver) : null;

  driver.kyc = driver.kyc || {};
  ['dob', 'gender', 'fatherName', 'aadhaar', 'panCard', 'drivingLicence', 'dlExpiry', 'dlCategory', 'policeVerification', 'address'].forEach((field) => {
    if (has(field)) driver.kyc[field] = clean(input[field]);
  });
  if (has('panCard')) driver.kyc.panCard = clean(input.panCard).toUpperCase();
  if (has('drivingLicence')) driver.kyc.drivingLicence = clean(input.drivingLicence).toUpperCase();
  if (has('kycReviewStatus') && clean(input.kycReviewStatus)) driver.kyc.status = clean(input.kycReviewStatus);
  if (has('emergencyContact')) {
    const relation = clean(input.emergencyRelation);
    driver.kyc.emergencyContact = clean(input.emergencyContact) + (relation ? ` (${relation})` : '');
  }
  if (has('referenceName') || has('referencePhone') || has('referenceRelation') || has('referenceAddress')) {
    driver.kyc.reference = clean(input.referenceName) ? {
      name: clean(input.referenceName),
      phone: clean(input.referencePhone),
      relation: clean(input.referenceRelation),
      address: clean(input.referenceAddress) || driver.city || ''
    } : null;
  }

  if (has('leaseAssigned')) {
    if (input.leaseAssigned === true) {
      const agreedRate = clean(input.agreedRate);
      const securityDeposit = clean(input.securityDeposit);
      driver.deal = {
        ...(driver.deal || {}),
        type: clean(input.rentalModel),
        rate: agreedRate && !agreedRate.startsWith('₹') && /^[\d,.]+$/.test(agreedRate) ? `₹${agreedRate} / day` : agreedRate,
        deposit: securityDeposit && !securityDeposit.startsWith('₹') ? `₹${securityDeposit} (Secured in Escrow)` : securityDeposit,
        frequency: clean(input.billingFrequency),
        taxRule: clean(input.taxRule),
        contractMonths: Number(input.contractMonths) || 0,
        agreementVersion: clean(input.agreementVersion),
        agreementSigned: input.agreementSigned === true,
        depositReceipt: clean(input.depositReceipt),
        depositStatus: clean(input.depositStatus) || 'Unassigned',
        handoverOdometer: clean(input.handoverOdometer),
        handoverStatus: driver.deal?.handoverStatus || 'Completed & QC Inspected'
      };
    } else {
      driver.deal = null;
    }
  }

  if (has('vehicleRegistration')) {
    if (clean(input.vehicleRegistration)) {
      driver.vehicle = {
        registration: clean(input.vehicleRegistration).toUpperCase(),
        model: clean(input.vehicleModel) || 'WagonR H3 CNG',
        type: clean(input.vehicleType) || 'CNG',
        status: 'Assigned 1:1'
      };
      driver.status = 'On Duty';
    } else {
      driver.vehicle = null;
      if (driver.status === 'On Duty') driver.status = 'Ready';
    }
  }

  if (Array.isArray(input.documents)) {
    if (input.replaceDocuments) {
      const uploadedById = new Map(input.documents.map(doc => [doc.id, doc]));
      const textOnlyPlaceholders = (driver.documents || []).filter(
        doc => !doc.fileUrl && !uploadedById.has(doc.id)
      );
      driver.documents = [...input.documents, ...textOnlyPlaceholders];
    } else if (input.documents.length > 0) {
      const existingById = new Map((driver.documents || []).map(doc => [doc.id, doc]));
      input.documents.forEach(doc => existingById.set(doc.id, doc));
      driver.documents = Array.from(existingById.values());
    }
  }

  data.summary = data.summary || {};
  data.summary.totalDrivers = data.drivers.length;
  data.summary.onDuty = data.drivers.filter(d => d.status === 'On Duty').length;
  data.summary.onLeave = data.drivers.filter(d => d.status === 'On Leave').length;
  data.summary.suspended = data.drivers.filter(d => d.status === 'Suspended').length;
  data.summary.ready = data.drivers.filter(d => d.status === 'Ready').length;
  data.summary.unassigned = data.drivers.filter(d => !d.vehicle).length;

  writeDriversData(data);
  if (has('phone')) updatePhoneInLinkedRecords(previousPhone, driver.phone);
  syncVehicleAssignmentInFleet(driver, previousRegistration);

  return res.json({
    success: true,
    message: `Driver ${driver.name} profile updated successfully.`,
    data: withoutSecrets(driver),
    driver: withoutSecrets(driver)
  });
});

// PUT /api/drivers/:id/status - Update driver duty status
router.put('/:id/status', (req, res) => {
  const { id } = req.params;
  const { status, reason } = req.body;

  const validStatuses = ['On Duty', 'On Leave', 'Suspended', 'Ready', 'Unassigned'];
  if (!status || !validStatuses.includes(status)) {
    return res.status(400).json({ success: false, message: `Invalid status. Must be one of: ${validStatuses.join(', ')}` });
  }

  const data = readDriversData();
  const index = (data.drivers || []).findIndex(d => d.id === id);
  if (index === -1) {
    return res.status(404).json({ success: false, message: 'Driver not found.' });
  }

  data.summary = data.summary || {};
  data.drivers[index].status = status;
  if (reason) {
    data.drivers[index].shift = reason;
  }

  // Recalculate summary metrics
  const activeCount = data.drivers.filter(d => d.status === 'On Duty').length;
  const leaveCount = data.drivers.filter(d => d.status === 'On Leave').length;
  const suspendedCount = data.drivers.filter(d => d.status === 'Suspended').length;
  data.summary.onDuty = activeCount;
  data.summary.onLeave = leaveCount;
  data.summary.suspended = suspendedCount;

  writeDriversData(data);

  res.json({
    success: true,
    message: `Driver status successfully updated to ${status}.`,
    data: withoutSecrets(data.drivers[index])
  });
});

// POST /api/drivers/:id/reset-login - Clear a forgotten portal password. The driver then sets a new one.
router.post('/:id/reset-login', (req, res) => {
  const data = readDriversData();
  const driver = (data.drivers || []).find(d => d.id === req.params.id);
  if (!driver) {
    return res.status(404).json({ success: false, message: 'Driver not found.' });
  }
  delete driver.password;
  delete driver.pin;
  driver.sessions = [];
  driver.isRegistered = false;
  writeDriversData(data);
  return res.json({
    success: true,
    message: `${driver.name} can now set a new password from the driver sign-in page.`,
    data: withoutSecrets(driver)
  });
});

// Shared wallet top-up + FIFO settlement helper (used by admin topup & driver UPI/Razorpay demo topup)
function handleWalletTopup(req, res, {
  defaultMethod = 'Admin Credit Voucher',
  defaultReferencePrefix = 'ADM-',
  txType = 'Wallet Top-up',
  maxAmount = null,
  isGatewayDemo = false
} = {}) {
  const { id } = req.params;
  const body = req.body || {};
  const {
    amount,
    paymentMode = 'UPI',
    upiId = '',
    razorpayPaymentId = '',
    method,
    reference
  } = body;

  const numAmount = roundMoney(amount);
  if (!Number.isFinite(numAmount) || numAmount <= 0) {
    return res.status(400).json({ success: false, message: 'Amount must be greater than zero.' });
  }
  if (maxAmount && numAmount > maxAmount) {
    return res.status(400).json({
      success: false,
      message: `Single wallet recharge cannot exceed ₹${maxAmount.toLocaleString('en-IN')}.`
    });
  }

  const data = readDriversData();
  const index = (data.drivers || []).findIndex(d => d.id === id);
  if (index === -1) {
    return res.status(404).json({ success: false, message: 'Driver not found.' });
  }

  const driver = data.drivers[index];
  if (!driver.wallet) {
    driver.wallet = { postedBalance: 0, activeHolds: 0, spendableBalance: 0, status: 'Healthy', recentTransactions: [] };
  }

  const normalizedMode = ['UPI', 'Card', 'NetBanking'].includes(paymentMode) ? paymentMode : 'UPI';
  const cleanUpi = normalizedMode === 'UPI' && String(upiId || '').trim() ? ` · ${String(upiId).trim()}` : '';
  const payMethod = method || (isGatewayDemo ? `Razorpay (${normalizedMode} Demo)${cleanUpi}` : defaultMethod);
  const payReference = String(razorpayPaymentId || reference || '').trim() || `${defaultReferencePrefix}${isGatewayDemo ? uniqueSuffix() : Date.now()}`;

  const dateStr = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) + ', ' + new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });

  const newTopupTxn = {
    id: `WTX-${uniqueSuffix()}`,
    date: dateStr,
    type: txType,
    amount: `+₹${numAmount.toLocaleString('en-IN')}`,
    category: 'credit',
    method: `${payMethod} (${payReference})`,
    status: 'Success'
  };

  const balFormat = (val) => {
    const rounded = Math.round((Number(val) || 0) * 100) / 100;
    const sign = rounded > 0 ? '+ ' : rounded < 0 ? '- ' : '';
    return `${sign}₹${Math.abs(rounded).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };
  const fmtDispDate = (raw) => {
    const s = String(raw || '').slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      const [y, m, d] = s.split('-').map(Number);
      return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    }
    return new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  };

  driver.wallet.postedBalance = Math.round(((Number(driver.wallet.postedBalance) || 0) + numAmount) * 100) / 100;
  driver.wallet.spendableBalance = Math.round(((Number(driver.wallet.spendableBalance) || 0) + numAmount) * 100) / 100;

  const balAfterTopup = Math.round((Number(driver.wallet.spendableBalance) || 0) * 100) / 100;
  newTopupTxn.forDate = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  newTopupTxn.balanceAfter = balFormat(balAfterTopup);

  driver.wallet.recentTransactions = [newTopupTxn, ...(driver.wallet.recentTransactions || [])];
  if (Array.isArray(driver.wallet.transactionHistory)) {
    driver.wallet.transactionHistory = [newTopupTxn, ...driver.wallet.transactionHistory];
  }
  driver.wallet.lastTopup = `${dateStr} · ₹${numAmount.toLocaleString('en-IN')}`;

  // FIFO Auto-Settlement: automatically cut oldest pending/partial invoices (Security Deposit & Lease)
  const pendingList = Array.isArray(driver.wallet.pendingLeases) ? driver.wallet.pendingLeases.map((p) => ({ ...p })) : [];
  const fifoEvents = [];
  let totalFifoCut = 0;
  let remainingUnpaidInvTotal = 0;
  let remainingPendingLeaseInvTotal = 0;

  try {
    const invoicesData = readJsonSafe(INVOICES_FILE, { summary: {}, invoices: [] });
    const leasesData = readJsonSafe(LEASES_FILE, { summary: {}, leases: [] });
    let invoicesModified = false;
    let leasesModified = false;

    const driverPendingInvoices = (invoicesData.invoices || [])
      .filter((inv) => {
        if (!matchesDriverRecord(driver, inv)) return false;
        if (inv.status === 'Paid' || inv.status === 'Waived') return false;
        const due = Number(
          inv.balanceDue !== undefined && inv.balanceDue !== null
            ? inv.balanceDue
            : (Number(inv.totalAmount) || 0) - (Number(inv.amountPaid) || 0)
        );
        return due > 0 && hasStartedCoveringLease(inv, leasesData.leases || [], driver);
      })
      .sort((a, b) => {
        const da = String(a.invoiceDate || a.startDate || '').slice(0, 10);
        const db = String(b.invoiceDate || b.startDate || '').slice(0, 10);
        if (da !== db) return da.localeCompare(db);
        const ca = String(a.createdAt || a.paidDate || '');
        const cb = String(b.createdAt || b.paidDate || '');
        if (ca !== cb) return ca.localeCompare(cb);
        return String(a.invoiceNumber || a.id || '').localeCompare(String(b.invoiceNumber || b.id || ''));
      });

    let availFifo = Math.max(0, Number(driver.wallet.spendableBalance || 0));

    driverPendingInvoices.forEach((inv, idx) => {
      const due = Math.max(
        0,
        Math.round(
          (inv.balanceDue !== undefined && inv.balanceDue !== null
            ? Number(inv.balanceDue)
            : (Number(inv.totalAmount) || 0) - (Number(inv.amountPaid) || 0)) * 100
        ) / 100
      );
      if (due <= 0) return;

      const applied = availFifo > 0 ? Math.round(Math.min(availFifo, due) * 100) / 100 : 0;
      const newBalDue = Math.max(0, Math.round((due - applied) * 100) / 100);

      if (applied > 0) {
        availFifo = Math.round((availFifo - applied) * 100) / 100;
        driver.wallet.spendableBalance = Math.round((Number(driver.wallet.spendableBalance || 0) - applied) * 100) / 100;
        driver.wallet.postedBalance = Math.round((Number(driver.wallet.postedBalance || 0) - applied) * 100) / 100;
        totalFifoCut = Math.round((totalFifoCut + applied) * 100) / 100;

        inv.amountPaid = Math.round(((Number(inv.amountPaid) || 0) + applied) * 100) / 100;
        inv.balanceDue = newBalDue;
        inv.status = newBalDue <= 0 ? 'Paid' : 'Partially Paid';
        inv.paymentMethod = 'Driver Spendable Wallet';
        if (newBalDue <= 0) {
          inv.paidDate = new Date().toISOString();
        }
        const txId = `WTX-FIFO-${uniqueSuffix()}${idx}`;
        const receiptId = `RCP-FIFO-${uniqueSuffix()}${idx}`;
        inv.paymentHistory = Array.isArray(inv.paymentHistory) ? inv.paymentHistory : [];
        inv.paymentHistory.push({
          id: `PMT-FIFO-${uniqueSuffix()}${idx}`,
          receiptNumber: receiptId,
          date: new Date().toISOString(),
          amount: applied,
          method: 'Driver Spendable Wallet (FIFO Auto-Debit)',
          reference: txId,
          balanceRemaining: newBalDue,
          collectedBy: 'Wallet Top-up FIFO'
        });
        invoicesModified = true;

        const isDepositInv = inv.source === 'escrow-deposit' || /security deposit/i.test(String(inv.notes || ''));
        const invNo = inv.invoiceNumber || inv.id;

        if (isDepositInv) {
          const lease = (leasesData.leases || []).find(
            (l) => (inv.leaseId && l.id === inv.leaseId) || (inv.leaseNumber && l.leaseNumber === inv.leaseNumber)
          );
          if (lease) {
            lease.depositPaid = inv.amountPaid;
            lease.depositPending = newBalDue;
            lease.depositStatus = newBalDue <= 0 ? 'Held in Escrow' : 'Pending';
            const canAutoActivate =
              newBalDue <= 0 &&
              lease.agreementSigned !== false &&
              (lease.status === 'Pending Activation' || (lease.status !== 'Ended' && lease.status !== 'Terminated' && lease.status !== 'Expired'));
            if (canAutoActivate && lease.status !== 'Active') {
              lease.status = 'Active';
              lease.activatedAt = new Date().toISOString();
            }
            if (driver.deal && (driver.deal.leaseNumber === lease.leaseNumber || driver.deal.leaseId === lease.id)) {
              driver.deal.depositStatus = lease.depositStatus;
              if (lease.status === 'Active') {
                driver.deal.leaseStatus = 'Active';
              }
            }
            if (lease.status === 'Active' && lease.vehicleRegistration) {
              driver.vehicle = {
                registration: lease.vehicleRegistration,
                model: lease.vehicleModel || driver.vehicle?.model || '',
                type: lease.vehicleType || driver.vehicle?.type || 'CNG',
                status: 'Assigned 1:1'
              };
              if (driver.status !== 'On Leave' && driver.status !== 'Suspended') {
                driver.status = 'On Duty';
              }
              syncVehicleAssignmentInFleet(driver);
            }
            leasesModified = true;
          }
        } else {
          // Reduce matching pendingLease entry so FIFO stays synchronized
          const pMatch = findPendingItem(pendingList, inv);
          if (pMatch) {
            const pDue = Number(pMatch.pendingAmount) || 0;
            const pApplied = Math.min(applied, pDue);
            pMatch.paidAmount = Math.round(((Number(pMatch.paidAmount) || 0) + pApplied) * 100) / 100;
            pMatch.pendingAmount = Math.max(0, Math.round((pDue - pApplied) * 100) / 100);
          }

          const lease = (leasesData.leases || []).find(
            (l) => (inv.leaseId && l.id === inv.leaseId) || (inv.leaseNumber && l.leaseNumber === inv.leaseNumber)
          );
          if (lease) {
            lease.walletDeducted = Math.round(((Number(lease.walletDeducted) || 0) + applied) * 100) / 100;
            lease.walletPending = newBalDue;
            lease.walletChargeApplied = lease.walletDeducted > 0;
            lease.walletChargeStatus = newBalDue <= 0 ? 'Paid from Wallet' : 'Partially Paid';
            leasesModified = true;
          }
        }

        const fifoTxn = {
          id: txId,
          date: `${dateStr} · Auto-FIFO`,
          forDate: fmtDispDate(inv.invoiceDate || inv.startDate),
          type: isDepositInv
            ? `Security Deposit FIFO Auto-Debit (${invNo})`
            : `Lease Invoice FIFO Auto-Debit (${invNo})`,
          amount: `-₹${applied.toLocaleString('en-IN')}`,
          category: 'debit',
          method:
            `${inv.vehicleRegistration || 'Fleet'} · ${invNo}` +
            (newBalDue > 0 ? ` (₹${applied.toLocaleString('en-IN')} cut · ₹${newBalDue.toLocaleString('en-IN')} remaining)` : ' (Settled in full)'),
          balanceAfter: balFormat(driver.wallet.spendableBalance),
          status: newBalDue > 0 ? 'Partial' : 'Settled'
        };

        driver.wallet.recentTransactions = [fifoTxn, ...(driver.wallet.recentTransactions || [])];
        if (Array.isArray(driver.wallet.transactionHistory)) {
          driver.wallet.transactionHistory = [fifoTxn, ...driver.wallet.transactionHistory];
        }
        const activatedNote = isDepositInv && newBalDue <= 0 ? ' · Lease Auto-Activated' : '';
        fifoEvents.push(`${invNo}: ₹${applied.toLocaleString('en-IN')} cut${newBalDue > 0 ? `, ₹${newBalDue.toLocaleString('en-IN')} remaining` : ' (Paid)'}${activatedNote}`);
      }

      if (newBalDue > 0) {
        remainingUnpaidInvTotal = Math.round((remainingUnpaidInvTotal + newBalDue) * 100) / 100;
        if (inv.source !== 'escrow-deposit') {
          remainingPendingLeaseInvTotal = Math.round((remainingPendingLeaseInvTotal + newBalDue) * 100) / 100;
        }
      }
    });

    // Clear any leftover un-invoiced legacy pendingLeases items in FIFO order if wallet balance still remains
    const nextPendingList = [];
    for (const pItem of pendingList) {
      const pDue = Math.max(0, Math.round((Number(pItem.pendingAmount) || 0) * 100) / 100);
      if (pDue <= 0) continue;
      if (!pItem.invoiceNumber && availFifo > 0) {
        const applied = Math.round(Math.min(availFifo, pDue) * 100) / 100;
        const pRem = Math.max(0, Math.round((pDue - applied) * 100) / 100);
        availFifo = Math.round((availFifo - applied) * 100) / 100;
        driver.wallet.spendableBalance = Math.round((Number(driver.wallet.spendableBalance || 0) - applied) * 100) / 100;
        driver.wallet.postedBalance = Math.round((Number(driver.wallet.postedBalance || 0) - applied) * 100) / 100;
        totalFifoCut = Math.round((totalFifoCut + applied) * 100) / 100;
        pItem.paidAmount = Math.round(((Number(pItem.paidAmount) || 0) + applied) * 100) / 100;
        pItem.pendingAmount = pRem;
        const lease = (leasesData.leases || []).find(
          (l) => (pItem.leaseId && l.id === pItem.leaseId) || (pItem.leaseNumber && l.leaseNumber === pItem.leaseNumber)
        );
        if (lease) {
          lease.walletDeducted = pItem.paidAmount;
          lease.walletPending = pRem;
          lease.walletChargeStatus = pRem <= 0 ? 'Paid from Wallet' : 'Partially Paid';
          leasesModified = true;
        }
      }
      if (pItem.pendingAmount > 0) {
        nextPendingList.push(pItem);
      }
    }

    driver.wallet.pendingLeases = nextPendingList;
    const legacyPendingTotal = nextPendingList.reduce((sum, p) => sum + (Number(p.pendingAmount) || 0), 0);
    driver.wallet.pendingLeaseDues = Math.max(remainingPendingLeaseInvTotal, Math.round(legacyPendingTotal * 100) / 100);
    driver.wallet.outstandingDues = Math.max(remainingUnpaidInvTotal, driver.wallet.pendingLeaseDues);

    if (invoicesModified) {
      recalculateInvoicesSummary(invoicesData);
      writeJsonSafe(INVOICES_FILE, invoicesData);
    }
    if (leasesModified) {
      const leaseList = leasesData.leases || [];
      leasesData.summary = leasesData.summary || {};
      leasesData.summary.totalLeases = leaseList.length;
      leasesData.summary.activeLeases = leaseList.filter((l) => l.status === 'Active').length;
      leasesData.summary.pendingActivation = leaseList.filter((l) => l.status?.toLowerCase().includes('pending')).length;
      leasesData.summary.endedLeases = leaseList.filter((l) => l.status === 'Ended' || l.status === 'Expired').length;
      leasesData.summary.fixedLeases = leaseList.filter((l) => l.dealType === 'Fixed Lease').length;
      leasesData.summary.revenueShareLeases = leaseList.filter((l) => l.dealType === 'Revenue Share').length;
      leasesData.summary.totalEscrowDeposits = leaseList
        .filter((l) => l.depositStatus === 'Held in Escrow')
        .reduce((sum, l) => sum + (Number(l.depositPaid || l.securityDeposit) || 0), 0);
      leasesData.summary.pendingEscrowDeposits = leaseList
        .filter((l) => l.depositStatus === 'Pending')
        .reduce((sum, l) => sum + (Number(l.depositPending ?? l.securityDeposit) || 0), 0);
      writeJsonFile(LEASES_FILE, leasesData);
    }
  } catch (fifoErr) {
    // Nothing may be saved half-way: the caller gets an error and all files stay as they were.
    throw new Error('Wallet top-up could not settle the pending invoices', { cause: fifoErr });
  }

  const finalSpendable = Number(driver.wallet.spendableBalance || 0);
  const finalOutstanding = Number(driver.wallet.outstandingDues || 0);
  if (finalOutstanding > 0) {
    driver.wallet.status = (driver.wallet.pendingLeases || []).length > 0 ? 'Pending Lease' : 'Pending Payment';
  } else if (finalSpendable > 500) {
    driver.wallet.status = 'Healthy';
  } else if (finalSpendable > 0) {
    driver.wallet.status = 'Low Balance';
  } else {
    driver.wallet.status = 'Zero Balance';
  }

  if (totalFifoCut > 0) {
    driver.wallet.lastTopup = `${dateStr} · +₹${numAmount.toLocaleString('en-IN')} (${fifoEvents.join('; ')})`;
  }

  writeDriversData(data);

  const sourceLabel = isGatewayDemo ? ` via Razorpay (${normalizedMode} Demo)` : '';
  return res.json({
    success: true,
    message: totalFifoCut > 0
      ? `₹${numAmount.toLocaleString('en-IN')} added${sourceLabel} & ₹${totalFifoCut.toLocaleString('en-IN')} auto-deducted via FIFO (${fifoEvents.join('; ')}).`
      : `₹${numAmount.toLocaleString('en-IN')} successfully credited${sourceLabel} to ${driver.name}'s wallet.`,
    data: withoutSecrets(driver),
    ...(isGatewayDemo
      ? { gateway: 'razorpay-demo', paymentMode: normalizedMode, paymentRef: payReference, autoSettledAmount: totalFifoCut }
      : {})
  });
}

// POST /api/drivers/:id/wallet/topup - Admin Wallet Credit / Top-Up & Outstanding Clearance
router.post('/:id/wallet/topup', (req, res) => handleWalletTopup(req, res, {
  defaultMethod: 'Admin Credit Voucher',
  defaultReferencePrefix: 'ADM-',
  txType: 'Wallet Top-up'
}));

// POST /api/drivers/:id/wallet/topup-razorpay-demo - Driver Self-Service UPI / Razorpay Wallet Recharge (Demo)
router.post('/:id/wallet/topup-razorpay-demo', (req, res) => handleWalletTopup(req, res, {
  defaultReferencePrefix: 'pay_RZP_DEMO_',
  txType: 'Wallet Top-up (UPI / Razorpay)',
  maxAmount: 100000,
  isGatewayDemo: true
}));

// A deposit invoice paid from the wallet also has to show as paid on its lease.
function recordDepositPayments(driver, depositInvoices) {
  const leasesData = readJsonFile(LEASES_FILE, { summary: {}, leases: [] });
  for (const inv of depositInvoices) {
    const lease = (leasesData.leases || []).find(
      l => (inv.leaseId && l.id === inv.leaseId) || (inv.leaseNumber && l.leaseNumber === inv.leaseNumber)
    );
    if (!lease) continue;
    lease.depositPaid = inv.amountPaid;
    lease.depositPending = inv.balanceDue;
    lease.depositStatus = inv.balanceDue <= 0 ? 'Held in Escrow' : 'Pending';
    if (driver.deal && driver.deal.leaseId === lease.id) driver.deal.depositStatus = lease.depositStatus;
  }
  writeJsonFile(LEASES_FILE, leasesData);
}

// POST /api/drivers/:id/wallet/deduct - Deduct Money from Driver Wallet (General Charge or Pending Invoice Settlement)
router.post('/:id/wallet/deduct', (req, res) => {
  const { id } = req.params;
  const {
    amount,
    category = 'Lease / Rental Charge',
    reason = '',
    reference = '',
    invoiceId = ''
  } = req.body || {};

  const numAmount = roundMoney(amount);
  if (!numAmount || numAmount <= 0) {
    return res.status(400).json({ success: false, message: 'Deduction amount must be greater than zero.' });
  }

  const data = readDriversData();
  const index = (data.drivers || []).findIndex(d => d.id === id);
  if (index === -1) {
    return res.status(404).json({ success: false, message: 'Driver not found.' });
  }

  const driver = data.drivers[index];
  if (!driver.wallet) {
    driver.wallet = { postedBalance: 0, activeHolds: 0, spendableBalance: 0, outstandingDues: 0, status: 'Zero Balance', recentTransactions: [] };
  }

  const txnId = `WTX-DED-${uniqueSuffix()}`;

  let settledInvoiceSummary = '';
  if (invoiceId || category === 'Pending Invoice Settlement') {
    const invoicesData = readJsonSafe(INVOICES_FILE, { summary: {}, invoices: [] });
    let remainingToApply = numAmount;
    const targetInvoices = (invoicesData.invoices || []).filter(inv => {
      if (inv.status === 'Paid' || inv.status === 'Waived') return false;
      const due = Number(inv.balanceDue !== undefined ? inv.balanceDue : (inv.totalAmount - (inv.amountPaid || 0)));
      if (due <= 0) return false;
      if (!matchesDriverRecord(driver, inv)) return false;
      return !invoiceId || inv.id === invoiceId || inv.invoiceNumber === invoiceId;
    });
    if (invoiceId && targetInvoices.length === 0) {
      return res.status(400).json({ success: false, message: 'This invoice has no balance due for this driver.' });
    }

    const settledNums = [];
    const paidDepositInvoices = [];
    for (const inv of targetInvoices) {
      if (remainingToApply <= 0) break;
      const due = invoiceDue(inv);
      const applied = Math.min(remainingToApply, due);
      const newPaid = Math.round(((Number(inv.amountPaid) || 0) + applied) * 100) / 100;
      const newDue = Math.max(0, Math.round((inv.totalAmount - newPaid) * 100) / 100);
      inv.amountPaid = newPaid;
      inv.balanceDue = newDue;
      inv.status = newDue <= 0 ? 'Paid' : 'Partially Paid';
      inv.paymentMethod = 'Driver Wallet (Admin Deduct)';
      if (newDue <= 0) inv.paidDate = new Date().toISOString();
      inv.paymentHistory = Array.isArray(inv.paymentHistory) ? inv.paymentHistory : [];
      inv.paymentHistory.push({
        receiptNumber: `RCP-DED-${uniqueSuffix()}`,
        date: new Date().toISOString(),
        amount: applied,
        paymentMethod: 'Driver Wallet (Admin Deduct)',
        reference: txnId,
        balanceRemaining: newDue,
        status: newDue <= 0 ? 'Full Settlement' : 'Partial Payment',
        collectedBy: 'Finance / Admin Desk'
      });
      reduceWalletDues(driver.wallet, inv, applied);
      if (inv.source === 'escrow-deposit') paidDepositInvoices.push(inv);
      remainingToApply = Math.round((remainingToApply - applied) * 100) / 100;
      settledNums.push(`${inv.invoiceNumber || inv.id} (₹${applied.toLocaleString('en-IN')})`);
    }

    if (settledNums.length > 0) {
      recalculateInvoicesSummary(invoicesData);
      writeJsonSafe(INVOICES_FILE, invoicesData);
      settledInvoiceSummary = settledNums.join(', ');
    }
    if (paidDepositInvoices.length > 0) recordDepositPayments(driver, paidDepositInvoices);
  }

  const txnType = reason.trim() || (settledInvoiceSummary ? `Wallet Deduction · ${settledInvoiceSummary}` : category);
  const methodDetail = reference.trim()
    ? `${category} (${reference.trim()})`
    : (settledInvoiceSummary ? `Applied to ${settledInvoiceSummary}` : category);

  postWalletDeduction(driver, { id: txnId, amount: numAmount, type: txnType, method: methodDetail });
  writeDriversData(data);

  res.json({
    success: true,
    message: settledInvoiceSummary
      ? `₹${numAmount.toLocaleString('en-IN')} deducted from ${driver.name}'s wallet and applied to ${settledInvoiceSummary}.`
      : `₹${numAmount.toLocaleString('en-IN')} deducted from ${driver.name}'s wallet.`,
    data: withoutSecrets(driver)
  });
});

// POST /api/drivers - Onboard new driver with full account details
router.post('/', (req, res) => {
  const {
    name,
    email = '',
    phone,
    altPhone = '',
    city = '',
    address = '',
    emergencyContact = '',
    emergencyRelation = '',
    referenceName = '',
    referencePhone = '',
    referenceRelation = '',
    referenceAddress = '',
    drivingLicence,
    dlExpiry = '',
    dlCategory = '',
    aadhaar = '',
    panCard = '',
    policeVerification = 'Pending Review',
    kycReviewStatus = 'Submitted',
    leaseAssigned = false,
    rentalModel = '',
    agreedRate = '',
    securityDeposit = '',
    contractMonths = 0,
    billingFrequency = '',
    taxRule = '',
    shiftType = '',
    coDriver = '',
    agreementVersion = '',
    agreementSigned = false,
    depositReceipt = '',
    depositStatus = 'Unassigned',
    handoverOdometer = '',
    vehicleRegistration = '',
    vehicleModel = 'WagonR H3 CNG',
    vehicleType = 'CNG',
    initialBalance = 0,
    photoUrl = '',
    dob = '',
    gender = '',
    fatherName = '',
    documents = []
  } = req.body;

  if (!name || !phone || !drivingLicence) {
    return res.status(400).json({ success: false, message: 'Name, mobile phone, and Driving Licence are required.' });
  }

  const data = readDriversData();
  const phone10 = normalizePhone10(phone);
  if (phone10.length < 10) {
    return res.status(400).json({ success: false, message: 'Please enter a valid 10-digit mobile number.' });
  }
  const phoneOwner = findPhoneOwner(data.drivers, phone);
  if (phoneOwner) {
    return res.status(409).json({
      success: false,
      message: `Driver already exists: ${phoneOwner.name} (${phoneOwner.id}) is already registered with mobile number ${phone.trim()}.`
    });
  }
  if (altPhone && String(altPhone).trim()) {
    const alt10 = normalizePhone10(altPhone);
    if (alt10.length < 10) {
      return res.status(400).json({ success: false, message: 'Please enter a valid 10-digit alternate mobile number.' });
    }
    if (alt10 === phone10) {
      return res.status(400).json({ success: false, message: 'Alternate mobile number cannot be the same as primary mobile number.' });
    }
    const altOwner = findPhoneOwner(data.drivers, altPhone);
    if (altOwner) {
      return res.status(409).json({
        success: false,
        message: `Driver already exists: ${altOwner.name} (${altOwner.id}) is already registered with alternate number ${altPhone.trim()}.`
      });
    }
  }
  const maxDriverNum = (data.drivers || []).reduce((max, d) => {
    const num = parseInt(String(d.id || '').replace(/[^0-9]/g, ''), 10);
    return Number.isFinite(num) && num > max ? num : max;
  }, 0);
  const newId = `drv-${(maxDriverNum + 1).toString().padStart(2, '0')}`;
  const hasLease = leaseAssigned === true;

  const assignedVehicle = vehicleRegistration && vehicleRegistration.trim() !== '' ? {
    registration: vehicleRegistration.trim().toUpperCase(),
    model: vehicleModel || 'WagonR H3 CNG',
    type: vehicleType || 'CNG',
    status: shiftType.includes('12-Hour') ? 'Shared Dual-Driver' : 'Assigned 1:1'
  } : null;

  const numInitial = Number(initialBalance) || 0;

  const newDriver = {
    id: newId,
    name: name.trim(),
    email: (email || '').trim().toLowerCase(),
    phone: phone.trim(),
    altPhone: altPhone.trim(),
    city: city.trim(),
    photo: photoUrl || '',
    mobileVerified: true,
    status: assignedVehicle ? 'On Duty' : 'Ready',
    rating: 5.0,
    shift: hasLease && shiftType.includes('12-Hour') 
      ? (shiftType.includes('Night') ? 'Night Shift: 06:00 PM - 06:00 AM' : 'Day Shift: 06:00 AM - 06:00 PM')
      : (hasLease ? '07:00 AM - 07:00 PM (Active)' : ''),
    shiftType: shiftType,
    coDriver: coDriver ? coDriver.trim() : null,
    location: city,
    vehicle: assignedVehicle,
    todayGross: '₹0',
    todayTrips: 0,
    wallet: (() => {
      const parsedRate = parseRupees(agreedRate) || 1000;
      const isCarAssigned = !!assignedVehicle && hasLease;
      const isZeroWallet = numInitial <= 0;
      const outstandingAmt = (isCarAssigned && isZeroWallet) ? parsedRate : 0;

      return {
        postedBalance: numInitial - outstandingAmt,
        activeHolds: 0,
        spendableBalance: Math.max(0, numInitial - outstandingAmt),
        outstandingDues: outstandingAmt,
        status: outstandingAmt > 0 ? 'Pending Payment' : (numInitial > 0 ? 'Healthy' : 'Zero Balance'),
        autoTopup: false,
        lastTopup: outstandingAmt > 0 
          ? `Zero Balance · Pending Car Rent ₹${outstandingAmt.toLocaleString('en-IN')}` 
          : (numInitial > 0 ? `Opening Balance: ₹${numInitial}` : 'Awaiting First Recharge'),
        recentTransactions: outstandingAmt > 0 ? [
          {
            id: `WTX-DUE-${uniqueSuffix()}`,
            date: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) + ', 10:00 AM',
            type: 'Vehicle Rental Allocation Due',
            amount: `-₹${outstandingAmt.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
            method: `Allocated Car: ${assignedVehicle.model} [${assignedVehicle.registration}]`,
            status: 'Outstanding Pending Payment'
          },
          {
            id: `WTX-${uniqueSuffix()}`,
            date: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) + ', 10:00 AM',
            type: 'Account Created',
            amount: '₹0.00',
            method: 'Zero Balance Onboarding',
            status: 'Pending First Recharge'
          }
        ] : (numInitial > 0 ? [
          {
            id: `WTX-${uniqueSuffix()}`,
            date: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) + ', 10:00 AM',
            type: 'Initial Deposit',
            amount: `+₹${numInitial.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
            method: 'Initial Credit',
            status: 'Success'
          }
        ] : [
          {
            id: `WTX-${uniqueSuffix()}`,
            date: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) + ', 10:00 AM',
            type: 'Account Created',
            amount: '₹0.00',
            method: 'System Onboarding',
            status: 'Ready for Recharge'
          }
        ])
      };
    })(),
    kyc: {
      dob: dob.trim(),
      gender: gender.trim(),
      fatherName: fatherName.trim(),
      aadhaar: aadhaar.trim(),
      aadhaarVerified: true,
      panCard: panCard ? panCard.trim().toUpperCase() : '',
      panVerified: true,
      drivingLicence: drivingLicence.trim().toUpperCase(),
      dlExpiry: dlExpiry.trim(),
      dlCategory: dlCategory.trim(),
      dlStatus: 'Valid',
      status: String(kycReviewStatus || 'Submitted').trim() || 'Submitted',
      policeVerification: policeVerification.trim(),
      emergencyContact: emergencyContact.trim() ? `${emergencyContact.trim()}${emergencyRelation ? ` (${emergencyRelation})` : ''}` : '',
      reference: referenceName.trim() ? {
        name: referenceName.trim(),
        phone: referencePhone.trim(),
        relation: referenceRelation,
        address: referenceAddress.trim() || city
      } : null,
      address: address.trim()
    },
    documents: (() => {
      let docList = Array.isArray(documents) ? [...documents] : [];
      const hasDl = docList.some(d => (d.category === 'dl' || d.type === 'dl' || String(d.type).toLowerCase().includes('licence')));
      if (!hasDl) {
        docList.unshift({
          id: `doc-dl-${newId}`,
          type: 'Driving Licence',
          category: 'dl',
          title: 'Commercial Motor Vehicle Driving Licence (LMV-TR)',
          docNumber: drivingLicence.trim().toUpperCase(),
          verified: true,
          issueDate: '2025-07-08',
          expiryDate: dlExpiry.trim() || '2047-04-08',
          uploadedAt: new Date().toISOString(),
          uploadedBy: 'Admin Authority',
          fileUrl: '',
          status: 'Verified'
        });
      }
      const hasAadhaar = docList.some(d => (d.category === 'aadhaar' || d.type === 'aadhaar' || String(d.type).toLowerCase().includes('aadhaar')));
      if (!hasAadhaar && aadhaar.trim()) {
        docList.unshift({
          id: `doc-adh-${newId}`,
          type: 'Aadhaar Card',
          category: 'aadhaar',
          title: 'UIDAI Aadhaar Biometric Card',
          docNumber: aadhaar.trim(),
          verified: true,
          issueDate: '2020-01-01',
          expiryDate: 'Lifetime / Valid',
          uploadedAt: new Date().toISOString(),
          uploadedBy: 'Admin Authority',
          fileUrl: '',
          status: 'Verified'
        });
      }
      if (panCard && !docList.some(d => (d.category === 'pan' || d.type === 'pan' || String(d.type).toLowerCase().includes('pan')))) {
        docList.push({
          id: `doc-pan-${newId}`,
          type: 'PAN Card',
          category: 'pan',
          title: 'Income Tax Permanent Account Number (PAN)',
          docNumber: panCard.trim().toUpperCase(),
          verified: true,
          issueDate: '2020-01-01',
          expiryDate: 'Lifetime / Valid',
          uploadedAt: new Date().toISOString(),
          uploadedBy: 'Admin Authority',
          fileUrl: '',
          status: 'Verified'
        });
      }
      return docList.map((d, idx) => ({
        id: d.id || `doc-${Date.now()}-${idx}`,
        type: d.type || (d.category === 'dl' ? 'Driving Licence' : d.category === 'aadhaar' ? 'Aadhaar Card' : d.category === 'pan' ? 'PAN Card' : 'KYC Document'),
        category: d.category || (String(d.type).toLowerCase().includes('dl') || String(d.type).toLowerCase().includes('licence') ? 'dl' : String(d.type).toLowerCase().includes('aadhaar') ? 'aadhaar' : String(d.type).toLowerCase().includes('pan') ? 'pan' : 'other'),
        title: d.title || `${d.type || 'KYC'} Document`,
        docNumber: d.docNumber || (d.category === 'dl' ? drivingLicence.trim().toUpperCase() : d.category === 'aadhaar' ? aadhaar.trim() : panCard ? panCard.trim().toUpperCase() : ''),
        issueDate: d.issueDate || '2020-01-01',
        expiryDate: d.expiryDate || (d.category === 'dl' ? (dlExpiry.trim() || '2047-04-08') : 'Lifetime / Valid'),
        verified: d.verified !== false,
        uploadedAt: d.uploadedAt || new Date().toISOString(),
        uploadedBy: d.uploadedBy || 'Admin Authority',
        fileUrl: d.fileUrl || '',
        fileName: d.fileName || '',
        mimeType: d.mimeType || '',
        fileSize: d.fileSize || '',
        status: d.status || 'Verified',
        notes: d.notes || '',
        source: d.source || 'Admin upload',
        extractedData: d.extractedData || undefined
      }));
    })(),
    deal: hasLease ? {
      type: rentalModel,
      rate: /^[\d,.]+$/.test(String(agreedRate)) ? `₹${agreedRate} / day` : String(agreedRate),
      deposit: /^[\d,.]+$/.test(String(securityDeposit)) ? `₹${securityDeposit} (Secured in Escrow)` : String(securityDeposit),
      frequency: billingFrequency,
      taxRule: taxRule,
      startDate: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
      contractMonths: Number(contractMonths) || 0,
      agreementVersion: agreementVersion,
      agreementSigned: agreementSigned,
      depositReceipt: depositReceipt,
      depositStatus: depositStatus,
      handoverOdometer: handoverOdometer,
      handoverStatus: 'Completed & QC Inspected'
    } : null,
    attendance: {
      presentDays: 1,
      leaveDays: 0,
      punctuality: '100%'
    }
  };

  data.summary = data.summary || {};
  data.drivers.unshift(newDriver);
  data.summary.totalDrivers = data.drivers.length;
  if (assignedVehicle) {
    data.summary.onDuty = (data.summary.onDuty || 0) + 1;
  }
  writeDriversData(data);
  syncVehicleAssignmentInFleet(newDriver);

  res.status(201).json({
    success: true,
    message: `Driver ${newDriver.name} successfully onboarded into platform registry.`,
    data: withoutSecrets(newDriver)
  });
});

// PUT /api/drivers/:id/vehicle - Assign or Unassign Vehicle to Driver
router.put('/:id/vehicle', (req, res) => {
  const { id } = req.params;
  const { vehicleRegistration, vehicleModel = 'WagonR H3 CNG', vehicleType = 'CNG' } = req.body;

  const data = readDriversData();
  const index = (data.drivers || []).findIndex(d => d.id === id);
  if (index === -1) {
    return res.status(404).json({ success: false, message: 'Driver not found.' });
  }

  const previousRegistration = data.drivers[index].vehicle?.registration || '';

  if (vehicleRegistration && vehicleRegistration.trim() !== '') {
    data.drivers[index].vehicle = {
      registration: vehicleRegistration.trim().toUpperCase(),
      model: vehicleModel,
      type: vehicleType,
      status: 'Assigned 1:1'
    };
    data.drivers[index].status = 'On Duty';

    // If driver's wallet is zero/empty, the car rental amount stays as outstanding pending payment
    const driver = data.drivers[index];
    if (!driver.wallet) {
      driver.wallet = { postedBalance: 0, spendableBalance: 0, activeHolds: 0, status: 'Zero Balance', recentTransactions: [] };
    }
    // A driver on a lease is billed through the lease invoices, so no extra rent is charged here.
    const rentRate = driver.deal?.leaseId ? 0 : parseRupees(driver.deal?.rate);
    const isNewVehicle = previousRegistration !== driver.vehicle.registration;
    if (isNewVehicle && driver.deal?.type && rentRate > 0 && (driver.wallet.spendableBalance || 0) <= 0) {
      driver.wallet.outstandingDues = (driver.wallet.outstandingDues || 0) + rentRate;
      driver.wallet.postedBalance = (driver.wallet.postedBalance || 0) - rentRate;
      driver.wallet.status = 'Pending Payment';
      const rentTxn = {
        id: `WTX-DUE-${uniqueSuffix()}`,
        date: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) + ', ' + new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
        type: 'Vehicle Rental Allocation Due',
        amount: `-₹${rentRate.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
        method: `Assigned Car: ${vehicleModel} [${vehicleRegistration}]`,
        status: 'Outstanding Pending Payment'
      };
      driver.wallet.recentTransactions = [rentTxn, ...(driver.wallet.recentTransactions || [])];
    }
  } else {
    data.drivers[index].vehicle = null;
    data.drivers[index].status = 'Ready';
  }

  writeDriversData(data);
  syncVehicleAssignmentInFleet(data.drivers[index], previousRegistration);

  res.json({
    success: true,
    message: vehicleRegistration ? `Vehicle ${vehicleRegistration} assigned to ${data.drivers[index].name}` : `Vehicle unassigned for ${data.drivers[index].name}`,
    data: withoutSecrets(data.drivers[index])
  });
});

// PUT /api/drivers/:id/today-vehicle - Admin allocates/swaps replacement vehicle for today
router.put('/:id/today-vehicle', (req, res) => {
  const { id } = req.params;
  const {
    vehicleRegistration,
    vehicleModel = 'TATA TIGOR EV XPRESS T',
    vehicleType = 'EV',
    reason = 'Daily replacement vehicle allocated by Fleet Admin',
    durationDays = 1
  } = req.body;

  const data = readDriversData();
  const index = (data.drivers || []).findIndex(d => d.id === id);
  if (index === -1) {
    return res.status(404).json({ success: false, message: 'Driver not found.' });
  }

  const driver = data.drivers[index];

  if (!vehicleRegistration || vehicleRegistration.trim() === '') {
    driver.todayVehicle = null;
    delete driver.temporaryAssignment;
    writeDriversData(data);
    return res.json({
      success: true,
      message: `Today's vehicle reset. Driver ${driver.name} is operating regular assigned car (${driver.vehicle?.registration || 'Unassigned'}).`,
      data: withoutSecrets(driver)
    });
  }

  const regUpper = vehicleRegistration.trim().toUpperCase();
  const todayObj = {
    registration: regUpper,
    model: vehicleModel,
    type: vehicleType,
    isTemporary: true,
    reason,
    durationDays: Number(durationDays) || 1,
    assignedAt: new Date().toISOString(),
    assignedBy: 'Fleet Admin Operations',
    status: 'Active for Today',
    originalVehicle: driver.vehicle ? { ...driver.vehicle } : null
  };

  driver.todayVehicle = todayObj;
  driver.temporaryAssignment = {
    assignmentId: `ASG-TODAY-${uniqueSuffix()}`,
    isTemporary: true,
    originalVehicle: driver.vehicle ? { ...driver.vehicle } : null,
    assignedVehicle: { registration: regUpper, model: vehicleModel, type: vehicleType },
    durationDays: Number(durationDays) || 1,
    startDate: new Date().toISOString(),
    endDate: new Date(Date.now() + (Number(durationDays) || 1) * 24 * 60 * 60 * 1000).toISOString(),
    reason,
    status: 'Active'
  };

  writeDriversData(data);

  res.json({
    success: true,
    message: `Vehicle ${regUpper} assigned to ${driver.name} for today!`,
    data: withoutSecrets(driver)
  });
});

// PUT /api/drivers/:id/lease - Assign or unassign the driver's commercial lease
router.put('/:id/lease', (req, res) => {
  const { id } = req.params;
  const { assigned = false, deal = null } = req.body || {};
  const data = readDriversData();
  const index = (data.drivers || []).findIndex(d => d.id === id);

  if (index === -1) {
    return res.status(404).json({ success: false, message: 'Driver not found.' });
  }

  const driver = data.drivers[index];
  if (!assigned) {
    driver.deal = null;
    driver.shiftType = '';
    driver.coDriver = null;
    if (!driver.vehicle) driver.status = 'Ready';

    const leasesData = readJsonFile(LEASES_FILE, { summary: {}, leases: [] });
    let changed = false;
    (leasesData.leases || []).forEach(lease => {
      if (matchesDriverRecord(driver, lease) && ['Active', 'Pending Activation'].includes(lease.status)) {
        lease.status = 'Unassigned';
        lease.unassignedAt = new Date().toISOString();
        changed = true;
      }
    });
    if (changed) writeJsonFile(LEASES_FILE, leasesData);
  } else {
    if (!deal || !deal.type || !deal.rate) {
      return res.status(400).json({ success: false, message: 'A lease model and rate are required when assigning a lease.' });
    }
    driver.deal = {
      ...(driver.deal || {}),
      ...deal,
      leaseStatus: deal.leaseStatus || 'Assigned',
      lastAmendment: new Date().toISOString()
    };
  }

  writeDriversData(data);
  res.json({
    success: true,
    message: assigned ? `Lease assigned to ${driver.name}.` : `Lease unassigned for ${driver.name}.`,
    data: withoutSecrets(driver)
  });
});

// POST /api/drivers/:id/leave - Request Approved Leave (PDF Page 3 & 8)
router.post('/:id/leave', (req, res) => {
  const { id } = req.params;
  const { reason = 'Family Leave', days = 1 } = req.body;

  const data = readDriversData();
  const index = (data.drivers || []).findIndex(d => d.id === id);
  if (index === -1) {
    return res.status(404).json({ success: false, message: 'Driver not found.' });
  }

  const driver = data.drivers[index];
  driver.status = 'On Leave';
  if (!driver.attendance) {
    driver.attendance = { presentDays: 25, leaveDays: 0, punctuality: '98%' };
  }
  driver.attendance.leaveDays = (driver.attendance.leaveDays || 0) + Number(days);
  data.summary = data.summary || {};
  data.summary.onLeave = (data.summary.onLeave || 0) + 1;
  if (data.summary.onDuty > 0) data.summary.onDuty -= 1;

  writeDriversData(data);

  res.json({
    success: true,
    message: `Leave approved for ${driver.name} (${days} day(s) - Reason: ${reason}).`,
    data: withoutSecrets(driver)
  });
});

// PUT /api/drivers/:id/deal - Amend Commercial Deal Terms (PDF Page 5)
router.put('/:id/deal', (req, res) => {
  const { id } = req.params;
  const { rate, frequency, taxRule, notes } = req.body;

  const data = readDriversData();
  const index = (data.drivers || []).findIndex(d => d.id === id);
  if (index === -1) {
    return res.status(404).json({ success: false, message: 'Driver not found.' });
  }

  const driver = data.drivers[index];
  if (!driver.deal) driver.deal = {};
  if (rate) driver.deal.rate = rate;
  if (frequency) driver.deal.frequency = frequency;
  if (taxRule) driver.deal.taxRule = taxRule;
  driver.deal.lastAmendment = new Date().toISOString();
  driver.deal.amendmentNotes = notes || 'Administrative rate adjustment';

  writeDriversData(data);

  // Keep the linked lease record aligned with driver-level deal edits.
  const leasesData = readJsonFile(LEASES_FILE, { leases: [] });
  const driverLeases = (leasesData.leases || []).filter(lease => matchesDriverRecord(driver, lease));
  const linkedLease = driverLeases.find(lease => lease.status === 'Active') || driverLeases.find(lease => lease.status === 'Pending Activation');
  if (linkedLease) {
    if (frequency) linkedLease.billingFrequency = frequency;
    if (taxRule) linkedLease.taxPercent = Number(String(taxRule).replace(/[^0-9.]/g, '')) || linkedLease.taxPercent;
    const amount = parseRupees(rate) || Number(linkedLease.rateAmount) || 0;
    if (amount > 0) {
      const base = roundMoney(amount / (1 + (Number(linkedLease.taxPercent) || 0) / 100));
      linkedLease.rateAmount = amount;
      linkedLease.baseRateAmount = base;
      linkedLease.gstAmountPerDay = roundMoney(amount - base);
      linkedLease.rateDisplay = `₹${amount.toLocaleString('en-IN')} / ${String(linkedLease.billingFrequency || 'day').toLowerCase()}`;
    }
    linkedLease.updatedAt = new Date().toISOString();
    writeJsonFile(LEASES_FILE, leasesData);
  }

  res.json({
    success: true,
    message: `Commercial agreement terms updated for ${driver.name}.`,
    data: withoutSecrets(driver)
  });
});

// =========================================================================
// DRIVER DOCUMENTS MANAGEMENT (Admin-Only Multi-Document Architecture)
// =========================================================================

// GET /api/drivers/:id/documents - List all documents for a driver
router.get('/:id/documents', (req, res) => {
  const { id } = req.params;
  const data = readDriversData();
  const driver = (data.drivers || []).find(d => d.id === id);

  if (!driver) {
    return res.status(404).json({ success: false, message: 'Driver not found.' });
  }

  const kyc = driver.kyc || {};
  if (!Array.isArray(driver.documents)) {
    driver.documents = [];
  }

  // Normalize existing documents
  driver.documents.forEach(doc => {
    const t = String(doc.type || '').toLowerCase();
    const tit = String(doc.title || '').toLowerCase();
    if (!doc.category) {
      if (t.includes('aadhaar') || tit.includes('aadhaar')) doc.category = 'aadhaar';
      else if (t.includes('dl') || t.includes('licence') || tit.includes('licence')) doc.category = 'dl';
      else if (t.includes('pan') || tit.includes('pan')) doc.category = 'pan';
      else if (t.includes('police') || tit.includes('police')) doc.category = 'police';
      else doc.category = 'other';
    }
    if (!doc.docNumber) {
      if (doc.category === 'aadhaar') doc.docNumber = kyc.aadhaar || '';
      else if (doc.category === 'dl') doc.docNumber = kyc.drivingLicence || '';
      else if (doc.category === 'pan') doc.docNumber = kyc.panCard || '';
    }
    if (!doc.type) {
      if (doc.category === 'aadhaar') doc.type = 'Aadhaar Card';
      else if (doc.category === 'dl') doc.type = 'Driving Licence';
      else if (doc.category === 'pan') doc.type = 'PAN Card';
    }
    if (!doc.expiryDate) {
      if (doc.category === 'dl') doc.expiryDate = kyc.dlExpiry || '2030-11-14';
      else if (doc.category === 'aadhaar' || doc.category === 'pan') doc.expiryDate = 'Lifetime / Valid';
      else doc.expiryDate = 'Lifetime / Valid';
    }
    if (!doc.issueDate) {
      if (doc.category === 'dl') doc.issueDate = '2020-01-15';
      else if (doc.category === 'aadhaar') doc.issueDate = '2018-05-12';
      else if (doc.category === 'pan') doc.issueDate = '2016-07-16';
      else doc.issueDate = '2025-01-01';
    }
    if (doc.verified === undefined) {
      doc.verified = true;
    }
    if (!doc.status) {
      doc.status = 'Verified';
    }
    if (!doc.uploadedAt) {
      doc.uploadedAt = '2026-10-28T04:00:00.000Z';
    }
    if (!doc.uploadedBy) {
      doc.uploadedBy = 'Admin Authority';
    }
  });

  // Ensure DL exists
  const hasDl = driver.documents.some(d => d.category === 'dl' || String(d.type).toLowerCase().includes('licence') || String(d.type).toLowerCase().includes('dl'));
  if (!hasDl && kyc.drivingLicence) {
    driver.documents.unshift({
      id: `doc-dl-${driver.id}`,
      type: 'Driving Licence',
      category: 'dl',
      title: 'Commercial Motor Vehicle Driving Licence (LMV-TR)',
      docNumber: kyc.drivingLicence,
      verified: kyc.dlStatus === 'Valid',
      issueDate: '2019-11-15',
      expiryDate: kyc.dlExpiry || '2032-11-14',
      uploadedAt: new Date().toISOString(),
      uploadedBy: 'Admin Authority',
      fileUrl: '',
      status: 'Verified'
    });
  }

  // Ensure Aadhaar exists
  const hasAadhaar = driver.documents.some(d => d.category === 'aadhaar' || String(d.type).toLowerCase().includes('aadhaar'));
  if (!hasAadhaar && kyc.aadhaar) {
    driver.documents.unshift({
      id: `doc-adh-${driver.id}`,
      type: 'Aadhaar Card',
      category: 'aadhaar',
      title: 'UIDAI Aadhaar Biometric Card',
      docNumber: kyc.aadhaar,
      verified: kyc.aadhaarVerified !== false,
      issueDate: '2018-05-12',
      expiryDate: 'Lifetime / Valid',
      uploadedAt: new Date().toISOString(),
      uploadedBy: 'Admin Authority',
      fileUrl: '',
      status: 'Verified'
    });
  }

  // Ensure PAN exists
  const hasPan = driver.documents.some(d => d.category === 'pan' || String(d.type).toLowerCase().includes('pan'));
  if (!hasPan && kyc.panCard) {
    driver.documents.push({
      id: `doc-pan-${driver.id}`,
      type: 'PAN Card',
      category: 'pan',
      title: 'Income Tax Permanent Account Number (PAN)',
      docNumber: kyc.panCard,
      verified: kyc.panVerified !== false,
      issueDate: '2016-07-16',
      expiryDate: 'Lifetime / Valid',
      uploadedAt: new Date().toISOString(),
      uploadedBy: 'Admin Authority',
      fileUrl: '',
      status: 'Verified'
    });
  }

  res.json({
    success: true,
    data: {
      driverId: driver.id,
      driverName: driver.name,
      phone: driver.phone,
      documents: driver.documents || []
    }
  });
});

// DELETE /api/drivers/:id - Admin permanently deletes a driver profile from the platform
router.delete('/:id', (req, res) => {
  const { id } = req.params;
  const data = readDriversData();
  const driverIndex = (data.drivers || []).findIndex(d => d.id === id);

  if (driverIndex === -1) {
    return res.status(404).json({ success: false, message: 'Driver not found.' });
  }

  const [deletedDriver] = data.drivers.splice(driverIndex, 1);

  // If driver had a vehicle allocated, release vehicle back to available yard fleet
  if (deletedDriver.vehicle?.registration || deletedDriver.name) {
    unassignVehicleInFleet(deletedDriver.name, deletedDriver.vehicle?.registration, deletedDriver.phone);
  }

  // Also close any active temporary or permanent assignment in assignments.json if present
  try {
    const asgPath = path.join(__dirname, '../data/assignments.json');
    if (fs.existsSync(asgPath)) {
      const asgData = readJsonFile(asgPath);
      let asgChanged = false;
      if (Array.isArray(asgData.activeAssignments)) {
        for (let i = asgData.activeAssignments.length - 1; i >= 0; i--) {
          const asg = asgData.activeAssignments[i];
          if (matchesDriverRecord(deletedDriver, asg)) {
            asg.status = 'Terminated';
            asg.returnedAt = new Date().toISOString();
            asg.returnNotes = `Driver ${deletedDriver.name} deleted by admin.`;
            asgData.activeAssignments.splice(i, 1);
            if (!asgData.history) asgData.history = [];
            asgData.history.unshift(asg);
            asgChanged = true;
          }
        }
      }
      if (asgChanged) {
        writeJsonFile(asgPath, asgData);
      }
    }
  } catch (e) {
    console.warn('Assignments clean up error on driver delete:', e.message);
  }

  // Recalculate summary metrics
  data.summary = data.summary || {};
  data.summary.totalDrivers = data.drivers.length;
  data.summary.onDuty = data.drivers.filter(d => d.status === 'On Duty').length;
  data.summary.onLeave = data.drivers.filter(d => d.status === 'On Leave').length;
  data.summary.suspended = data.drivers.filter(d => d.status === 'Suspended').length;
  data.summary.ready = data.drivers.filter(d => d.status === 'Ready').length;
  data.summary.unassigned = data.drivers.filter(d => !d.vehicle).length;

  writeDriversData(data);

  res.json({
    success: true,
    message: `Driver "${deletedDriver.name}" (${deletedDriver.id}) successfully deleted.`,
    deletedId: id,
    driver: withoutSecrets(deletedDriver)
  });
});

// POST /api/drivers/:id/documents - Admin adds a new document to a driver
router.post('/:id/documents', (req, res) => {
  const { id } = req.params;
  const { type = 'other', title, docNumber, issueDate, expiryDate, fileUrl, fileName, fileSize, mimeType, notes, verified = true } = req.body;

  if (!docNumber && !fileUrl) {
    return res.status(400).json({ success: false, message: 'Document number or uploaded file is required.' });
  }

  const data = readDriversData();
  const driver = (data.drivers || []).find(d => d.id === id);

  if (!driver) {
    return res.status(404).json({ success: false, message: 'Driver not found.' });
  }

  if (!driver.documents) {
    driver.documents = [];
  }

  const typeStr = String(type || 'other');
  const resolvedDocNumber = String(docNumber || '').trim();
  const newDoc = {
    id: `doc-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    type: typeStr,
    category: typeStr.toLowerCase().includes('aadhaar') ? 'aadhaar' :
              typeStr.toLowerCase().includes('licence') || typeStr.toLowerCase() === 'dl' ? 'dl' :
              typeStr.toLowerCase().includes('pan') ? 'pan' :
              typeStr.toLowerCase().includes('police') ? 'police' :
              typeStr.toLowerCase().includes('agreement') ? 'agreement' : 'other',
    title: title || fileName || `${typeStr} Document`,
    docNumber: resolvedDocNumber,
    issueDate: issueDate || new Date().toISOString().split('T')[0],
    expiryDate: expiryDate || 'Lifetime / Valid',
    verified: Boolean(verified),
    uploadedAt: new Date().toISOString(),
    uploadedBy: 'Admin Authority',
    fileUrl: fileUrl || '',
    fileName: fileName || '',
    fileSize: fileSize || '',
    mimeType: mimeType || '',
    notes: notes || '',
    status: verified ? 'Verified' : 'Pending Review'
  };

  driver.documents.unshift(newDoc);

  // Sync to driver.kyc if standard document
  if (!driver.kyc) driver.kyc = {};
  if (newDoc.category === 'aadhaar') {
    driver.kyc.aadhaar = newDoc.docNumber;
    driver.kyc.aadhaarVerified = true;
  } else if (newDoc.category === 'dl') {
    driver.kyc.drivingLicence = newDoc.docNumber;
    driver.kyc.dlExpiry = newDoc.expiryDate;
    driver.kyc.dlStatus = 'Valid';
  } else if (newDoc.category === 'pan') {
    driver.kyc.panCard = newDoc.docNumber;
    driver.kyc.panVerified = true;
  }

  writeDriversData(data);

  res.json({
    success: true,
    message: `Document "${newDoc.title}" successfully added for ${driver.name}.`,
    data: newDoc,
    allDocuments: driver.documents
  });
});

// PUT /api/drivers/:id/documents/:docId - Admin updates or attaches file to document
router.put('/:id/documents/:docId', (req, res) => {
  const { id, docId } = req.params;
  const updates = req.body || {};
  const data = readDriversData();
  const driver = (data.drivers || []).find(d => d.id === id);

  if (!driver) {
    return res.status(404).json({ success: false, message: 'Driver not found.' });
  }

  if (!Array.isArray(driver.documents)) {
    driver.documents = [];
  }

  let doc = driver.documents.find(d => d.id === docId);
  if (!doc) {
    // Match by category if docId is e.g. 'dl', 'aadhaar', 'pan', 'police'
    doc = driver.documents.find(d => d.category === docId || (d.type && d.type.toLowerCase().includes(docId)));
  }

  if (doc) {
    Object.assign(doc, updates, { updatedAt: new Date().toISOString() });
  } else {
    // Create new document entry
    const newDoc = {
      id: docId.startsWith('doc-') ? docId : `doc-${docId}-${Date.now()}`,
      category: updates.category || docId || 'other',
      type: updates.type || (docId === 'dl' ? 'Driving Licence' : docId === 'aadhaar' ? 'Aadhaar Card' : docId === 'pan' ? 'PAN Card' : 'Document'),
      title: updates.title || `${docId.toUpperCase()} Official Document`,
      docNumber: updates.docNumber || '',
      fileUrl: updates.fileUrl || '',
      issueDate: updates.issueDate || '2020-01-15',
      expiryDate: updates.expiryDate || '2030-11-14',
      verified: true,
      status: 'Verified',
      uploadedAt: new Date().toISOString(),
      uploadedBy: 'Admin Authority',
      ...updates
    };
    driver.documents.push(newDoc);
    doc = newDoc;
  }

  // Sync to driver.kyc if standard KYC document
  if (!driver.kyc) driver.kyc = {};
  if (doc.category === 'aadhaar' && doc.docNumber) {
    driver.kyc.aadhaar = doc.docNumber;
    driver.kyc.aadhaarVerified = true;
  } else if (doc.category === 'dl' && doc.docNumber) {
    driver.kyc.drivingLicence = doc.docNumber;
    if (doc.expiryDate) driver.kyc.dlExpiry = doc.expiryDate;
  } else if (doc.category === 'pan' && doc.docNumber) {
    driver.kyc.panCard = doc.docNumber;
    driver.kyc.panVerified = true;
  }

  writeDriversData(data);

  res.json({
    success: true,
    message: 'Document successfully updated.',
    document: doc,
    documents: driver.documents
  });
});

// DELETE /api/drivers/:id/documents/:docId - Admin removes a document
router.delete('/:id/documents/:docId', (req, res) => {
  const { id, docId } = req.params;
  const data = readDriversData();
  const driver = (data.drivers || []).find(d => d.id === id);

  if (!driver) {
    return res.status(404).json({ success: false, message: 'Driver not found.' });
  }

  driver.documents = (driver.documents || []).filter(d => d.id !== docId);
  writeDriversData(data);

  res.json({
    success: true,
    message: 'Document deleted successfully.',
    documents: driver.documents
  });
});

export default router;
