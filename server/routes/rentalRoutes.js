import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { nextSequence, uniqueSuffix } from '../utils/ids.js';
import { readJsonCached, readJsonFile, writeJsonFile } from '../utils/jsonStore.js';
import { getTodayDateOnly, toDateOnly } from '../utils/dates.js';
import { matchesDriver as matchesDriverSafe, normalizePhone10 } from '../utils/driverMatch.js';
import { hasStartedCoveringLease, invoiceDue, reduceWalletDues, roundMoney, summarizeInvoices } from '../utils/wallet.js';
import { isStoreWritable } from '../config/operationalStore.js';

const router = express.Router();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const LEASES_FILE = path.join(__dirname, '../data/leases.json');
const INVOICES_FILE = path.join(__dirname, '../data/invoices.json');
const DRIVERS_FILE = path.join(__dirname, '../data/drivers.json');
const FLEET_FILE = path.join(__dirname, '../data/fleet.json');
const TRIPS_FILE = path.join(__dirname, '../data/trips.json');
const RAPIDO_LOGIN_HOURS_FILE = path.join(__dirname, '../data/rapido-login-hours.json');

// Helpers for safe file I/O
function readJson(file, fallback = {}) {
  return readJsonFile(file, fallback);
}

function writeJson(file, data) {
  return writeJsonFile(file, data);
}





function formatDisplayDate(dateStr) {
  const only = toDateOnly(dateStr);
  if (!only) return dateStr || '';
  const [y, m, d] = only.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatWalletBalanceAfter(val) {
  const num = Math.round((Number(val) || 0) * 100) / 100;
  const sign = num > 0 ? '+ ' : num < 0 ? '- ' : '';
  return `${sign}₹${Math.abs(num).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function isCompletedTrip(trip) {
  const st = String(trip?.status || '').toLowerCase();
  return st === 'dropped' || st === 'completed';
}

function getTripsForDate(dateOnly) {
  return getAllTripsForDate(dateOnly).filter(isCompletedTrip);
}

// The trips file holds thousands of trips, so it is grouped by date once per file version.
let tripIndex = { source: null, all: [], byDate: new Map() };

function getTripIndex() {
  const source = readJsonCached(TRIPS_FILE, { trips: [] });
  if (tripIndex.source === source) return tripIndex;
  const all = Array.isArray(source) ? source : (source.trips || []);
  const byDate = new Map();
  for (const trip of all) {
    const dateOnly = getTripDate(trip);
    if (!byDate.has(dateOnly)) byDate.set(dateOnly, []);
    byDate.get(dateOnly).push(trip);
  }
  tripIndex = { source, all, byDate };
  return tripIndex;
}

function getTripDate(trip) {
  return toDateOnly(trip.createdAt || trip.updatedAt || trip.invoiceDate || trip.startTime || trip.endTime);
}

function getAllTripsForDate(dateOnly) {
  return getTripIndex().byDate.get(dateOnly) || [];
}

// A trip belongs to the driver whose phone is on it. The vehicle decides only when the
// trip has no phone, or a phone that is not a registered driver. Otherwise one trip
// would be billed to two drivers.
function createTripMatcher(driverPhone, vehicleReg) {
  const phone10 = normalizePhone10(driverPhone);
  const plate = String(vehicleReg || '').trim().toUpperCase();
  const drivers = readJsonCached(DRIVERS_FILE, { drivers: [] }).drivers || [];
  const registeredPhones = new Set(drivers.map((d) => normalizePhone10(d.phone)).filter(Boolean));
  return (trip) => {
    const tripPhone = normalizePhone10(trip.driverPhone);
    if (phone10 && tripPhone === phone10) return true;
    if (tripPhone && registeredPhones.has(tripPhone)) return false;
    return Boolean(plate) && String(trip.vehicleNumber || trip.vehicle || '').trim().toUpperCase() === plate;
  };
}

function formatMinutesAsHours(totalMinutes) {
  const mins = Math.max(0, Math.round(Number(totalMinutes) || 0));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

function getApiLoginHoursRecordsForDate(dateOnly) {
  const store = readJson(RAPIDO_LOGIN_HOURS_FILE, { records: [] });
  const records = Array.isArray(store.records) ? store.records : [];
  return records.filter((r) => r.environment !== 'staging' && toDateOnly(r.date) === dateOnly);
}

// Compute login hours strictly from explicit Rapido API loginHours / loginMinutes fields.
// Never estimate login hours from first/last trip timestamps.
function computeLoginHoursForDriver(allTripsOnDate, driverPhone, vehicleReg, dateOnly = '') {
  const p10 = normalizePhone10(driverPhone);
  const vReg = String(vehicleReg || '').trim().toUpperCase();

  let explicitMinutes = 0;

  if (dateOnly) {
    const apiRecords = getApiLoginHoursRecordsForDate(dateOnly);
    for (const r of apiRecords) {
      const rPhone = normalizePhone10(r.phone);
      const rVeh = String(r.vehicleNumber || '').trim().toUpperCase();
      if ((p10 && rPhone && p10 === rPhone) || (vReg && rVeh && vReg === rVeh)) {
        const mins = Number(r.loginMinutes || 0) || Math.round((Number(r.loginHours || 0) || 0) * 60);
        if (mins > explicitMinutes) explicitMinutes = mins;
      }
    }
  }

  const matched = (allTripsOnDate || []).filter(createTripMatcher(driverPhone, vehicleReg));

  for (const t of matched) {
    const lm = Number(t.loginMinutes ?? t.login_minutes ?? t.onlineMinutes ?? t.online_minutes ?? 0) || 0;
    const lh = Number(t.loginHours ?? t.login_hours ?? t.onlineHours ?? t.online_hours ?? t.captainLoginHours ?? 0) || 0;
    const candidateMins = lm > 0 ? Math.round(lm) : Math.round(lh * 60);
    if (candidateMins > explicitMinutes) explicitMinutes = candidateMins;
  }

  if (explicitMinutes <= 0) {
    return {
      loginHours: null,
      loginMinutes: 0,
      loginHoursLabel: null
    };
  }

  return {
    loginHours: Math.round((explicitMinutes / 60) * 100) / 100,
    loginMinutes: explicitMinutes,
    loginHoursLabel: formatMinutesAsHours(explicitMinutes)
  };
}

function resolveRevenueSplit(slabs, dailyAmount, fallbackDriverPct = 75, fallbackSikharPct = 25) {
  const list = Array.isArray(slabs)
    ? slabs
        .filter((s) => s && (s.driverPercent !== undefined || s.sikharPercent !== undefined))
        .map((s) => {
          const minAmount = Math.max(0, Number(s.minAmount) || 0);
          const maxAmount = (s.maxAmount === '' || s.maxAmount === null || s.maxAmount === undefined)
            ? null
            : Number(s.maxAmount);
          const driverPercent = Math.min(100, Math.max(0, Number(s.driverPercent ?? (100 - Number(s.sikharPercent || 0))) || 0));
          const sikharPercent = Math.round((100 - driverPercent) * 100) / 100;
          return { minAmount, maxAmount, driverPercent, sikharPercent };
        })
        .sort((a, b) => a.minAmount - b.minAmount)
    : [];

  if (list.length === 0) {
    return {
      driverPercent: Number(fallbackDriverPct) || 20,
      sikharPercent: Number(fallbackSikharPct) || 80,
      appliedSlab: null
    };
  }

  const amt = Math.max(0, Number(dailyAmount) || 0);
  // Reverse lookup guarantees decimal collections like ₹2,499.50 stay in ₹0–₹2,499 instead of falling out.
  const matched = [...list].reverse().find((s) => amt >= s.minAmount) || list[0];

  const label = matched.maxAmount === null
    ? `₹${matched.minAmount.toLocaleString('en-IN')}+`
    : `₹${matched.minAmount.toLocaleString('en-IN')}–₹${matched.maxAmount.toLocaleString('en-IN')}`;

  return {
    driverPercent: matched.driverPercent,
    sikharPercent: matched.sikharPercent,
    appliedSlab: { ...matched, label }
  };
}

const DEFAULT_RAPIDO_REVENUE_SLABS = [
  { minAmount: 0, maxAmount: 2499, driverPercent: 20, sikharPercent: 80 },
  { minAmount: 2500, maxAmount: 2999, driverPercent: 25, sikharPercent: 75 },
  { minAmount: 3000, maxAmount: 3499, driverPercent: 28, sikharPercent: 72 },
  { minAmount: 3500, maxAmount: 3999, driverPercent: 35, sikharPercent: 65 },
  { minAmount: 4000, maxAmount: null, driverPercent: 40, sikharPercent: 60 }
];

function computeRapidoSummaryForDriver(tripsList, driverPhone, vehicleReg, driverSharePct = 20, sikharSharePct = 80, revenueSlabs = DEFAULT_RAPIDO_REVENUE_SLABS) {
  const matched = tripsList.filter(createTripMatcher(driverPhone, vehicleReg));

  let grossEarnings = 0;
  let totalKm = 0;

  for (const t of matched) {
    const gross = Number(t.grossFare ?? t.tripFare ?? t.netFare ?? 0) || 0;
    const km = Number(t.distanceKm ?? t.estimatedDistance ?? 0) || 0;
    grossEarnings += gross;
    totalKm += km;
  }

  grossEarnings = Math.round(grossEarnings * 100) / 100;

  const slabsToUse = (Array.isArray(revenueSlabs) && revenueSlabs.length > 0)
    ? revenueSlabs
    : DEFAULT_RAPIDO_REVENUE_SLABS;
  const resolved = resolveRevenueSplit(slabsToUse, grossEarnings, driverSharePct, sikharSharePct);

  // Compute day totals directly on full day gross fare per applicable slab (no extra deductions)
  const driverShare = Math.round((grossEarnings * (resolved.driverPercent / 100)) * 100) / 100;
  const sikharShare = Math.round((grossEarnings - driverShare) * 100) / 100;
  const trips = [];

  for (const t of matched) {
    const gross = Number(t.grossFare ?? t.tripFare ?? t.netFare ?? 0) || 0;
    const dShare = Math.round((gross * (resolved.driverPercent / 100)) * 100) / 100;
    const sShare = Math.round((gross - dShare) * 100) / 100;
    const km = Number(t.distanceKm ?? t.estimatedDistance ?? 0) || 0;

    trips.push({
      id: t.id || t.tripId || t.rapidoOrderId || `TRP-${trips.length + 1}`,
      orderId: t.rapidoOrderId || t.orderId || t.id || '—',
      createdAt: t.createdAt || t.updatedAt || '',
      pickup: t.pickupAddress || t.pickupLocation || t.pickup || '—',
      drop: t.dropAddress || t.dropLocation || t.drop || '—',
      distanceKm: Math.round(km * 10) / 10,
      grossFare: Math.round(gross * 100) / 100,
      netFare: Math.round(gross * 100) / 100,
      driverShare: dShare,
      sikharShare: sShare,
      status: t.status || 'completed'
    });
  }

  return {
    tripCount: matched.length,
    grossEarnings,
    netEarnings: grossEarnings,
    driverShare,
    sikharShare,
    totalKm: Math.round(totalKm * 10) / 10,
    driverSharePercent: resolved.driverPercent,
    sikharSharePercent: resolved.sikharPercent,
    appliedSlab: resolved.appliedSlab,
    trips
  };
}

function addDaysToDateOnly(dateOnly, days) {
  const [y, m, d] = dateOnly.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function expandLeaveDates(startDate, endDate) {
  const s = toDateOnly(startDate);
  const e = toDateOnly(endDate || startDate);
  if (!s || !e || s > e) return [];
  const dates = [];
  let cursor = s;
  let guard = 0;
  while (cursor <= e && guard < 31) {
    dates.push(cursor);
    cursor = addDaysToDateOnly(cursor, 1);
    guard += 1;
  }
  return dates;
}

function isFixedLeaseRecord(lease) {
  if (!lease) return false;
  return !String(lease.dealType || '').toLowerCase().includes('revenue');
}

// The revenue-share lease the driver held on a date. Without one, Rapido trips are not billed.
function findRevenueLeaseForDate(leases, driver, dateOnly) {
  const covering = (leases || []).filter((lease) => {
    if (lease.status !== 'Active' && lease.status !== 'Ended') return false;
    if (isFixedLeaseRecord(lease) || !matchesDriverSafe(driver, lease)) return false;
    const start = toDateOnly(lease.startDate);
    const ends = [toDateOnly(lease.endDate), lease.status === 'Ended' ? toDateOnly(lease.endedAt) : ''].filter(Boolean);
    return (!start || start <= dateOnly) && ends.every((end) => dateOnly <= end);
  });
  return covering.find((lease) => lease.status === 'Active') || covering[0] || null;
}

function getLeaseLeaves(lease, allLeaves = []) {
  if (!lease || !Array.isArray(allLeaves)) return [];
  return allLeaves.filter(
    (lv) =>
      lv &&
      ((lv.leaseId && lease.id && lv.leaseId === lease.id) ||
        (lv.leaseNumber && lease.leaseNumber && lv.leaseNumber === lease.leaseNumber))
  );
}

function getApprovedLeaveDatesForLease(lease, allLeaves = []) {
  if (!isFixedLeaseRecord(lease)) return [];
  const dates = new Set();
  for (const lv of getLeaseLeaves(lease, allLeaves)) {
    if (String(lv.status || '').toLowerCase() !== 'approved') continue;
    const list = Array.isArray(lv.dates) && lv.dates.length > 0 ? lv.dates : expandLeaveDates(lv.startDate, lv.endDate);
    for (const d of list) {
      const only = toDateOnly(d);
      if (only) dates.add(only);
    }
  }
  return [...dates].sort();
}

function isLeaseDateOnLeave(lease, dateStr, allLeaves = []) {
  if (!isFixedLeaseRecord(lease)) return false;
  const target = toDateOnly(dateStr);
  if (!target) return false;
  return getApprovedLeaveDatesForLease(lease, allLeaves).includes(target);
}

function applyLeaveExemptionToExistingInvoices(lease, leaveRecord, invoicesData, driversData) {
  if (!lease || !leaveRecord || !isFixedLeaseRecord(lease)) {
    return { waivedCount: 0, refundedAmount: 0, driversModified: false, invoicesModified: false };
  }
  const leaveDates = new Set(
    (Array.isArray(leaveRecord.dates) && leaveRecord.dates.length > 0
      ? leaveRecord.dates
      : expandLeaveDates(leaveRecord.startDate, leaveRecord.endDate)
    ).map(toDateOnly)
  );

  let waivedCount = 0;
  let refundedAmount = 0;
  let driversModified = false;
  let invoicesModified = false;

  const matchedDriver = (driversData.drivers || []).find((d) => matchesDriverSafe(d, lease));

  for (const inv of (invoicesData.invoices || [])) {
    if (!inv || inv.source === 'escrow-deposit' || inv.source === 'rapido-sharing') continue;
    if (inv.status === 'Waived') continue;
    const matchesLease =
      (inv.leaseId && lease.id && inv.leaseId === lease.id) ||
      (inv.leaseNumber && lease.leaseNumber && inv.leaseNumber === lease.leaseNumber);
    if (!matchesLease) continue;

    const invDate = toDateOnly(inv.invoiceDate);
    if (!leaveDates.has(invDate)) continue;

    const totalAmt = Number(inv.totalAmount || 0);
    const paidAmt = Number(inv.amountPaid || 0);
    const dueAmt = Number(inv.balanceDue !== undefined ? inv.balanceDue : Math.max(0, totalAmt - paidAmt));
    const invNumber = inv.invoiceNumber || inv.id;

    if (matchedDriver) {
      matchedDriver.wallet = matchedDriver.wallet || {
        spendableBalance: 0,
        postedBalance: 0,
        activeHolds: 0,
        lowBalanceThreshold: 500,
        outstandingDues: 0,
        pendingLeaseDues: 0,
        pendingLeases: []
      };

      if (paidAmt > 0 && String(inv.paymentMethod || '').toLowerCase().includes('wallet')) {
        const curSpendable = Number(matchedDriver.wallet.spendableBalance || 0);
        const curPosted = Number(matchedDriver.wallet.postedBalance ?? curSpendable);
        matchedDriver.wallet.spendableBalance = Math.round((curSpendable + paidAmt) * 100) / 100;
        matchedDriver.wallet.postedBalance = Math.round((curPosted + paidAmt) * 100) / 100;

        const txEntry = {
          id: `WTX-LVE-${uniqueSuffix()}${waivedCount}`,
          date: `${formatDisplayDate(invDate)}, Leave Exemption`,
          type: `Leave Rent Refund (${lease.leaseNumber})`,
          amount: `+₹${paidAmt.toLocaleString('en-IN')}`,
          category: 'credit',
          balanceAfter: formatWalletBalanceAfter(matchedDriver.wallet.spendableBalance),
          method: `Approved Leave ${invDate} · ${invNumber}`,
          status: 'Refunded'
        };
        if (Array.isArray(matchedDriver.wallet.transactionHistory)) {
          matchedDriver.wallet.transactionHistory.unshift(txEntry);
        }
        matchedDriver.wallet.recentTransactions = [txEntry, ...(matchedDriver.wallet.recentTransactions || [])];
        inv.refundedAmount = roundMoney((Number(inv.refundedAmount) || 0) + paidAmt);
        inv.amountPaid = 0;
        refundedAmount = roundMoney(refundedAmount + paidAmt);
        driversModified = true;
      }
      if (dueAmt > 0) {
        reduceWalletDues(matchedDriver.wallet, inv, dueAmt);
        driversModified = true;
      }

      if (driversModified) {
        const threshold = Number(matchedDriver.wallet.lowBalanceThreshold || 500);
        if (Number(matchedDriver.wallet.outstandingDues || 0) > 0 || matchedDriver.wallet.spendableBalance < 0) {
          matchedDriver.wallet.status = 'Breached';
        } else if (matchedDriver.wallet.spendableBalance <= threshold) {
          matchedDriver.wallet.status = 'Low Balance';
        } else {
          matchedDriver.wallet.status = 'Healthy';
        }
      }
    }

    inv.status = 'Waived';
    inv.balanceDue = 0;
    inv.waivedDate = new Date().toISOString();
    inv.notes = `Waived — Approved Driver Leave / Absent on ${formatDisplayDate(invDate)} (No Lease Rent Cut).`;
    waivedCount += 1;
    invoicesModified = true;
  }

  return { waivedCount, refundedAmount, driversModified, invoicesModified };
}

// Marks a lease deposit as fully paid. Activates the lease, and gives the driver the vehicle.
function applyDepositPaidToLease(lease, driver, paidAmount) {
  lease.depositPaid = Number(lease.securityDeposit || paidAmount || 0);
  lease.depositPending = 0;
  lease.depositStatus = 'Held in Escrow';
  if (lease.agreementSigned !== false && !['Ended', 'Terminated', 'Expired', 'Unassigned', 'Cancelled'].includes(lease.status)) {
    lease.status = 'Active';
    lease.activatedAt = lease.activatedAt || new Date().toISOString();
  }
  if (driver?.deal && (!driver.deal.leaseId || driver.deal.leaseId === lease.id)) {
    driver.deal.depositStatus = 'Held in Escrow';
    driver.deal.leaseStatus = lease.status;
  }
  if (lease.status === 'Active') allocateLeaseVehicle(lease, driver);
}

function allocateLeaseVehicle(lease, driver) {
  if (!lease.vehicleRegistration) return;
  if (driver) {
    driver.vehicle = {
      registration: lease.vehicleRegistration,
      model: lease.vehicleModel || driver.vehicle?.model || '',
      type: lease.vehicleType || driver.vehicle?.type || 'CNG',
      status: 'Assigned 1:1'
    };
    if (driver.status !== 'On Leave' && driver.status !== 'Suspended') driver.status = 'On Duty';
  }
  const fleetData = readJson(FLEET_FILE, { vehicles: [] });
  const vehicle = (fleetData.vehicles || []).find((v) => v.registration === lease.vehicleRegistration);
  if (!vehicle) return;
  vehicle.driver = lease.driverName || lease.customerName || driver?.name;
  vehicle.driverPhone = lease.driverPhone || lease.customerPhone || driver?.phone;
  vehicle.driverStatus = driver?.status === 'On Leave' ? 'On Leave' : 'On Duty';
  if (vehicle.status !== 'At Workshop' && vehicle.status !== 'Breakdown') vehicle.status = 'On Road';
  writeJson(FLEET_FILE, fleetData);
}

// Takes a payment (or waiver) for an invoice off the driver's dues and updates the linked lease.
function clearDriverPendingFromInvoice(invoice, clearedAmount) {
  const cleared = Number(clearedAmount) || 0;
  if (!invoice || cleared <= 0) return;

  const driversData = readJson(DRIVERS_FILE, { drivers: [] });
  const drv = (driversData.drivers || []).find(d => matchesDriverSafe(d, invoice));
  const leasesData = readJson(LEASES_FILE, { leases: [] });
  const lease = (leasesData.leases || []).find(
    l => (invoice.leaseId && l.id === invoice.leaseId) || (invoice.leaseNumber && l.leaseNumber === invoice.leaseNumber)
  );
  let leaseChanged = false;

  if (drv?.wallet) {
    const item = reduceWalletDues(drv.wallet, invoice, cleared);
    if (item && lease) {
      lease.walletDeducted = Number(item.paidAmount) || 0;
      lease.walletPending = Number(item.pendingAmount) || 0;
      lease.walletChargeStatus = lease.walletPending <= 0 ? 'Paid from Wallet' : 'Pending Lease';
      leaseChanged = true;
    }
  }
  if (lease && invoice.source === 'escrow-deposit') {
    if (invoice.status === 'Paid') {
      applyDepositPaidToLease(lease, drv, invoice.totalAmount);
      leaseChanged = true;
    } else if (invoice.status === 'Partially Paid') {
      lease.depositPaid = Number(invoice.amountPaid) || 0;
      lease.depositPending = Number(invoice.balanceDue) || 0;
      leaseChanged = true;
    }
  }
  if (leaseChanged) {
    recalculateLeaseSummary(leasesData);
    writeJson(LEASES_FILE, leasesData);
  }

  if (drv?.wallet) {
    const spendable = Number(drv.wallet.spendableBalance || 0);
    const threshold = Number(drv.wallet.lowBalanceThreshold || 500);
    if (drv.wallet.outstandingDues > 0 || spendable < 0) {
      drv.wallet.status = 'Breached';
    } else if (spendable <= threshold) {
      drv.wallet.status = 'Low Balance';
    } else {
      drv.wallet.status = 'Healthy';
    }
  }
  if (drv) writeJson(DRIVERS_FILE, driversData);
}

function applyWalletSettlementForInvoice(driversData, invoice, { txType = 'Daily Lease Auto-Debit', txMethodLabel = '' } = {}) {
  const totalAmt = Number(invoice.totalAmount || 0);
  const priorPaid = Math.max(0, Number(invoice.amountPaid || 0));
  const dueToCollect = Math.max(
    0,
    Math.round(
      (invoice.balanceDue !== undefined && invoice.balanceDue !== null
        ? Number(invoice.balanceDue)
        : totalAmt - priorPaid) * 100
    ) / 100
  );

  if (dueToCollect <= 0 || !driversData || !Array.isArray(driversData.drivers)) {
    return { settled: dueToCollect <= 0, deductedAmount: 0, remainingDue: dueToCollect, driverModified: false };
  }

  const drvIdx = driversData.drivers.findIndex((d) => matchesDriverSafe(d, invoice));
  if (drvIdx === -1) {
    return { settled: false, deductedAmount: 0, remainingDue: dueToCollect, driverModified: false };
  }

  const drv = driversData.drivers[drvIdx];
  if (invoice.source !== 'manual' && invoice.source !== 'escrow-deposit' && !invoice.manualOverride) {
    const allLeases = readJson(LEASES_FILE, { leases: [] }).leases || [];
    if (!hasStartedCoveringLease(invoice, allLeases, drv)) {
      return { settled: false, deductedAmount: 0, remainingDue: dueToCollect, driverModified: false };
    }
  }
  drv.wallet = drv.wallet || {
    spendableBalance: 0,
    postedBalance: 0,
    activeHolds: 0,
    lowBalanceThreshold: 500,
    outstandingDues: 0,
    pendingLeaseDues: 0,
    pendingLeases: []
  };

  const avail = Math.max(0, Number(drv.wallet.spendableBalance || 0));
  const currentPosted = Number(drv.wallet.postedBalance !== undefined ? drv.wallet.postedBalance : avail);
  const invNumber = invoice.invoiceNumber || invoice.id;
  const dateStr = invoice.invoiceDate || getTodayDateOnly();
  const displayDate = formatDisplayDate(dateStr);
  const deductNow = avail > 0 ? Math.min(avail, dueToCollect) : 0;
  const roundedDeduct = Math.round(deductNow * 100) / 100;
  const remainingDue = Math.max(0, Math.round((dueToCollect - roundedDeduct) * 100) / 100);
  const newTotalPaid = Math.round((priorPaid + roundedDeduct) * 100) / 100;

  if (roundedDeduct > 0) {
    drv.wallet.spendableBalance = Math.round((avail - roundedDeduct) * 100) / 100;
    drv.wallet.postedBalance = Math.round((currentPosted - roundedDeduct) * 100) / 100;

    const txId = `WTX-AUTO-${uniqueSuffix()}`;
    const txEntry = {
      id: txId,
      date: `${displayDate}, Auto-Debit`,
      forDate: displayDate,
      type: txType,
      amount: `-₹${roundedDeduct.toLocaleString('en-IN')}`,
      category: 'debit',
      method:
        (txMethodLabel || `${invoice.vehicleRegistration || 'Fleet'} · ${invNumber}`) +
        (remainingDue > 0 ? ` (₹${roundedDeduct.toLocaleString('en-IN')} cut · ₹${remainingDue.toLocaleString('en-IN')} remaining)` : ''),
      balanceAfter: formatWalletBalanceAfter(drv.wallet.spendableBalance),
      status: remainingDue > 0 ? 'Partial' : 'Settled'
    };

    if (Array.isArray(drv.wallet.transactionHistory)) {
      drv.wallet.transactionHistory.unshift(txEntry);
    }
    if (Array.isArray(drv.wallet.recentTransactions) || !Array.isArray(drv.wallet.transactionHistory)) {
      drv.wallet.recentTransactions = [txEntry, ...(drv.wallet.recentTransactions || [])];
    }

    invoice.amountPaid = newTotalPaid;
    invoice.balanceDue = remainingDue;
    invoice.status = remainingDue <= 0 ? 'Paid' : 'Partially Paid';
    invoice.paymentMethod = priorPaid > 0 ? 'Partial + Driver Spendable Wallet' : 'Driver Spendable Wallet';
    if (remainingDue <= 0) {
      invoice.paidDate = new Date().toISOString();
    }
    invoice.paymentHistory = Array.isArray(invoice.paymentHistory) ? invoice.paymentHistory : [];
    invoice.paymentHistory.push({
      id: `PMT-AUTO-${uniqueSuffix()}`,
      receiptNumber: `RCP-AUTO-${uniqueSuffix()}`,
      date: new Date().toISOString(),
      amount: roundedDeduct,
      method: 'Driver Spendable Wallet (Auto-Debit)',
      reference: txId,
      balanceRemaining: remainingDue,
      collectedBy: 'System Auto-Debit'
    });
  } else {
    invoice.amountPaid = priorPaid;
    invoice.balanceDue = dueToCollect;
    invoice.status = priorPaid > 0 ? 'Partially Paid' : 'Pending';
    if (priorPaid <= 0) {
      invoice.paymentMethod = null;
      invoice.paidDate = null;
    }
  }

  if (remainingDue > 0) {
    drv.wallet.outstandingDues = Math.round((Number(drv.wallet.outstandingDues || 0) + remainingDue) * 100) / 100;
    if (invoice.source !== 'escrow-deposit') {
      drv.wallet.pendingLeaseDues = Math.round((Number(drv.wallet.pendingLeaseDues || 0) + remainingDue) * 100) / 100;
      drv.wallet.pendingLeases = Array.isArray(drv.wallet.pendingLeases) ? drv.wallet.pendingLeases : [];
      if (!drv.wallet.pendingLeases.some((p) => p.invoiceNumber === invNumber)) {
        drv.wallet.pendingLeases.push({
          leaseId: invoice.leaseId || null,
          leaseNumber: invoice.leaseNumber || null,
          invoiceNumber: invNumber,
          vehicleRegistration: invoice.vehicleRegistration || '',
          totalAmount: totalAmt,
          paidAmount: newTotalPaid,
          pendingAmount: remainingDue,
          date: dateStr
        });
      }
    }
    drv.wallet.status = 'Pending Payment';
    return { settled: false, deductedAmount: roundedDeduct, remainingDue, driverModified: true };
  }

  const threshold = Number(drv.wallet.lowBalanceThreshold || 500);
  if (Number(drv.wallet.outstandingDues || 0) > 0 || drv.wallet.spendableBalance < 0) {
    drv.wallet.status = 'Pending Payment';
  } else if (drv.wallet.spendableBalance <= threshold) {
    drv.wallet.status = 'Low Balance';
  } else {
    drv.wallet.status = 'Healthy';
  }

  return { settled: true, deductedAmount: roundedDeduct, remainingDue: 0, driverModified: true };
}

const AUTO_BILLING_START = '2026-12-01';
const STEP_DAYS = { weekly: 7, monthly: 30 };

function billingStepDays(lease) {
  const frequency = String(lease.billingFrequency || '').toLowerCase();
  const key = Object.keys(STEP_DAYS).find((name) => frequency.includes(name));
  return key ? STEP_DAYS[key] : 1;
}

// First billing date to look at. Older leases are not billed for days before the automatic
// billing started, but they keep their own weekly or monthly rhythm.
function firstBillingDate(startOnly, stepDays, todayStr) {
  if (startOnly >= AUTO_BILLING_START) return startOnly;
  const elapsed = Math.floor((Date.parse(todayStr) - Date.parse(startOnly)) / 86400000);
  return addDaysToDateOnly(startOnly, Math.floor(elapsed / stepDays) * stepDays);
}

function buildLeaseInvoice(lease, dateOnly, fields) {
  const invNumber = `INV-26-${uniqueSuffix()}`;
  return {
    id: invNumber,
    invoiceNumber: invNumber,
    leaseId: lease.id,
    leaseNumber: lease.leaseNumber,
    customerName: lease.customerName,
    customerId: lease.customerId,
    driverId: lease.driverId,
    driverName: lease.driverName || lease.customerName,
    driverPhone: lease.driverPhone || lease.customerPhone,
    vehicleRegistration: lease.vehicleRegistration,
    vehicleModel: lease.vehicleModel,
    invoiceDate: dateOnly,
    dueDate: dateOnly,
    startDate: dateOnly,
    endDate: dateOnly,
    period: formatDisplayDate(dateOnly),
    amountPaid: 0,
    status: 'Pending',
    paymentMethod: null,
    paidDate: null,
    createdAt: new Date().toISOString(),
    autoGenerated: true,
    ...fields
  };
}

// Brings an existing revenue-share invoice in line with the day's new total.
function applyInvoiceTotalChange(driversData, invoice, details) {
  const driver = (driversData.drivers || []).find((d) => matchesDriverSafe(d, invoice));
  const previousDue = invoiceDue(invoice);
  const paid = Number(invoice.amountPaid) || 0;
  const overpaid = Math.max(0, roundMoney(paid - details.totalAmount));

  // The dues of the old balance come off first; the settlement below records the new balance.
  if (driver?.wallet && previousDue > 0) reduceWalletDues(driver.wallet, invoice, previousDue);

  Object.assign(invoice, details, {
    amountPaid: roundMoney(paid - overpaid),
    balanceDue: roundMoney(details.totalAmount - (paid - overpaid)),
    updatedAt: new Date().toISOString()
  });

  // Sikhar's percentage falls at the higher slabs, so the total can also go down.
  if (overpaid > 0 && driver) {
    driver.wallet = driver.wallet || { spendableBalance: 0, postedBalance: 0, outstandingDues: 0, recentTransactions: [] };
    const spendable = Number(driver.wallet.spendableBalance) || 0;
    driver.wallet.postedBalance = roundMoney(Number(driver.wallet.postedBalance ?? spendable) + overpaid);
    driver.wallet.spendableBalance = roundMoney(spendable + overpaid);
    const credit = {
      id: `WTX-ADJ-${uniqueSuffix()}`,
      date: `${formatDisplayDate(getTodayDateOnly())}, Share Adjustment`,
      forDate: formatDisplayDate(invoice.invoiceDate),
      type: 'Rapido Share Adjustment Credit',
      amount: `+₹${overpaid.toLocaleString('en-IN')}`,
      category: 'credit',
      method: `${invoice.invoiceNumber} · Higher earning slab reached`,
      balanceAfter: formatWalletBalanceAfter(driver.wallet.spendableBalance),
      status: 'Refunded'
    };
    if (Array.isArray(driver.wallet.transactionHistory)) driver.wallet.transactionHistory.unshift(credit);
    driver.wallet.recentTransactions = [credit, ...(driver.wallet.recentTransactions || [])];
  }

  if (invoice.balanceDue <= 0) {
    invoice.status = 'Paid';
    invoice.paidDate = invoice.paidDate || new Date().toISOString();
    return { driverModified: Boolean(driver) };
  }
  invoice.paidDate = null;
  return applyWalletSettlementForInvoice(driversData, invoice, {
    txType: 'Rapido Share Auto-Debit',
    txMethodLabel: `Rapido Invoice ${invoice.invoiceNumber}`
  });
}

function reconcileRevenueShareDay(lease, dateOnly, invoicesData, driversData, activeSwapPlate) {
  const phone = lease.driverPhone || lease.customerPhone;
  const vehicleReg = activeSwapPlate || lease.vehicleRegistration;
  const summary = computeRapidoSummaryForDriver(
    getTripsForDate(dateOnly),
    phone,
    vehicleReg,
    Number(lease.driverSharePercent || 20),
    Number(lease.sikharSharePercent || 80),
    lease.revenueSlabs
  );
  if (summary.tripCount <= 0 || summary.sikharShare <= 0) return { changed: false, driversModified: false };

  const phone10 = normalizePhone10(phone);
  const existing = (invoicesData.invoices || []).find(
    (inv) =>
      inv.source !== 'escrow-deposit' &&
      (inv.leaseId === lease.id || (phone10 && normalizePhone10(inv.driverPhone) === phone10)) &&
      toDateOnly(inv.invoiceDate) === dateOnly
  );
  // Invoices raised by hand, and invoices that were waived, stay as the admin left them.
  if (existing && (!existing.autoGenerated || existing.source !== 'rapido-sharing' || existing.status === 'Waived')) {
    return { changed: false, driversModified: false };
  }
  const total = summary.sikharShare;
  // A lower trip count means trips are missing from the data, not that less was earned.
  if (existing && (total === Number(existing.totalAmount) || summary.tripCount < Number(existing.rapidoMeta?.tripCount || 0))) {
    return { changed: false, driversModified: false };
  }

  const loginStats = computeLoginHoursForDriver(getAllTripsForDate(dateOnly), phone, vehicleReg, dateOnly);
  const { driverSharePercent, sikharSharePercent, appliedSlab } = summary;
  const details = {
    baseAmount: total,
    gstPercent: 0,
    gstAmount: 0,
    totalAmount: total,
    source: 'rapido-sharing',
    rapidoMeta: {
      date: dateOnly,
      tripCount: summary.tripCount,
      grossEarnings: summary.grossEarnings,
      netEarnings: summary.netEarnings,
      driverShare: summary.driverShare,
      sikharShare: summary.sikharShare,
      driverSharePercent,
      sikharSharePercent,
      appliedSlab,
      loginHours: loginStats.loginHours,
      loginMinutes: loginStats.loginMinutes,
      loginHoursLabel: loginStats.loginHoursLabel
    },
    notes: `Rapido Revenue Share (${driverSharePercent}% Driver / ${sikharSharePercent}% Sikhar${appliedSlab ? ` · Slab ${appliedSlab.label}` : ''} on ${summary.tripCount} trips).`
  };

  if (existing) {
    return { changed: true, driversModified: applyInvoiceTotalChange(driversData, existing, details).driverModified };
  }

  const invoice = buildLeaseInvoice(lease, dateOnly, { ...details, balanceDue: total });
  const walletRes = applyWalletSettlementForInvoice(driversData, invoice, {
    txType: 'Rapido Share Auto-Debit',
    txMethodLabel: `Rapido Invoice ${invoice.invoiceNumber} (${driverSharePercent}/${sikharSharePercent})`
  });
  invoicesData.invoices.unshift(invoice);
  lease.lastInvoiceId = invoice.invoiceNumber;
  return { changed: true, driversModified: walletRes.driverModified };
}

// Creates the invoices that are due. Runs at start, every 15 minutes, and when lists are opened.
export function reconcileDailyLeaseInvoices() {
  if (!isStoreWritable()) return { createdCount: 0 };
  const leasesData = readJson(LEASES_FILE, { summary: {}, leases: [] });
  const invoicesData = readJson(INVOICES_FILE, { summary: {}, invoices: [] });
  const driversData = readJson(DRIVERS_FILE, { drivers: [] });
  const todayStr = getTodayDateOnly();
  const yesterdayStr = addDaysToDateOnly(todayStr, -1);

  let createdCount = 0;
  let driversModified = false;

  for (const lease of (leasesData.leases || [])) {
    if (lease.status !== 'Active') continue;
    const startOnly = toDateOnly(lease.startDate) || todayStr;
    const endOnly = toDateOnly(lease.endDate);
    if (startOnly > todayStr) continue;
    if (endOnly && todayStr > endOnly) continue;

    const matchedDriver = (driversData.drivers || []).find(d => matchesDriverSafe(d, lease));
    const activeSwapPlate = matchedDriver?.todayVehicle?.isTemporary
      ? String(matchedDriver.todayVehicle.registration || '').trim().toUpperCase()
      : '';

    if (!isFixedLeaseRecord(lease)) {
      // Yesterday is checked as well, for trips that ended after the last run of the day.
      for (const dateOnly of [yesterdayStr, todayStr]) {
        if (dateOnly < startOnly) continue;
        const result = reconcileRevenueShareDay(lease, dateOnly, invoicesData, driversData, activeSwapPlate);
        if (result.changed) createdCount++;
        if (result.driversModified) driversModified = true;
      }
      continue;
    }

    const rate = Number(lease.rateAmount || 0);
    if (rate <= 0) continue;

    const stepDays = billingStepDays(lease);
    let cursor = firstBillingDate(startOnly, stepDays, todayStr);
    let guard = 0;

    while (cursor <= todayStr && guard < 45) {
      guard++;
      const billingDate = cursor;
      cursor = addDaysToDateOnly(cursor, stepDays);
      if (isLeaseDateOnLeave(lease, billingDate, leasesData.leaves || [])) continue;
      if (lease.openingChargedDate === billingDate) continue;

      const alreadyExists = (invoicesData.invoices || []).some(
        inv =>
          inv.source !== 'escrow-deposit' &&
          (inv.leaseId ? inv.leaseId === lease.id : inv.leaseNumber === lease.leaseNumber) &&
          toDateOnly(inv.invoiceDate) === billingDate
      );
      if (alreadyExists) continue;

      const gstPct = lease.taxPercent !== undefined && lease.taxPercent !== null
        ? Math.max(0, Number(lease.taxPercent) || 0)
        : 5;
      const base = lease.baseRateAmount !== undefined && lease.baseRateAmount !== null
        ? Number(lease.baseRateAmount)
        : (gstPct > 0 ? roundMoney(rate / (1 + gstPct / 100)) : rate);
      const gst = lease.gstAmountPerDay !== undefined && lease.gstAmountPerDay !== null
        ? Number(lease.gstAmountPerDay)
        : roundMoney(rate - base);

      const invoice = buildLeaseInvoice(lease, billingDate, {
        baseAmount: base,
        gstPercent: gstPct,
        gstAmount: gst,
        totalAmount: rate,
        balanceDue: rate,
        notes: activeSwapPlate
          ? `${lease.billingFrequency || 'Daily'} lease invoice (${formatDisplayDate(billingDate)}) · Swap vehicle ${activeSwapPlate} active (lease continues).`
          : `${lease.billingFrequency || 'Daily'} lease invoice (${formatDisplayDate(billingDate)}).`
      });
      const walletRes = applyWalletSettlementForInvoice(driversData, invoice, {
        txType: `${lease.billingFrequency || 'Daily'} Lease Auto-Debit (${lease.leaseNumber})`,
        txMethodLabel: `${lease.vehicleRegistration} · ${invoice.invoiceNumber}`
      });
      if (walletRes.driverModified) driversModified = true;

      invoicesData.invoices.unshift(invoice);
      lease.lastInvoiceId = invoice.invoiceNumber;
      createdCount++;
    }
  }

  if (createdCount > 0) {
    recalculateInvoiceSummaries(invoicesData);
    writeJson(INVOICES_FILE, invoicesData);
    writeJson(LEASES_FILE, leasesData);
    if (driversModified) writeJson(DRIVERS_FILE, driversData);
  }

  return { createdCount };
}

function recalculateLeaseSummary(leasesData) {
  const list = leasesData.leases || [];
  leasesData.summary = leasesData.summary || {};
  leasesData.summary.totalLeases = list.length;
  leasesData.summary.activeLeases = list.filter(l => l.status === 'Active').length;
  leasesData.summary.pendingActivation = list.filter(l => l.status?.toLowerCase().includes('pending')).length;
  leasesData.summary.endedLeases = list.filter(l => l.status === 'Ended' || l.status === 'Expired').length;
  leasesData.summary.fixedLeases = list.filter(l => l.dealType === 'Fixed Lease').length;
  leasesData.summary.revenueShareLeases = list.filter(l => l.dealType === 'Revenue Share').length;
  leasesData.summary.totalEscrowDeposits = list
    .filter(l => l.depositStatus === 'Held in Escrow')
    .reduce((sum, l) => sum + (Number(l.depositPaid || l.securityDeposit) || 0), 0);
  leasesData.summary.pendingEscrowDeposits = list
    .filter(l => l.depositStatus === 'Pending')
    .reduce((sum, l) => sum + (Number(l.depositPending || l.securityDeposit) || 0), 0);
}

function releaseDriverAndVehicleForLease(lease, allLeases, driversData, fleetData) {
  const leaseReg = String(lease.vehicleRegistration || '').trim().toUpperCase();

  const leaseDriver = {
    id: lease.driverId,
    phone: lease.driverPhone || lease.customerPhone,
    name: lease.driverName || lease.customerName
  };
  const otherActiveDriverLease = (allLeases || []).some(l =>
    l.id !== lease.id &&
    l.status === 'Active' &&
    matchesDriverSafe(leaseDriver, l)
  );

  const matchedDriver = (driversData.drivers || []).find(d => matchesDriverSafe(d, lease));

  if (matchedDriver) {
    if (matchedDriver.deal && (!matchedDriver.deal.leaseId || matchedDriver.deal.leaseId === lease.id)) {
      matchedDriver.deal.leaseStatus = lease.status;
      matchedDriver.deal.endDate = lease.endDate || matchedDriver.deal.endDate || null;
      matchedDriver.deal.endedAt = lease.endedAt || new Date().toISOString();
    }
    if (!otherActiveDriverLease) {
      const driverReg = String(matchedDriver.vehicle?.registration || '').trim().toUpperCase();
      if (!leaseReg || !driverReg || driverReg === leaseReg) {
        matchedDriver.vehicle = null;
      }
      if (matchedDriver.status === 'On Duty' || !matchedDriver.status) {
        matchedDriver.status = 'Ready';
      }
    }
  }

  if (leaseReg) {
    const otherActiveVehicleLease = (allLeases || []).some(
      l => l.id !== lease.id && l.status === 'Active' && String(l.vehicleRegistration || '').trim().toUpperCase() === leaseReg
    );
    if (!otherActiveVehicleLease) {
      const matchedVehicle = (fleetData.vehicles || []).find(
        v => String(v.registration || '').trim().toUpperCase() === leaseReg
      );
      if (matchedVehicle) {
        // A vehicle under repair stays in the workshop when its lease ends.
        if (matchedVehicle.status !== 'At Workshop' && matchedVehicle.status !== 'Breakdown') {
          matchedVehicle.status = 'Ready to Deploy';
        }
        matchedVehicle.driver = 'Unassigned';
        matchedVehicle.driverPhone = '—';
        matchedVehicle.driverStatus = 'Available in Yard';
        if ('assignedDriver' in matchedVehicle) matchedVehicle.assignedDriver = null;
        if ('currentDriver' in matchedVehicle) matchedVehicle.currentDriver = null;
      }
    }
  }
}

export function reconcileExpiredLeases() {
  if (!isStoreWritable()) return { updatedCount: 0 };
  const leasesData = readJson(LEASES_FILE, { summary: {}, leases: [] });
  const list = leasesData.leases || [];
  const todayStr = getTodayDateOnly();
  const expiredNow = [];

  for (const lease of list) {
    if (lease.status !== 'Active' || !lease.endDate) continue;
    const endDateStr = toDateOnly(lease.endDate);
    if (endDateStr && todayStr > endDateStr) {
      lease.status = 'Ended';
      lease.endedAt = lease.endedAt || new Date().toISOString();
      lease.endReason = lease.endReason || 'Lease end date reached';
      expiredNow.push(lease);
    }
  }

  if (expiredNow.length === 0) {
    return { updatedCount: 0 };
  }

  const driversData = readJson(DRIVERS_FILE, { drivers: [] });
  const fleetData = readJson(FLEET_FILE, { vehicles: [] });

  for (const lease of expiredNow) {
    releaseDriverAndVehicleForLease(lease, list, driversData, fleetData);
  }

  recalculateLeaseSummary(leasesData);
  writeJson(LEASES_FILE, leasesData);
  writeJson(DRIVERS_FILE, driversData);
  writeJson(FLEET_FILE, fleetData);

  return { updatedCount: expiredNow.length };
}

function syncDriverFromLease(lease) {
  if (!lease) return;
  const driversData = readJson(DRIVERS_FILE, { drivers: [] });
  const driver = (driversData.drivers || []).find(d => matchesDriverSafe(d, lease));
  if (!driver) return;
  driver.deal = {
    ...(driver.deal || {}),
    type: lease.dealType,
    rate: lease.rateDisplay,
    deposit: `₹${Number(lease.securityDeposit || 0).toLocaleString('en-IN')} (Secured in Escrow)`,
    frequency: lease.billingFrequency,
    taxRule: lease.taxPercent ? `GST ${lease.taxPercent}%` : '',
    startDate: lease.startDate,
    endDate: lease.endDate || null,
    agreementVersion: lease.agreementVersion,
    agreementSigned: lease.agreementSigned === true,
    depositReceipt: lease.depositReceipt,
    depositStatus: lease.depositStatus,
    leaseId: lease.id,
    leaseStatus: lease.status,
    lastAmendment: new Date().toISOString()
  };
  writeJson(DRIVERS_FILE, driversData);
}

// =========================================================================
// 1. LEASES / BOOKINGS ENDPOINTS
// =========================================================================

// GET /api/rentals/leases - List all leases with filters
router.get('/leases', (req, res) => {
  reconcileExpiredLeases();
  reconcileDailyLeaseInvoices();
  const { status, dealType, search } = req.query;
  const data = readJson(LEASES_FILE, { summary: {}, leases: [] });
  let list = data.leases || [];

  if (status && status !== 'all') {
    const sQuery = status.toLowerCase();
    list = list.filter(l =>
      l.status && (
        l.status.toLowerCase() === sQuery ||
        (sQuery === 'pending' && l.status.toLowerCase().includes('pending')) ||
        (sQuery === 'active' && l.status.toLowerCase() === 'active') ||
        (sQuery === 'ended' && (l.status.toLowerCase() === 'ended' || l.status.toLowerCase() === 'expired'))
      )
    );
  }

  if (dealType && dealType !== 'all') {
    const dQuery = dealType.toLowerCase();
    list = list.filter(l =>
      l.dealType && (
        l.dealType.toLowerCase().includes(dQuery) ||
        (dQuery === 'fixed' && l.dealType.toLowerCase().includes('fixed')) ||
        (dQuery === 'revenue' && l.dealType.toLowerCase().includes('revenue'))
      )
    );
  }

  if (search && search.trim() !== '') {
    const q = search.trim().toLowerCase();
    list = list.filter(l =>
      l.customerName?.toLowerCase().includes(q) ||
      l.customerPhone?.toLowerCase().includes(q) ||
      l.driverName?.toLowerCase().includes(q) ||
      l.vehicleRegistration?.toLowerCase().includes(q) ||
      l.vehicleModel?.toLowerCase().includes(q) ||
      l.id?.toLowerCase().includes(q) ||
      l.leaseNumber?.toLowerCase().includes(q)
    );
  }

  const todayStr = getTodayDateOnly();
  const allLeaves = Array.isArray(data.leaves) ? data.leaves : [];
  const enrichedList = list.map((l) => {
    const approvedLeaveDates = getApprovedLeaveDatesForLease(l, allLeaves);
    const leaseLeaves = getLeaseLeaves(l, allLeaves);
    const isRev = String(l.dealType || '').toLowerCase().includes('revenue');
    const hasCustomSlabs = Array.isArray(l.revenueSlabs) && l.revenueSlabs.length > 0;
    const normalizedSlabs = isRev ? (hasCustomSlabs ? l.revenueSlabs : DEFAULT_RAPIDO_REVENUE_SLABS) : [];
    const normalizedRateDisplay = isRev
      ? (hasCustomSlabs ? (l.rateDisplay || `${l.revenueSlabs.length} Daily Earning Slabs`) : `${DEFAULT_RAPIDO_REVENUE_SLABS.length} Daily Earning Slabs`)
      : l.rateDisplay;
    return {
      ...l,
      revenueSlabs: isRev ? normalizedSlabs : l.revenueSlabs,
      rateDisplay: normalizedRateDisplay,
      approvedLeaveDates,
      todayOnLeave: approvedLeaveDates.includes(todayStr),
      leaves: leaseLeaves
    };
  });

  res.json({
    success: true,
    data: {
      summary: data.summary,
      leases: enrichedList,
      leaves: allLeaves,
      totalCount: (data.leases || []).length,
      filteredCount: enrichedList.length
    }
  });
});

// GET /api/rentals/leases/:id - Single Lease Detail
router.get('/leases/:id', (req, res) => {
  reconcileExpiredLeases();
  const { id } = req.params;
  const data = readJson(LEASES_FILE, { summary: {}, leases: [] });
  const lease = (data.leases || []).find(l => l.id === id || l.leaseNumber === id);
  if (!lease) {
    return res.status(404).json({ success: false, message: 'Lease agreement not found.' });
  }
  res.json({ success: true, data: lease });
});

function findLeaseOverlapConflict(leasesList = [], candidate = {}, excludeLeaseId = null) {
  const todayStr = getTodayDateOnly();
  const candStart = toDateOnly(candidate.startDate) || todayStr;
  const candEnd = toDateOnly(candidate.endDate) || '9999-12-31';
  const candVeh = String(candidate.vehicleRegistration || '').trim().toUpperCase().replace(/\s+/g, '');
  const candPhone10 = normalizePhone10(candidate.driverPhone || candidate.customerPhone);
  const candDriverId = String(candidate.driverId || '').trim().toLowerCase();
  const candName = String(candidate.driverName || candidate.customerName || '').trim().toLowerCase();

  for (const existing of (leasesList || [])) {
    if (!existing) continue;
    if (excludeLeaseId && (existing.id === excludeLeaseId || existing.leaseNumber === excludeLeaseId)) continue;
    const st = String(existing.status || '').trim().toLowerCase();
    if (st === 'ended' || st === 'expired' || st === 'cancelled') continue;

    const exEnd = toDateOnly(existing.endDate) || '9999-12-31';
    if (exEnd < todayStr) continue;
    const exStart = toDateOnly(existing.startDate) || '1970-01-01';

    // Date range overlap check: [candStart, candEnd] overlaps [exStart, exEnd]
    if (!(candStart <= exEnd && exStart <= candEnd)) continue;

    const exVeh = String(existing.vehicleRegistration || '').trim().toUpperCase().replace(/\s+/g, '');
    const exPhone10 = normalizePhone10(existing.driverPhone || existing.customerPhone);
    const exDriverId = String(existing.driverId || '').trim().toLowerCase();
    const exName = String(existing.driverName || existing.customerName || '').trim().toLowerCase();
    const untilLabel = existing.endDate ? formatDisplayDate(existing.endDate) : 'lease ends';

    if (candVeh && exVeh && candVeh === exVeh) {
      return {
        field: 'vehicle',
        lease: existing,
        message: `Vehicle ${existing.vehicleRegistration} is already assigned to ${existing.driverName || existing.customerName} on ${existing.leaseNumber} until ${untilLabel}. It cannot be assigned again until the end date is over.`
      };
    }

    if (candPhone10 && exPhone10 && candPhone10 === exPhone10) {
      return {
        field: 'phone',
        lease: existing,
        message: `Phone number ${existing.driverPhone || existing.customerPhone} is already assigned on ${existing.leaseNumber} (${existing.vehicleRegistration}) until ${untilLabel}. It cannot be assigned again until the end date is over.`
      };
    }

    if ((candDriverId && exDriverId && candDriverId === exDriverId) || (candName && exName && candName === exName)) {
      return {
        field: 'driver',
        lease: existing,
        message: `Driver ${existing.driverName || existing.customerName} is already assigned on ${existing.leaseNumber} (${existing.vehicleRegistration}) until ${untilLabel}. They cannot be assigned again until the end date is over.`
      };
    }
  }
  return null;
}

// POST /api/rentals/leases - Create New Lease (PDF Step 01 to 06)
router.post('/leases', (req, res) => {
  const {
    customerName,
    customerPhone,
    aadhaar = '',
    drivingLicence,
    address = '',
    referenceName = '',
    referencePhone = '',
    dealType = '', // 'Fixed Lease' | 'Revenue Share'
    billingFrequency = '', // 'Daily' | 'Weekly' | 'Monthly'
    rateAmount = 0,
    baseRateAmount,
    gstAmountPerDay,
    gstIncludedInRate = false,
    driverSharePercent = 75,
    sikharSharePercent = 25,
    revenueSlabs = [],
    rapidoDriverId = '',
    taxPercent = 5,
    securityDeposit = 0,
    depositStatus = 'Pending',
    depositPaid,
    depositPending,
    depositReceiptRef = '',
    isDepositConfirmed = false,
    agreementSigned = false,
    vehicleRegistration = '',
    vehicleModel = '',
    vehicleType = '',
    driverId = '',
    driverName = '',
    driverPhone = '',
    startDate = '',
    endDate = '',
    autoActivate = false
  } = req.body;

  if (!customerName || !customerPhone || !vehicleRegistration || !dealType || !billingFrequency) {
    return res.status(400).json({
      success: false,
      message: 'Customer Name, Mobile Phone, lease model, billing frequency, and Vehicle Asset selection are required.'
    });
  }

  const normalizedStartDate = toDateOnly(startDate) || getTodayDateOnly();
  const normalizedEndDate = toDateOnly(endDate);
  if (!normalizedEndDate) {
    return res.status(400).json({
      success: false,
      message: 'Lease End Date is required.'
    });
  }
  if (normalizedEndDate < normalizedStartDate) {
    return res.status(400).json({
      success: false,
      message: 'Lease End Date cannot be earlier than the Start Date.'
    });
  }

  reconcileExpiredLeases();
  const data = readJson(LEASES_FILE, { summary: {}, leases: [] });

  const overlapConflict = findLeaseOverlapConflict(data.leases, {
    vehicleRegistration,
    driverId,
    driverName: driverName || customerName,
    customerName,
    driverPhone: driverPhone || customerPhone,
    customerPhone,
    startDate: normalizedStartDate,
    endDate: normalizedEndDate
  });
  if (overlapConflict) {
    return res.status(409).json({
      success: false,
      message: overlapConflict.message,
      conflict: {
        field: overlapConflict.field,
        leaseNumber: overlapConflict.lease?.leaseNumber,
        endDate: overlapConflict.lease?.endDate
      }
    });
  }
  const orderId = `ORD-26-${uniqueSuffix()}`;
  const leaseNumber = `LSE-2026-${String(nextSequence(data.leases.map(l => l.leaseNumber), /^LSE-2026-(\d+)$/)).padStart(4, '0')}`;

  const isRevShare = dealType.toLowerCase().includes('revenue');
  const cleanTaxPct = Math.max(0, Number(taxPercent) || 0);
  const resolvedBaseRate = isRevShare
    ? 0
    : Number(baseRateAmount !== undefined && baseRateAmount !== null ? baseRateAmount : rateAmount) || 0;
  const resolvedGstPerDay = isRevShare
    ? 0
    : Number(gstAmountPerDay !== undefined && gstAmountPerDay !== null
        ? gstAmountPerDay
        : Math.round(resolvedBaseRate * (cleanTaxPct / 100) * 100) / 100);
  const numericRate = isRevShare
    ? 0
    : (gstIncludedInRate || baseRateAmount !== undefined
        ? Math.round((resolvedBaseRate + resolvedGstPerDay) * 100) / 100
        : (Number(rateAmount) || 0));

  const isConfirmed = isDepositConfirmed === true;
  const depStatus = isConfirmed ? 'Held in Escrow' : 'Pending';
  const numDeposit = Number(securityDeposit) || 0;
  const paidAmt = isConfirmed ? numDeposit : (Number(depositPaid) || 0);
  const pendAmt = isConfirmed ? 0 : (depositPending !== undefined ? Number(depositPending) : numDeposit);

  const sanitizedSlabs = isRevShare && Array.isArray(revenueSlabs)
    ? revenueSlabs
        .filter(s => s && (s.driverPercent !== undefined || s.sikharPercent !== undefined))
        .map(s => {
          const minAmount = Math.max(0, Number(s.minAmount) || 0);
          const maxAmount = (s.maxAmount === '' || s.maxAmount === null || s.maxAmount === undefined)
            ? null
            : Number(s.maxAmount);
          const driverPercent = Math.min(100, Math.max(0, Number(s.driverPercent ?? (100 - Number(s.sikharPercent || 0))) || 0));
          const sikharPercent = Math.round((100 - driverPercent) * 100) / 100;
          return { minAmount, maxAmount, driverPercent, sikharPercent };
        })
        .sort((a, b) => a.minAmount - b.minAmount)
    : [];

  const effectiveSlabs = isRevShare
    ? (sanitizedSlabs.length > 0 ? sanitizedSlabs : DEFAULT_RAPIDO_REVENUE_SLABS)
    : [];

  const newLease = {
    id: orderId,
    leaseNumber,
    customerName: customerName.trim(),
    customerPhone: customerPhone.trim(),
    customerId: `CUST-26-${uniqueSuffix()}`,
    driverId: driverId || null,
    driverName: driverName ? driverName.trim() : null,
    driverPhone: driverPhone ? driverPhone.trim() : null,
    aadhaar,
    drivingLicence: drivingLicence || null,
    address,
    referenceName,
    referencePhone,
    vehicleRegistration: vehicleRegistration.trim().toUpperCase(),
    vehicleModel: vehicleModel || '',
    vehicleType: vehicleType || '',
    dealType: isRevShare ? 'Revenue Share' : 'Fixed Lease',
    billingFrequency,
    baseRateAmount: isRevShare ? 0 : resolvedBaseRate,
    gstAmountPerDay: isRevShare ? 0 : resolvedGstPerDay,
    gstIncludedInRate: !isRevShare,
    rateAmount: numericRate,
    rateDisplay: isRevShare
      ? `${effectiveSlabs.length} Daily Earning Slabs`
      : `₹${numericRate.toLocaleString('en-IN')} / ${billingFrequency.toLowerCase()}${cleanTaxPct > 0 ? ` (Incl. ${cleanTaxPct}% GST)` : ''}`,
    taxPercent: cleanTaxPct,
    driverSharePercent: isRevShare ? (effectiveSlabs[0]?.driverPercent ?? 20) : null,
    sikharSharePercent: isRevShare ? (effectiveSlabs[0]?.sikharPercent ?? 80) : null,
    revenueSlabs: effectiveSlabs,
    rapidoDriverId: isRevShare ? (rapidoDriverId || null) : null,
    securityDeposit: numDeposit,
    depositStatus: depStatus,
    depositPaid: paidAmt,
    depositPending: pendAmt,
    depositReceipt: isConfirmed ? (depositReceiptRef || `UTR-ESC-${uniqueSuffix()}`) : null,
    agreementVersion: agreementSigned === true ? 'v1.0 (Executed)' : null,
    agreementSigned: agreementSigned === true,
    signedDate: agreementSigned === true ? new Date().toISOString() : null,
    startDate: normalizedStartDate,
    endDate: normalizedEndDate,
    status: autoActivate && agreementSigned === true && isConfirmed ? 'Active' : 'Pending Activation',
    invoiceSchedule: isRevShare ? 'Rapido API Settlement Feed Sync' : `${billingFrequency} Debit on Billing Date`,
    lastInvoiceId: null,
    openingChargedDate: (!isRevShare && numericRate > 0) ? normalizedStartDate : null,
    walletChargeApplied: false,
    walletChargeStatus: isRevShare ? 'Revenue Share' : 'Not Charged',
    walletDeducted: 0,
    walletPending: 0,
    notes: isRevShare ? 'Rapido revenue share agreement.' : 'Fixed commercial fleet lease agreement.'
  };

  // Sync with Drivers & automatically deduct lease cost from Driver Wallet (or record Pending Lease)
  const driversData = readJson(DRIVERS_FILE, { drivers: [] });
  const matchedDriver = (driversData.drivers || []).find(d => matchesDriverSafe(d, newLease));

  if (matchedDriver) {
    matchedDriver.deal = {
      type: newLease.dealType,
      rate: newLease.rateDisplay,
      deposit: `₹${newLease.securityDeposit.toLocaleString('en-IN')} (Secured in Escrow)`,
      frequency: newLease.billingFrequency,
      taxRule: newLease.taxPercent ? `GST ${newLease.taxPercent}%` : '',
      startDate: newLease.startDate,
      endDate: newLease.endDate,
      contractMonths: 0,
      agreementVersion: newLease.agreementVersion,
      agreementSigned: newLease.agreementSigned,
      depositReceipt: newLease.depositReceipt,
      depositStatus: newLease.depositStatus,
      leaseId: newLease.id,
      leaseStatus: newLease.status
    };

    if (newLease.status === 'Active' && newLease.vehicleRegistration) {
      matchedDriver.vehicle = {
        registration: newLease.vehicleRegistration,
        model: newLease.vehicleModel,
        type: newLease.vehicleType,
        status: 'Assigned 1:1'
      };
      if (matchedDriver.status !== 'On Leave' && matchedDriver.status !== 'Suspended') {
        matchedDriver.status = 'On Duty';
      }
    }

    const leaseHasStarted =
      newLease.status === 'Active' &&
      (!normalizedStartDate || normalizedStartDate <= getTodayDateOnly());

    // Automatic Wallet Cost Deduction for Fixed Lease ONLY once lease is Active & started
    if (!isRevShare && numericRate > 0 && leaseHasStarted) {
      if (!matchedDriver.wallet) {
        matchedDriver.wallet = {
          postedBalance: 0,
          activeHolds: 0,
          spendableBalance: 0,
          outstandingDues: 0,
          pendingLeaseDues: 0,
          pendingLeases: [],
          status: 'Zero Balance',
          recentTransactions: []
        };
      }

      const dateStr =
        new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) +
        ', ' +
        new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
      const availableSpendable = Math.max(0, Number(matchedDriver.wallet.spendableBalance) || 0);
      const currentPosted = Number(matchedDriver.wallet.postedBalance) || 0;
      const deductedNow = availableSpendable > 0 ? Math.round(Math.min(availableSpendable, numericRate) * 100) / 100 : 0;
      const shortfall = Math.max(0, Math.round((numericRate - deductedNow) * 100) / 100);
      const nextSpendable = Math.round((availableSpendable - deductedNow) * 100) / 100;
      const nextPosted = Math.round((currentPosted - deductedNow) * 100) / 100;

      matchedDriver.wallet.spendableBalance = nextSpendable;
      matchedDriver.wallet.postedBalance = nextPosted;

      if (deductedNow > 0) {
        const paidTxn = {
          id: `WTX-LSE-${uniqueSuffix()}`,
          date: dateStr,
          forDate: formatDisplayDate(normalizedStartDate),
          type: `Lease Rental Auto-Debit (${newLease.leaseNumber})`,
          amount: `-₹${deductedNow.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
          method: shortfall > 0
            ? `${newLease.vehicleRegistration} · Partial Wallet Debit (₹${deductedNow.toLocaleString('en-IN')} cut · ₹${shortfall.toLocaleString('en-IN')} remaining)`
            : `${newLease.vehicleRegistration} · Deducted from Wallet`,
          balanceAfter: formatWalletBalanceAfter(nextSpendable),
          status: shortfall > 0 ? 'Partial' : 'Settled'
        };
        if (Array.isArray(matchedDriver.wallet.transactionHistory)) {
          matchedDriver.wallet.transactionHistory = [
            paidTxn,
            ...matchedDriver.wallet.transactionHistory
          ];
        }
        matchedDriver.wallet.recentTransactions = [
          paidTxn,
          ...(matchedDriver.wallet.recentTransactions || [])
        ];
      }

      if (shortfall <= 0) {
        if (Number(matchedDriver.wallet.outstandingDues || 0) > 0) {
          matchedDriver.wallet.status = 'Pending Lease';
        } else if (nextSpendable > 500) {
          matchedDriver.wallet.status = 'Healthy';
        } else if (nextSpendable > 0) {
          matchedDriver.wallet.status = 'Low Balance';
        } else {
          matchedDriver.wallet.status = 'Zero Balance';
        }
        matchedDriver.wallet.lastTopup = `${dateStr} · Lease Paid (-₹${deductedNow.toLocaleString('en-IN')})`;

        newLease.walletChargeApplied = true;
        newLease.walletChargeStatus = 'Paid from Wallet';
        newLease.walletDeducted = deductedNow;
        newLease.walletPending = 0;
      } else {
        matchedDriver.wallet.outstandingDues = Math.round(((Number(matchedDriver.wallet.outstandingDues) || 0) + shortfall) * 100) / 100;
        matchedDriver.wallet.pendingLeaseDues = Math.round(((Number(matchedDriver.wallet.pendingLeaseDues) || 0) + shortfall) * 100) / 100;
        matchedDriver.wallet.status = 'Pending Lease';
        matchedDriver.wallet.pendingLeases = [
          {
            leaseId: newLease.id,
            leaseNumber: newLease.leaseNumber,
            vehicleRegistration: newLease.vehicleRegistration,
            vehicleModel: newLease.vehicleModel,
            dealType: newLease.dealType,
            billingFrequency: newLease.billingFrequency,
            totalAmount: numericRate,
            paidAmount: deductedNow,
            pendingAmount: shortfall,
            status: deductedNow > 0 ? 'Partially Paid' : 'Pending Lease',
            createdAt: new Date().toISOString()
          },
          ...(matchedDriver.wallet.pendingLeases || [])
        ];
        matchedDriver.wallet.lastTopup = deductedNow > 0
          ? `${dateStr} · Partial Lease Paid (-₹${deductedNow.toLocaleString('en-IN')}) · ₹${shortfall.toLocaleString('en-IN')} Due`
          : `Pending Lease: ₹${shortfall.toLocaleString('en-IN')} Due (${newLease.leaseNumber})`;

        newLease.walletChargeApplied = deductedNow > 0;
        newLease.walletChargeStatus = deductedNow > 0 ? 'Partially Paid' : 'Pending Lease';
        newLease.walletDeducted = deductedNow;
        newLease.walletPending = shortfall;
      }
    }

    writeJson(DRIVERS_FILE, driversData);
  }

  data.leases.unshift(newLease);
  recalculateLeaseSummary(data);

  writeJson(LEASES_FILE, data);

  // Update Fleet vehicle status to On Road when lease is Active
  if (newLease.status === 'Active' && newLease.vehicleRegistration) {
    const fleetData = readJson(FLEET_FILE, { vehicles: [] });
    const matchedVehicle = (fleetData.vehicles || []).find(v => v.registration === newLease.vehicleRegistration);
    if (matchedVehicle) {
      matchedVehicle.status = 'On Road';
      matchedVehicle.driver = newLease.driverName || newLease.customerName;
      matchedVehicle.driverPhone = newLease.driverPhone || newLease.customerPhone;
      matchedVehicle.driverStatus = 'On Duty';
      writeJson(FLEET_FILE, fleetData);
    }
  }

  // Generate initial invoice synced with wallet deduction status ONLY once Active & started
  if (!isRevShare && newLease.status === 'Active' && (!normalizedStartDate || normalizedStartDate <= getTodayDateOnly())) {
    const invoicesData = readJson(INVOICES_FILE, { summary: {}, invoices: [] });
    const invId = `INV-26-${uniqueSuffix()}`;
    const gstPct = newLease.taxPercent !== undefined && newLease.taxPercent !== null
      ? Math.max(0, Number(newLease.taxPercent) || 0)
      : 5;
    const base = newLease.baseRateAmount !== undefined && newLease.baseRateAmount !== null
      ? Number(newLease.baseRateAmount)
      : (gstPct > 0 ? Math.round((newLease.rateAmount / (1 + gstPct / 100)) * 100) / 100 : newLease.rateAmount);
    const gst = newLease.gstAmountPerDay !== undefined && newLease.gstAmountPerDay !== null
      ? Number(newLease.gstAmountPerDay)
      : Math.round((newLease.rateAmount - base) * 100) / 100;
    const paidFromWallet = Number(newLease.walletDeducted || 0);
    const remainingDue = Math.max(0, Math.round((newLease.rateAmount - paidFromWallet) * 100) / 100);
    const invStatus = remainingDue <= 0 ? 'Paid' : paidFromWallet > 0 ? 'Partially Paid' : 'Pending';

    const initialInvoice = {
      id: invId,
      invoiceNumber: invId,
      leaseId: newLease.id,
      leaseNumber: newLease.leaseNumber,
      customerName: newLease.customerName,
      customerId: newLease.customerId,
      driverId: newLease.driverId,
      driverName: newLease.driverName,
      driverPhone: newLease.driverPhone,
      vehicleRegistration: newLease.vehicleRegistration,
      vehicleModel: newLease.vehicleModel,
      invoiceDate: newLease.startDate || getTodayDateOnly(),
      dueDate: newLease.endDate || getTodayDateOnly(),
      startDate: newLease.startDate || getTodayDateOnly(),
      endDate: newLease.endDate || getTodayDateOnly(),
      period: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
      baseAmount: base,
      gstPercent: gstPct,
      gstAmount: gst,
      totalAmount: newLease.rateAmount,
      amountPaid: paidFromWallet,
      balanceDue: remainingDue,
      status: invStatus,
      paymentMethod: paidFromWallet > 0 ? 'Driver Spendable Wallet' : null,
      paidDate: invStatus === 'Paid' ? new Date().toISOString() : null,
      createdAt: new Date().toISOString(),
      paymentHistory: paidFromWallet > 0
        ? [{
            id: `PMT-LSE-${uniqueSuffix()}`,
            receiptNumber: `RCP-LSE-${uniqueSuffix()}`,
            date: new Date().toISOString(),
            amount: paidFromWallet,
            method: 'Driver Spendable Wallet',
            reference: 'WTX-LSE-OPENING',
            balanceRemaining: remainingDue,
            collectedBy: 'System Auto-Debit'
          }]
        : [],
      notes: `Opening ${newLease.billingFrequency} rental invoice (${newLease.walletChargeStatus}).`
    };

    if (matchedDriver?.wallet?.pendingLeases?.length) {
      const matchPl = matchedDriver.wallet.pendingLeases.find(
        (p) => (p.leaseId === newLease.id || p.leaseNumber === newLease.leaseNumber) && !p.invoiceNumber
      );
      if (matchPl) {
        matchPl.invoiceNumber = invId;
        writeJson(DRIVERS_FILE, driversData);
      }
    }

    invoicesData.invoices.unshift(initialInvoice);
    recalculateInvoiceSummaries(invoicesData);
    writeJson(INVOICES_FILE, invoicesData);

    newLease.lastInvoiceId = invId;
    writeJson(LEASES_FILE, data);
  }

  // Generate Escrow Security Deposit Invoice & auto-cut remaining escrow from wallet if pending
  if (numDeposit > 0) {
    const invoicesData = readJson(INVOICES_FILE, { summary: {}, invoices: [] });
    const escrowInvId = `INV-26-${uniqueSuffix()}`;
    const escrowDate = newLease.startDate || getTodayDateOnly();
    const escrowBase = Math.round((numDeposit / 1.05) * 100) / 100;
    const escrowGst = Math.round((numDeposit - escrowBase) * 100) / 100;

    const escrowInvoice = {
      id: escrowInvId,
      invoiceNumber: escrowInvId,
      leaseId: newLease.id,
      leaseNumber: newLease.leaseNumber,
      customerName: newLease.customerName,
      customerId: newLease.customerId,
      driverId: newLease.driverId,
      driverName: newLease.driverName || newLease.customerName,
      driverPhone: newLease.driverPhone || newLease.customerPhone,
      vehicleRegistration: newLease.vehicleRegistration,
      vehicleModel: newLease.vehicleModel,
      dealType: newLease.dealType,
      invoiceDate: escrowDate,
      dueDate: escrowDate,
      startDate: escrowDate,
      endDate: escrowDate,
      period: formatDisplayDate(escrowDate),
      baseAmount: escrowBase,
      gstPercent: 5,
      gstAmount: escrowGst,
      totalAmount: numDeposit,
      amountPaid: paidAmt,
      balanceDue: pendAmt,
      status: pendAmt <= 0 ? 'Paid' : paidAmt > 0 ? 'Partially Paid' : 'Pending',
      paymentMethod: pendAmt <= 0 ? 'Security Deposit' : (paidAmt > 0 ? 'Partial Security Deposit' : null),
      paidDate: pendAmt <= 0 ? new Date().toISOString() : null,
      createdAt: new Date().toISOString(),
      autoGenerated: true,
      source: 'escrow-deposit',
      notes: `Security Deposit Invoice for ${newLease.leaseNumber}.`
    };

    if (pendAmt > 0) {
      const escrowRes = applyWalletSettlementForInvoice(driversData, escrowInvoice, {
        txType: `Security Deposit Auto-Debit (${newLease.leaseNumber})`,
        txMethodLabel: `${newLease.vehicleRegistration} · Security Deposit ${escrowInvId}`
      });
      if (escrowRes.driverModified) {
        if (escrowRes.deductedAmount > 0 || escrowRes.settled) {
          newLease.depositPaid = Number(escrowInvoice.amountPaid || paidAmt);
          newLease.depositPending = Number(escrowInvoice.balanceDue ?? pendAmt);
          newLease.depositStatus = newLease.depositPending <= 0 ? 'Held in Escrow' : 'Pending';
          if (matchedDriver?.deal) {
            matchedDriver.deal.depositStatus = newLease.depositStatus;
          }
          if (newLease.depositPending <= 0 && newLease.agreementSigned) {
            newLease.status = 'Active';
            newLease.activatedAt = new Date().toISOString();
            if (matchedDriver) {
              if (matchedDriver.deal) matchedDriver.deal.leaseStatus = 'Active';
              if (newLease.vehicleRegistration) {
                matchedDriver.vehicle = {
                  registration: newLease.vehicleRegistration,
                  model: newLease.vehicleModel,
                  type: newLease.vehicleType,
                  status: 'Assigned 1:1'
                };
                if (matchedDriver.status !== 'On Leave' && matchedDriver.status !== 'Suspended') {
                  matchedDriver.status = 'On Duty';
                }
                const fleetData = readJson(FLEET_FILE, { vehicles: [] });
                const matchedVehicle = (fleetData.vehicles || []).find(v => v.registration === newLease.vehicleRegistration);
                if (matchedVehicle) {
                  matchedVehicle.driver = newLease.driverName || newLease.customerName;
                  matchedVehicle.driverPhone = newLease.driverPhone || newLease.customerPhone;
                  matchedVehicle.driverStatus = 'On Duty';
                  if (matchedVehicle.status !== 'At Workshop' && matchedVehicle.status !== 'Breakdown') {
                    matchedVehicle.status = 'On Road';
                  }
                  writeJson(FLEET_FILE, fleetData);
                }
              }
            }
          }
        }
        writeJson(DRIVERS_FILE, driversData);
        recalculateLeaseSummary(data);
        writeJson(LEASES_FILE, data);
      }
    }

    invoicesData.invoices.unshift(escrowInvoice);
    recalculateInvoiceSummaries(invoicesData);
    writeJson(INVOICES_FILE, invoicesData);
    newLease.lastInvoiceId = newLease.lastInvoiceId || escrowInvId;
    writeJson(LEASES_FILE, data);

    if (newLease.status === 'Active' && !isRevShare && numericRate > 0 && !newLease.walletChargeApplied && (!normalizedStartDate || normalizedStartDate <= getTodayDateOnly())) {
      reconcileDailyLeaseInvoices();
      const refreshedAfterEscrow = readJson(LEASES_FILE, { leases: [] });
      const updated = (refreshedAfterEscrow.leases || []).find(l => l.id === newLease.id);
      if (updated) Object.assign(newLease, updated);
    }
  }

  if (newLease.status === 'Active' && getTodayDateOnly() > normalizedEndDate) {
    reconcileExpiredLeases();
    const refreshed = readJson(LEASES_FILE, { leases: [] });
    const updatedLease = (refreshed.leases || []).find(l => l.id === newLease.id);
    if (updatedLease) {
      Object.assign(newLease, updatedLease);
    }
  }

  const walletNote =
    newLease.walletChargeStatus === 'Paid from Wallet'
      ? ` ₹${Number(newLease.walletDeducted).toLocaleString('en-IN')} automatically deducted from driver wallet.`
      : newLease.walletChargeStatus === 'Partially Paid'
      ? ` ₹${Number(newLease.walletDeducted).toLocaleString('en-IN')} deducted from wallet · ₹${Number(newLease.walletPending).toLocaleString('en-IN')} remaining due (FIFO).`
      : newLease.walletChargeStatus === 'Pending Lease'
      ? ` Wallet balance insufficient — ₹${Number(newLease.walletPending).toLocaleString('en-IN')} recorded as Pending Lease in driver wallet.`
      : '';

  res.status(201).json({
    success: true,
    message:
      (newLease.status === 'Active'
        ? `Lease ${newLease.leaseNumber} activated for ${newLease.customerName}.`
        : newLease.status === 'Ended'
        ? `Lease ${newLease.leaseNumber} ended on ${newLease.endDate} and vehicle ${newLease.vehicleRegistration} released.`
        : `Lease ${newLease.leaseNumber} saved as Pending Activation for ${newLease.customerName}.`) +
      walletNote,
    data: newLease
  });
});

// POST /api/rentals/leases/:id/sign - Sign Agreement Document (PDF Step 04)
router.post('/leases/:id/sign', (req, res) => {
  const { id } = req.params;
  const data = readJson(LEASES_FILE, { leases: [] });
  const index = (data.leases || []).findIndex(l => l.id === id || l.leaseNumber === id);
  if (index === -1) {
    return res.status(404).json({ success: false, message: 'Lease not found.' });
  }

  data.leases[index].agreementSigned = true;
  data.leases[index].signedDate = new Date().toISOString();
  data.leases[index].agreementVersion = 'v1.0 (Digitally Signed)';
  writeJson(LEASES_FILE, data);
  syncDriverFromLease(data.leases[index]);

  res.json({
    success: true,
    message: `Agreement for lease ${data.leases[index].leaseNumber} successfully signed.`,
    data: data.leases[index]
  });
});

function findOpenDepositInvoice(invoicesData, lease) {
  return (invoicesData.invoices || []).find(
    inv =>
      inv.source === 'escrow-deposit' &&
      (inv.leaseId ? inv.leaseId === lease.id : inv.leaseNumber === lease.leaseNumber) &&
      inv.status !== 'Paid' && inv.status !== 'Waived'
  );
}

// The deposit was received outside the wallet. Its invoice has to be closed as well,
// otherwise the next wallet top-up collects the same deposit again.
function settleDepositInvoice(lease, depositAmount, reference) {
  const invoicesData = readJson(INVOICES_FILE, { summary: {}, invoices: [] });
  const invoice = findOpenDepositInvoice(invoicesData, lease);
  if (!invoice) return;
  const previousDue = invoiceDue(invoice);
  const received = roundMoney(depositAmount - (Number(invoice.amountPaid) || 0));
  if (Number(invoice.totalAmount) !== depositAmount) {
    invoice.totalAmount = depositAmount;
    invoice.baseAmount = roundMoney(depositAmount / (1 + (Number(invoice.gstPercent) || 0) / 100));
    invoice.gstAmount = roundMoney(depositAmount - invoice.baseAmount);
  }
  invoice.amountPaid = depositAmount;
  invoice.balanceDue = 0;
  invoice.status = 'Paid';
  invoice.paymentMethod = 'Security Deposit';
  invoice.paidDate = new Date().toISOString();
  invoice.receiptReference = reference;
  invoice.paymentHistory = Array.isArray(invoice.paymentHistory) ? invoice.paymentHistory : [];
  invoice.paymentHistory.push({
    receiptNumber: `RCP-${uniqueSuffix()}`,
    date: new Date().toISOString(),
    amount: received,
    paymentMethod: 'Security Deposit',
    reference,
    balanceRemaining: 0,
    status: 'Full Settlement',
    collectedBy: 'Finance / Admin Desk'
  });
  recalculateInvoiceSummaries(invoicesData);
  writeJson(INVOICES_FILE, invoicesData);

  const driversData = readJson(DRIVERS_FILE, { drivers: [] });
  const driver = (driversData.drivers || []).find(d => matchesDriverSafe(d, lease));
  if (driver?.wallet) {
    reduceWalletDues(driver.wallet, invoice, previousDue);
    writeJson(DRIVERS_FILE, driversData);
  }
}

function giveVehicleToLeaseDriver(lease) {
  if (lease.status !== 'Active' || !lease.vehicleRegistration) return;
  const driversData = readJson(DRIVERS_FILE, { drivers: [] });
  const driver = (driversData.drivers || []).find(d => matchesDriverSafe(d, lease));
  allocateLeaseVehicle(lease, driver);
  if (driver) writeJson(DRIVERS_FILE, driversData);
}

// POST /api/rentals/leases/:id/deposit - Confirm Escrow Deposit (PDF Step 05)
router.post('/leases/:id/deposit', (req, res) => {
  const { id } = req.params;
  const { amount, reference = `DEP-${uniqueSuffix()}` } = req.body || {};
  const data = readJson(LEASES_FILE, { leases: [] });
  const index = (data.leases || []).findIndex(l => l.id === id || l.leaseNumber === id);
  if (index === -1) {
    return res.status(404).json({ success: false, message: 'Lease not found.' });
  }

  const depositAmount = Number(amount ?? data.leases[index].securityDeposit) || 0;
  if (depositAmount <= 0) {
    return res.status(400).json({ success: false, message: 'A valid security deposit amount is required.' });
  }
  data.leases[index].depositStatus = 'Held in Escrow';
  data.leases[index].securityDeposit = depositAmount;
  data.leases[index].depositPaid = depositAmount;
  data.leases[index].depositPending = 0;
  data.leases[index].depositReceipt = reference;
  if (data.leases[index].agreementSigned !== false && data.leases[index].status === 'Pending Activation') {
    data.leases[index].status = 'Active';
    data.leases[index].activatedAt = new Date().toISOString();
  }

  recalculateLeaseSummary(data);
  writeJson(LEASES_FILE, data);
  syncDriverFromLease(data.leases[index]);
  settleDepositInvoice(data.leases[index], depositAmount, reference);
  giveVehicleToLeaseDriver(data.leases[index]);

  res.json({
    success: true,
    message: `Security deposit of ₹${depositAmount.toLocaleString('en-IN')} confirmed and locked in escrow.`,
    data: data.leases[index]
  });
});

// POST /api/rentals/leases/:id/activate - Final Activation Gate (PDF Step 06)
router.post('/leases/:id/activate', (req, res) => {
  const { id } = req.params;
  reconcileExpiredLeases();
  const data = readJson(LEASES_FILE, { leases: [] });
  const index = (data.leases || []).findIndex(l => l.id === id || l.leaseNumber === id);
  if (index === -1) {
    return res.status(404).json({ success: false, message: 'Lease not found.' });
  }

  const lease = data.leases[index];
  if (!lease.agreementSigned) {
    return res.status(400).json({ success: false, message: 'Activation blocked: Agreement must be signed first.' });
  }
  if (lease.depositStatus !== 'Held in Escrow') {
    return res.status(400).json({ success: false, message: 'Activation blocked: Security deposit must be verified in escrow.' });
  }

  const overlapConflict = findLeaseOverlapConflict(data.leases, lease, lease.id);
  if (overlapConflict) {
    return res.status(409).json({
      success: false,
      message: overlapConflict.message,
      conflict: {
        field: overlapConflict.field,
        leaseNumber: overlapConflict.lease?.leaseNumber,
        endDate: overlapConflict.lease?.endDate
      }
    });
  }

  lease.status = 'Active';
  lease.startDate = lease.startDate || getTodayDateOnly();
  lease.activatedAt = lease.activatedAt || new Date().toISOString();
  recalculateLeaseSummary(data);
  writeJson(LEASES_FILE, data);
  syncDriverFromLease(lease);
  giveVehicleToLeaseDriver(lease);

  res.json({
    success: true,
    message: `Lease ${lease.leaseNumber} is now Active. Vehicle dispatch cleared.`,
    data: lease
  });
});

// POST /api/rentals/leases/:id/end - End Lease & Release Driver/Vehicle
router.post('/leases/:id/end', (req, res) => {
  const { id } = req.params;
  const { reason = 'Ended by Administrator' } = req.body || {};
  const data = readJson(LEASES_FILE, { summary: {}, leases: [] });
  const index = (data.leases || []).findIndex(l => l.id === id || l.leaseNumber === id);
  if (index === -1) {
    return res.status(404).json({ success: false, message: 'Lease not found.' });
  }

  const lease = data.leases[index];
  lease.status = 'Ended';
  lease.endedAt = new Date().toISOString();
  lease.endDate = lease.endDate || getTodayDateOnly();
  lease.endReason = reason;

  const driversData = readJson(DRIVERS_FILE, { drivers: [] });
  const fleetData = readJson(FLEET_FILE, { vehicles: [] });
  releaseDriverAndVehicleForLease(lease, data.leases, driversData, fleetData);
  recalculateLeaseSummary(data);

  writeJson(LEASES_FILE, data);
  writeJson(DRIVERS_FILE, driversData);
  writeJson(FLEET_FILE, fleetData);

  res.json({
    success: true,
    message: `Lease ${lease.leaseNumber} ended and vehicle ${lease.vehicleRegistration} released back to yard.`,
    data: lease
  });
});

// =========================================================================
// 2. INVOICES & RECURRING BILLING ENDPOINTS (FLOW 2)
// =========================================================================

function recalculateInvoiceSummaries(invoicesData) {
  invoicesData.summary = { ...(invoicesData.summary || {}), ...summarizeInvoices(invoicesData.invoices) };
}

// GET /api/rentals/invoices - List invoices with filters
router.get('/invoices', (req, res) => {
  reconcileDailyLeaseInvoices();
  const { status, search, driverId, driverPhone } = req.query;
  const isDriver = req.auth?.role === 'driver';
  const data = readJson(INVOICES_FILE, { summary: {}, invoices: [] });
  const leasesData = readJson(LEASES_FILE, { leases: [] });
  const leaseMap = new Map();
  (leasesData.leases || []).forEach(l => {
    if (l.id) leaseMap.set(l.id, l);
    if (l.leaseNumber) leaseMap.set(l.leaseNumber, l);
  });

  const tripsByDateCache = new Map();
  const getCachedTripsForDate = (dStr) => {
    if (!dStr) return [];
    if (!tripsByDateCache.has(dStr)) {
      tripsByDateCache.set(dStr, getAllTripsForDate(dStr));
    }
    return tripsByDateCache.get(dStr);
  };

  let list = (data.invoices || []).map(inv => {
    const linkedLease = leaseMap.get(inv.leaseId) || leaseMap.get(inv.leaseNumber);
    let rapidoMeta = inv.rapidoMeta;
    if (inv.source === 'rapido-sharing' && (!rapidoMeta || !rapidoMeta.loginHoursLabel)) {
      const invDate = toDateOnly(inv.rapidoMeta?.date || inv.invoiceDate);
      const loginStats = computeLoginHoursForDriver(
        getCachedTripsForDate(invDate),
        inv.driverPhone || inv.customerPhone,
        inv.vehicleRegistration,
        invDate
      );
      rapidoMeta = {
        ...(rapidoMeta || {}),
        loginHours: loginStats.loginHours,
        loginMinutes: loginStats.loginMinutes,
        loginHoursLabel: loginStats.loginHoursLabel
      };
    }
    return {
      ...inv,
      rapidoMeta,
      startDate: inv.startDate || linkedLease?.startDate || inv.invoiceDate || null,
      endDate: inv.endDate || linkedLease?.endDate || inv.dueDate || inv.invoiceDate || null
    };
  });

  // Filter specifically for driver portal if driverId or driverPhone provided
  if (driverId || driverPhone) {
    const targetDriver = { id: (driverId || '').trim(), phone: (driverPhone || '').trim() };
    list = list.filter(i => matchesDriverSafe(targetDriver, i));
  }

  if (status && status !== 'all') {
    const s = status.toLowerCase();
    if (s === 'pending') {
      list = list.filter(i => i.status?.toLowerCase() === 'pending' || i.status?.toLowerCase() === 'partially paid' || (Number(i.balanceDue) > 0 && i.status?.toLowerCase() !== 'waived'));
    } else if (s === 'paid') {
      list = list.filter(i => i.status?.toLowerCase() === 'paid');
    } else {
      list = list.filter(i => i.status?.toLowerCase() === s);
    }
  }

  if (search && search.trim() !== '') {
    const q = search.trim().toLowerCase();
    list = list.filter(i =>
      i.customerName?.toLowerCase().includes(q) ||
      i.driverName?.toLowerCase().includes(q) ||
      i.driverPhone?.toLowerCase().includes(q) ||
      i.vehicleRegistration?.toLowerCase().includes(q) ||
      i.invoiceNumber?.toLowerCase().includes(q) ||
      i.id?.toLowerCase().includes(q)
    );
  }

  res.json({
    success: true,
    data: {
      summary: isDriver ? summarizeInvoices(list) : data.summary,
      invoices: list,
      totalCount: isDriver ? list.length : (data.invoices || []).length,
      filteredCount: list.length
    }
  });
});

// POST /api/rentals/invoices - Generate New Invoice
router.post('/invoices', (req, res) => {
  const {
    customerName,
    driverName,
    driverPhone,
    driverId,
    vehicleRegistration,
    vehicleModel = '',
    leaseId = null,
    leaseNumber = null,
    amount,
    startDate,
    dueDate,
    endDate,
    notes = 'Daily lease rental fee'
  } = req.body || {};

  const totalAmt = roundMoney(amount);
  if (!String(customerName || '').trim() || !(totalAmt > 0)) {
    return res.status(400).json({ success: false, message: 'Customer name and an amount above ₹0 are required.' });
  }

  const data = readJson(INVOICES_FILE, { summary: {}, invoices: [] });
  const invDateOnly = toDateOnly(startDate) || getTodayDateOnly();
  if (leaseId || leaseNumber) {
    const leasesData = readJson(LEASES_FILE, { leases: [], leaves: [] });
    const targetLease = (leasesData.leases || []).find(
      (l) => (leaseId && l.id === leaseId) || (leaseNumber && l.leaseNumber === leaseNumber)
    );
    if (targetLease && isLeaseDateOnLeave(targetLease, invDateOnly, leasesData.leaves || [])) {
      return res.status(400).json({
        success: false,
        message: `Driver is on approved leave / absent on ${formatDisplayDate(invDateOnly)}. Lease rent cannot be billed for this date.`
      });
    }
  }
  const invNumber = `INV-26-${uniqueSuffix()}`;
  const base = Math.round((totalAmt / 1.05) * 100) / 100;
  const gst = Math.round((totalAmt - base) * 100) / 100;

  const newInvoice = {
    id: invNumber,
    invoiceNumber: invNumber,
    customerName: customerName.trim(),
    customerId: `CUST-26-${uniqueSuffix()}`,
    driverId: driverId || null,
    driverName: String(driverName || customerName).trim(),
    driverPhone: driverPhone || '',
    vehicleRegistration: String(vehicleRegistration || 'UNASSIGNED').trim().toUpperCase(),
    vehicleModel,
    leaseId: leaseId || null,
    leaseNumber: leaseNumber || null,
    invoiceDate: invDateOnly,
    dueDate: dueDate || endDate || invDateOnly,
    startDate: invDateOnly,
    endDate: endDate || dueDate || invDateOnly,
    period: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
    baseAmount: base,
    gstPercent: 5,
    gstAmount: gst,
    totalAmount: totalAmt,
    amountPaid: 0,
    balanceDue: totalAmt,
    status: 'Pending',
    paymentMethod: null,
    paidDate: null,
    source: req.body?.source || (leaseId || leaseNumber ? 'rental' : 'manual'),
    createdAt: new Date().toISOString(),
    notes
  };

  const driversData = readJson(DRIVERS_FILE, { drivers: [] });
  const walletRes = applyWalletSettlementForInvoice(driversData, newInvoice, {
    txType: 'Invoice Auto-Debit',
    txMethodLabel: `${newInvoice.vehicleRegistration} · ${invNumber}`
  });
  if (walletRes.driverModified) {
    writeJson(DRIVERS_FILE, driversData);
  }

  data.invoices.unshift(newInvoice);
  recalculateInvoiceSummaries(data);
  writeJson(INVOICES_FILE, data);

  res.status(201).json({
    success: true,
    message: walletRes.settled
      ? `Invoice ${invNumber} generated and ₹${totalAmt.toLocaleString('en-IN')} auto-deducted from ${newInvoice.customerName}'s wallet.`
      : `Invoice ${invNumber} generated as Pending for ${newInvoice.customerName} (insufficient wallet balance).`,
    data: newInvoice
  });
});

// POST /api/rentals/invoices/:id/pay-wallet - Pay Invoice from Driver Spendable Wallet
router.post('/invoices/:id/pay-wallet', (req, res) => {
  const { id } = req.params;
  const { amount } = req.body || {};
  const invoicesData = readJson(INVOICES_FILE, { summary: {}, invoices: [] });
  const index = (invoicesData.invoices || []).findIndex(i => i.id === id || i.invoiceNumber === id);
  if (index === -1) {
    return res.status(404).json({ success: false, message: 'Invoice not found.' });
  }

  const invoice = invoicesData.invoices[index];
  if (invoice.status === 'Paid' && (invoice.balanceDue === 0 || invoice.balanceDue === undefined)) {
    return res.status(400).json({ success: false, message: 'Invoice is already fully paid.' });
  }

  const currentDue = invoiceDue(invoice);
  if (currentDue <= 0) {
    return res.status(400).json({ success: false, message: 'This invoice has no balance due.' });
  }

  // Load Driver Wallet to check and deduct spendable balance
  const driversData = readJson(DRIVERS_FILE, { drivers: [] });
  const driver = (driversData.drivers || []).find(d => matchesDriverSafe(d, invoice));
  if (!driver) {
    return res.status(404).json({ success: false, message: 'No driver wallet is linked to this invoice.' });
  }
  const spendable = Number(driver.wallet?.spendableBalance) || 0;

  if (spendable <= 0) {
    return res.status(400).json({
      success: false,
      message: `Driver spendable wallet has ₹0. Please top up the wallet or collect payment via UPI/Cash.`
    });
  }

  const requestedAmount = amount !== undefined && amount !== null && amount !== '' ? Number(amount) : null;
  const deductAmount = (requestedAmount !== null && !isNaN(requestedAmount) && requestedAmount > 0)
    ? roundMoney(Math.min(requestedAmount, currentDue))
    : roundMoney(Math.min(spendable, currentDue));

  if (spendable < deductAmount) {
    return res.status(400).json({
      success: false,
      message: `Insufficient spendable wallet funds. Driver has ₹${spendable.toLocaleString('en-IN')}, but required amount is ₹${deductAmount.toLocaleString('en-IN')}.`
    });
  }

  // Deduct from driver wallet
  const dateStr = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) + ', ' + new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  const txnId = `WTX-INV-${uniqueSuffix()}`;
  const receiptNumber = `RCP-${uniqueSuffix()}`;
  const isFull = deductAmount >= currentDue;

  // The dues and the wallet status are updated once, by clearDriverPendingFromInvoice below.
  driver.wallet.postedBalance = roundMoney(Number(driver.wallet.postedBalance ?? spendable) - deductAmount);
  driver.wallet.spendableBalance = roundMoney(spendable - deductAmount);

  const debitTxn = {
    id: txnId,
    date: dateStr,
    forDate: formatDisplayDate(invoice.invoiceDate || getTodayDateOnly()),
    type: 'Invoice Auto-Debit',
    amount: `-₹${deductAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    method: `${isFull ? 'Full Settlement' : 'Partial Payment'}: ${invoice.invoiceNumber} [${invoice.vehicleRegistration}]`,
    balanceAfter: formatWalletBalanceAfter(driver.wallet.spendableBalance),
    status: 'Settled'
  };

  if (Array.isArray(driver.wallet.transactionHistory)) {
    driver.wallet.transactionHistory = [debitTxn, ...driver.wallet.transactionHistory];
  }
  driver.wallet.recentTransactions = [debitTxn, ...(driver.wallet.recentTransactions || [])];
  writeJson(DRIVERS_FILE, driversData);

  // Update invoice status & partial tracking
  invoice.amountPaid = Math.round(((invoice.amountPaid || 0) + deductAmount) * 100) / 100;
  invoice.balanceDue = Math.max(0, Math.round((invoice.totalAmount - invoice.amountPaid) * 100) / 100);
  invoice.status = invoice.balanceDue <= 0 ? 'Paid' : 'Partially Paid';
  invoice.paymentMethod = 'Driver Spendable Wallet';
  invoice.paidDate = new Date().toISOString();
  invoice.receiptReference = txnId;
  invoice.lastReceiptNumber = receiptNumber;
  invoice.lastCollectedAmount = deductAmount;

  const paymentRecord = {
    receiptNumber,
    date: new Date().toISOString(),
    amount: deductAmount,
    paymentMethod: 'Driver Spendable Wallet',
    reference: txnId,
    balanceRemaining: invoice.balanceDue,
    status: isFull ? 'Full Settlement' : 'Partial Payment',
    collectedBy: 'Automated Wallet Debit'
  };
  invoice.paymentHistory = invoice.paymentHistory || [];
  invoice.paymentHistory.push(paymentRecord);

  recalculateInvoiceSummaries(invoicesData);
  writeJson(INVOICES_FILE, invoicesData);
  clearDriverPendingFromInvoice(invoice, deductAmount);

  res.json({
    success: true,
    message: isFull
      ? `Full invoice payment of ₹${deductAmount.toLocaleString('en-IN')} paid directly from ${driver.name}'s wallet. Remaining spendable balance: ₹${driver.wallet.spendableBalance.toLocaleString('en-IN')}.`
      : `Partial payment of ₹${deductAmount.toLocaleString('en-IN')} deducted from ${driver.name}'s wallet (Receipt #${receiptNumber}). Remaining invoice balance due: ₹${invoice.balanceDue.toLocaleString('en-IN')}. Remaining wallet balance: ₹${driver.wallet.spendableBalance.toLocaleString('en-IN')}.`,
    receipt: paymentRecord,
    data: invoice
  });
});

// POST /api/rentals/invoices/:id/pay-direct - Pay / Collect Invoice via External UPI / Cash
router.post('/invoices/:id/pay-direct', (req, res) => {
  const { id } = req.params;
  const { paymentMethod = 'UPI', reference = `UPI-${uniqueSuffix()}`, amount } = req.body || {};

  const invoicesData = readJson(INVOICES_FILE, { summary: {}, invoices: [] });
  const index = (invoicesData.invoices || []).findIndex(i => i.id === id || i.invoiceNumber === id);
  if (index === -1) {
    return res.status(404).json({ success: false, message: 'Invoice not found.' });
  }

  const invoice = invoicesData.invoices[index];
  if (invoice.status === 'Paid' && (invoice.balanceDue === 0 || invoice.balanceDue === undefined)) {
    return res.status(400).json({ success: false, message: 'Invoice is already fully paid.' });
  }

  const currentDue = invoiceDue(invoice);
  const requestedAmount = amount !== undefined && amount !== null && amount !== '' ? Number(amount) : null;
  const collectAmount = (requestedAmount !== null && !isNaN(requestedAmount) && requestedAmount > 0)
    ? Math.round(requestedAmount * 100) / 100
    : currentDue;

  if (collectAmount <= 0) {
    return res.status(400).json({ success: false, message: 'Collection amount must be greater than ₹0.' });
  }
  if (collectAmount > currentDue) {
    return res.status(400).json({
      success: false,
      message: `Collection amount (₹${collectAmount.toLocaleString('en-IN')}) cannot exceed outstanding balance due (₹${currentDue.toLocaleString('en-IN')}).`
    });
  }

  const receiptNumber = `RCP-${uniqueSuffix()}`;
  const isFull = collectAmount >= currentDue;

  invoice.amountPaid = Math.round(((invoice.amountPaid || 0) + collectAmount) * 100) / 100;
  invoice.balanceDue = Math.max(0, Math.round((invoice.totalAmount - invoice.amountPaid) * 100) / 100);
  invoice.status = invoice.balanceDue <= 0 ? 'Paid' : 'Partially Paid';
  invoice.paymentMethod = paymentMethod;
  invoice.paidDate = new Date().toISOString();
  invoice.receiptReference = reference;
  invoice.lastReceiptNumber = receiptNumber;
  invoice.lastCollectedAmount = collectAmount;

  // Track comprehensive payment receipt history
  const paymentRecord = {
    receiptNumber,
    date: new Date().toISOString(),
    amount: collectAmount,
    paymentMethod,
    reference,
    balanceRemaining: invoice.balanceDue,
    status: isFull ? 'Full Settlement' : 'Partial Payment',
    collectedBy: 'Finance / Admin Desk'
  };
  invoice.paymentHistory = invoice.paymentHistory || [];
  invoice.paymentHistory.push(paymentRecord);

  recalculateInvoiceSummaries(invoicesData);
  writeJson(INVOICES_FILE, invoicesData);
  clearDriverPendingFromInvoice(invoice, collectAmount);

  res.json({
    success: true,
    message: isFull
      ? `Full payment of ₹${collectAmount.toLocaleString('en-IN')} received. Invoice ${invoice.invoiceNumber} is fully settled.`
      : `Partial payment of ₹${collectAmount.toLocaleString('en-IN')} collected (Receipt #${receiptNumber}). Remaining balance due: ₹${invoice.balanceDue.toLocaleString('en-IN')}.`,
    receipt: paymentRecord,
    data: invoice
  });
});

// POST /api/rentals/invoices/:id/waive - Waive Off / Issue Credit Note
router.post('/invoices/:id/waive', (req, res) => {
  const { id } = req.params;
  const { reason = 'Service waiver / administrative adjustment' } = req.body || {};

  const invoicesData = readJson(INVOICES_FILE, { summary: {}, invoices: [] });
  const index = (invoicesData.invoices || []).findIndex(i => i.id === id || i.invoiceNumber === id);
  if (index === -1) {
    return res.status(404).json({ success: false, message: 'Invoice not found.' });
  }

  const invoice = invoicesData.invoices[index];
  if (invoice.status === 'Waived') {
    return res.status(400).json({ success: false, message: 'Invoice is already waived.' });
  }
  const creditNoteId = `CN-26-${uniqueSuffix()}`;

  const prevBalanceDue = invoiceDue(invoice);
  invoice.status = 'Waived';
  invoice.paymentMethod = `Credit Note (${creditNoteId})`;
  invoice.paidDate = new Date().toISOString();
  invoice.notes = `Waived: ${reason}`;
  invoice.balanceDue = 0;

  recalculateInvoiceSummaries(invoicesData);
  writeJson(INVOICES_FILE, invoicesData);
  clearDriverPendingFromInvoice(invoice, prevBalanceDue);

  res.json({
    success: true,
    message: `Invoice ${invoice.invoiceNumber} waived. Credit note ${creditNoteId} issued.`,
    data: invoice
  });
});

// POST /api/rentals/invoices/:id/pay-razorpay-demo - Dummy Razorpay Checkout Payment (Driver -> Admin)
router.post('/invoices/:id/pay-razorpay-demo', (req, res) => {
  if (process.env.DEMO_PAYMENTS_ENABLED === 'false') {
    return res.status(403).json({ success: false, message: 'Online payment is not available yet. Please pay from your wallet or at the hub.' });
  }
  const { id } = req.params;
  const { amount, paymentMode = 'UPI (Razorpay Demo)', razorpayPaymentId } = req.body || {};

  const invoicesData = readJson(INVOICES_FILE, { summary: {}, invoices: [] });
  const index = (invoicesData.invoices || []).findIndex(i => i.id === id || i.invoiceNumber === id);
  if (index === -1) {
    return res.status(404).json({ success: false, message: 'Invoice not found.' });
  }

  const invoice = invoicesData.invoices[index];
  if (invoice.status === 'Paid' && (invoice.balanceDue === 0 || invoice.balanceDue === undefined)) {
    return res.status(400).json({ success: false, message: 'Invoice is already fully paid.' });
  }

  const currentDue = invoiceDue(invoice);
  const reqAmt = amount !== undefined && amount !== null && amount !== '' ? Number(amount) : currentDue;
  const payAmount = Math.min(currentDue, Math.max(0, Math.round((reqAmt || currentDue) * 100) / 100));
  if (payAmount <= 0) {
    return res.status(400).json({ success: false, message: 'Payment amount must be greater than ₹0.' });
  }

  const payRef = razorpayPaymentId || `pay_RZP_DEMO_${uniqueSuffix()}`;
  const receiptNumber = `RCP-RZP-${uniqueSuffix()}`;
  const isFull = payAmount >= currentDue;

  invoice.amountPaid = Math.round(((invoice.amountPaid || 0) + payAmount) * 100) / 100;
  invoice.balanceDue = Math.max(0, Math.round((invoice.totalAmount - invoice.amountPaid) * 100) / 100);
  invoice.status = invoice.balanceDue <= 0 ? 'Paid' : 'Partially Paid';
  invoice.paymentMethod = `Razorpay (${paymentMode})`;
  invoice.paidDate = new Date().toISOString();
  invoice.receiptReference = payRef;
  invoice.lastReceiptNumber = receiptNumber;
  invoice.lastCollectedAmount = payAmount;

  const paymentRecord = {
    receiptNumber,
    date: new Date().toISOString(),
    amount: payAmount,
    paymentMethod: `Razorpay (${paymentMode})`,
    reference: payRef,
    balanceRemaining: invoice.balanceDue,
    status: isFull ? 'Full Settlement' : 'Partial Payment',
    collectedBy: 'Driver Self-Pay (Razorpay Demo)'
  };
  invoice.paymentHistory = invoice.paymentHistory || [];
  invoice.paymentHistory.push(paymentRecord);

  recalculateInvoiceSummaries(invoicesData);
  writeJson(INVOICES_FILE, invoicesData);

  clearDriverPendingFromInvoice(invoice, payAmount);

  try {
    const driversData = readJson(DRIVERS_FILE, { drivers: [] });
    const dIdx = (driversData.drivers || []).findIndex(d => matchesDriverSafe(d, invoice));
    if (dIdx !== -1) {
      const drv = driversData.drivers[dIdx];
      drv.wallet = drv.wallet || { postedBalance: 0, activeHolds: 0, spendableBalance: 0, outstandingDues: 0, status: 'Healthy', recentTransactions: [] };
      const dateStr = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) + ', ' + new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
      drv.wallet.recentTransactions = [
        {
          id: payRef,
          date: dateStr,
          type: `Razorpay Invoice Paid (${invoice.invoiceNumber})`,
          amount: `₹${payAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
          method: `${paymentMode} · Cleared Pending Due`,
          status: 'Paid via Razorpay'
        },
        ...(drv.wallet.recentTransactions || [])
      ];
      writeJson(DRIVERS_FILE, driversData);
    }
  } catch (e) {
    console.warn('Could not log Razorpay receipt in driver transactions:', e.message);
  }

  res.json({
    success: true,
    message: `Razorpay payment of ₹${payAmount.toLocaleString('en-IN')} succeeded (${payRef}). Invoice ${invoice.invoiceNumber} settled.`,
    receipt: paymentRecord,
    data: invoice
  });
});

// GET /api/rentals/rapido-sharing - Read-only aggregation of Rapido trip earnings & revenue share by driver for a date
router.get('/rapido-sharing', (req, res) => {
  const selectedDate = toDateOnly(req.query.date) || getTodayDateOnly();
  const completedTrips = getTripsForDate(selectedDate);
  const allTripsForDate = getAllTripsForDate(selectedDate);
  const leasesData = readJson(LEASES_FILE, { leases: [] });
  const driversData = readJson(DRIVERS_FILE, { drivers: [] });
  const invoicesData = readJson(INVOICES_FILE, { invoices: [] });

  const entriesMap = new Map();

  const fixedLeasePhones = new Set();
  const fixedLeaseRegs = new Set();
  for (const l of (leasesData.leases || [])) {
    if ((l.status === 'Active' || l.status === 'Pending Activation') && !String(l.dealType || '').toLowerCase().includes('revenue')) {
      const fp10 = normalizePhone10(l.driverPhone || l.customerPhone);
      const fvReg = String(l.vehicleRegistration || '').trim().toUpperCase();
      if (fp10 && l.status === 'Active') fixedLeasePhones.add(fp10);
      if (fvReg) fixedLeaseRegs.add(fvReg);
    }
  }

  const consumedTripIds = new Set();
  for (const lease of (leasesData.leases || [])) {
    if (lease.status !== 'Active') continue;
    if (!String(lease.dealType || '').toLowerCase().includes('revenue')) continue;
    const p10 = normalizePhone10(lease.driverPhone || lease.customerPhone);
    const key = p10 || lease.driverId || lease.vehicleRegistration || lease.id;
    const dPct = Number(lease.driverSharePercent || 20);
    const sPct = Number(lease.sikharSharePercent || 80);
    const leaseSlabs = (Array.isArray(lease.revenueSlabs) && lease.revenueSlabs.length > 0)
      ? lease.revenueSlabs
      : DEFAULT_RAPIDO_REVENUE_SLABS;
    const stats = computeRapidoSummaryForDriver(completedTrips, p10, lease.vehicleRegistration, dPct, sPct, leaseSlabs);
    for (const tr of (stats.trips || [])) {
      if (tr?.id) consumedTripIds.add(tr.id);
      if (tr?.orderId && tr.orderId !== '—') consumedTripIds.add(tr.orderId);
    }
    const loginStats = computeLoginHoursForDriver(allTripsForDate, p10, lease.vehicleRegistration, selectedDate);
    const existingInvoice = (invoicesData.invoices || []).find(
      inv =>
        inv.source !== 'escrow-deposit' &&
        toDateOnly(inv.invoiceDate) === selectedDate &&
        (inv.leaseId === lease.id ||
          (p10 && normalizePhone10(inv.driverPhone || inv.customerPhone) === p10))
    );

    entriesMap.set(key, {
      key,
      driverId: lease.driverId || null,
      driverName: lease.driverName || lease.customerName,
      driverPhone: lease.driverPhone || lease.customerPhone,
      vehicleRegistration: lease.vehicleRegistration,
      vehicleModel: lease.vehicleModel || 'Partner Fleet Vehicle',
      leaseId: lease.id,
      leaseNumber: lease.leaseNumber,
      leaseStatus: lease.status,
      billable: Boolean(findRevenueLeaseForDate([lease], { id: lease.driverId, phone: lease.driverPhone || lease.customerPhone, name: lease.driverName || lease.customerName }, selectedDate)),
      driverSharePercent: dPct,
      sikharSharePercent: sPct,
      ...stats,
      ...loginStats,
      existingInvoice: existingInvoice
        ? {
            id: existingInvoice.id,
            invoiceNumber: existingInvoice.invoiceNumber,
            status: existingInvoice.status,
            totalAmount: existingInvoice.totalAmount,
            balanceDue: existingInvoice.balanceDue
          }
        : null
    });
  }

  const groupedByTripPhone = new Map();
  for (const t of completedTrips) {
    const tId = t.id || t.tripId || t.rapidoOrderId;
    const oId = t.rapidoOrderId || t.orderId;
    if ((tId && consumedTripIds.has(tId)) || (oId && consumedTripIds.has(oId))) continue;
    const p10 = normalizePhone10(t.driverPhone);
    const vRegUpper = String(t.vehicleNumber || t.vehicle || '').trim().toUpperCase();
    if (vRegUpper && fixedLeaseRegs.has(vRegUpper)) continue;
    if (p10 && fixedLeasePhones.has(p10)) continue;
    const key = p10 || String(t.vehicleNumber || t.vehicle || t.id).toUpperCase();
    if (entriesMap.has(key)) continue;
    if (!groupedByTripPhone.has(key)) {
      groupedByTripPhone.set(key, []);
    }
    groupedByTripPhone.get(key).push(t);
  }

  for (const [key, list] of groupedByTripPhone.entries()) {
    const sample = list[0];
    const p10 = normalizePhone10(sample.driverPhone);
    const matchedDriver = (driversData.drivers || []).find(d => normalizePhone10(d.phone) === p10);
    const lease = findRevenueLeaseForDate(
      leasesData.leases,
      { id: matchedDriver?.id, phone: matchedDriver?.phone || sample.driverPhone, name: matchedDriver?.name },
      selectedDate
    );
    const stats = computeRapidoSummaryForDriver(
      list,
      p10,
      sample.vehicleNumber || sample.vehicle,
      Number(lease?.driverSharePercent || 20),
      Number(lease?.sikharSharePercent || 80),
      lease?.revenueSlabs?.length ? lease.revenueSlabs : DEFAULT_RAPIDO_REVENUE_SLABS
    );
    const loginStats = computeLoginHoursForDriver(allTripsForDate, p10, sample.vehicleNumber || sample.vehicle, selectedDate);
    const existingInvoice = (invoicesData.invoices || []).find(
      inv =>
        inv.source !== 'escrow-deposit' &&
        toDateOnly(inv.invoiceDate) === selectedDate &&
        (p10
          ? normalizePhone10(inv.driverPhone || inv.customerPhone) === p10
          : (sample.vehicleNumber && String(inv.vehicleRegistration || '').toUpperCase() === String(sample.vehicleNumber).toUpperCase()))
    );

    entriesMap.set(key, {
      key,
      driverId: matchedDriver?.id || null,
      driverName: matchedDriver?.name || sample.driver || `Captain (${sample.driverPhone || key})`,
      driverPhone: matchedDriver?.phone || sample.driverPhone || '—',
      vehicleRegistration: sample.vehicleNumber || sample.vehicle || '—',
      vehicleModel: sample.vehicleModel || 'Partner Fleet Vehicle',
      leaseId: lease?.id || null,
      leaseNumber: lease?.leaseNumber || null,
      leaseStatus: lease?.status || 'No Lease',
      billable: Boolean(lease),
      driverSharePercent: lease ? stats.driverSharePercent : 0,
      sikharSharePercent: lease ? stats.sikharSharePercent : 0,
      ...stats,
      driverShare: lease ? stats.driverShare : 0,
      sikharShare: lease ? stats.sikharShare : 0,
      estimatedDriverShare: stats.driverShare,
      estimatedSikharShare: stats.sikharShare,
      ...loginStats,
      existingInvoice: existingInvoice
        ? {
            id: existingInvoice.id,
            invoiceNumber: existingInvoice.invoiceNumber,
            status: existingInvoice.status,
            totalAmount: existingInvoice.totalAmount,
            balanceDue: existingInvoice.balanceDue
          }
        : null
    });
  }

  const rows = Array.from(entriesMap.values()).sort((a, b) => (b.grossEarnings - a.grossEarnings) || (b.tripCount - a.tripCount));
  const totals = rows.reduce(
    (acc, r) => {
      acc.driversCount += 1;
      acc.totalTrips += r.tripCount;
      acc.totalGross += r.grossEarnings;
      acc.totalDriverShare += r.driverShare;
      acc.totalSikharShare += r.sikharShare;
      acc.totalLoginMinutes += Number(r.loginMinutes || 0);
      return acc;
    },
    { driversCount: 0, totalTrips: 0, totalGross: 0, totalDriverShare: 0, totalSikharShare: 0, totalLoginMinutes: 0 }
  );
  totals.totalGross = Math.round(totals.totalGross * 100) / 100;
  totals.totalDriverShare = Math.round(totals.totalDriverShare * 100) / 100;
  totals.totalSikharShare = Math.round(totals.totalSikharShare * 100) / 100;
  totals.totalLoginHours = totals.totalLoginMinutes > 0 ? Math.round((totals.totalLoginMinutes / 60) * 100) / 100 : null;
  totals.totalLoginHoursLabel = totals.totalLoginMinutes > 0 ? formatMinutesAsHours(totals.totalLoginMinutes) : null;

  res.json({
    success: true,
    data: {
      date: selectedDate,
      totals,
      drivers: rows
    }
  });
});

// GET /api/rentals/rapido-dashboard - 100% real Rapido Fleet Performance Dashboard data
router.get('/rapido-dashboard', (req, res) => {
  const {
    range = 'today',
    date = '',
    startDate = '',
    endDate = ''
  } = req.query;

  const todayIst = getTodayDateOnly();
  const anchorDate = toDateOnly(date) || todayIst;
  const rangeKey = String(range || 'today').toLowerCase();

  let rangeStart = anchorDate;
  let rangeEnd = anchorDate;
  if (rangeKey === '7d') {
    rangeStart = addDaysToDateOnly(anchorDate, -6);
    rangeEnd = anchorDate;
  } else if (rangeKey === 'mtd') {
    rangeStart = `${anchorDate.slice(0, 7)}-01`;
    rangeEnd = anchorDate;
  } else if (rangeKey === 'custom') {
    const cs = toDateOnly(startDate) || anchorDate;
    const ce = toDateOnly(endDate) || cs;
    rangeStart = cs <= ce ? cs : ce;
    rangeEnd = cs <= ce ? ce : cs;
  }

  const allTrips = getTripIndex().all;
  const fleetData = readJson(FLEET_FILE, { vehicles: [] });
  const driversData = readJson(DRIVERS_FILE, { drivers: [] });
  const leasesData = readJson(LEASES_FILE, { leases: [], leaves: [] });

  const allFleetVehicles = Array.isArray(fleetData.vehicles) ? fleetData.vehicles : [];
  const allDrivers = Array.isArray(driversData.drivers) ? driversData.drivers : [];
  const allLeases = Array.isArray(leasesData.leases) ? leasesData.leases : [];

  const classifyTrip = (status) => {
    const s = String(status || '').toLowerCase().trim();
    if (!s) return 'live';
    if (s.includes('disput')) return 'disputed';
    if (s.includes('cancel') || s === 'aborted' || s === 'reassigned') return 'cancelled';
    if (s === 'completed' || s === 'dropped') return 'completed';
    return 'live';
  };

  // Build driver & lease lookup maps
  const driverByPhone = new Map();
  for (const d of allDrivers) {
    const p10 = normalizePhone10(d.phone);
    if (p10) driverByPhone.set(p10, d);
  }

  // Track active/pending leases so Fixed Lease cars and un-synced leased cars NEVER show in Rapido Dashboard or as free vehicles
  const activeFixedLeasePhones = new Set();
  const activeFixedLeaseRegs = new Set();
  const anyActiveLeaseRegs = new Set();
  const activeLeaseByPhone = new Map();
  const activeLeaseByVeh = new Map();

  for (const l of allLeases) {
    const isCurrentLease = l.status === 'Active' || l.status === 'Pending Activation';
    if (!isCurrentLease) continue;
    const p10 = normalizePhone10(l.driverPhone || l.customerPhone);
    const vReg = String(l.vehicleRegistration || '').trim().toUpperCase();
    const isRevShare = String(l.dealType || '').toLowerCase().includes('revenue');

    if (vReg) anyActiveLeaseRegs.add(vReg);

    if (!isRevShare) {
      if (p10 && l.status === 'Active') activeFixedLeasePhones.add(p10);
      if (vReg) activeFixedLeaseRegs.add(vReg);
      continue;
    }

    if (l.status === 'Active') {
      if (p10 && !activeLeaseByPhone.has(p10)) activeLeaseByPhone.set(p10, l);
      if (vReg && !activeLeaseByVeh.has(vReg)) activeLeaseByVeh.set(vReg, l);
    }
  }

  const fleetByVeh = new Map();
  for (const v of allFleetVehicles) {
    const vReg = String(v.registration || '').trim().toUpperCase();
    if (vReg) fleetByVeh.set(vReg, v);
  }

  // Vehicles that have ever logged Rapido webhook activity (excluding Fixed Lease vehicles)
  const rapidoActiveHistoryRegs = new Set();
  for (const t of allTrips) {
    const reg = String(t.vehicleNumber || t.vehicle || '').trim().toUpperCase();
    if (!reg || reg === 'RAPIDO FLEET' || reg === 'UNASSIGNED') continue;
    if (activeFixedLeaseRegs.has(reg)) continue;
    rapidoActiveHistoryRegs.add(reg);
  }

  // Build Rapido-only vehicle universe:
  // Exclude ALL Fixed Lease vehicles AND exclude any leased vehicle that does not run on Rapido (never show leased cars as free!)
  const allKnownVehicles = new Map();
  for (const v of allFleetVehicles) {
    const reg = String(v.registration || '').trim().toUpperCase();
    if (!reg) continue;
    if (activeFixedLeaseRegs.has(reg)) continue;
    const stLower = String(v.status || '').toLowerCase();
    if (stLower.includes('lease')) continue;
    const leasedNoRapido = anyActiveLeaseRegs.has(reg) && !rapidoActiveHistoryRegs.has(reg);
    if (leasedNoRapido) continue;
    allKnownVehicles.set(reg, {
      registration: reg,
      model: v.model || 'Fleet Vehicle',
      fuelType: v.fuelType || v.type || 'CNG',
      fleetStatus: v.status || 'Active',
      source: 'fleet'
    });
  }
  for (const t of allTrips) {
    const reg = String(t.vehicleNumber || t.vehicle || '').trim().toUpperCase();
    if (!reg || reg === 'RAPIDO FLEET' || reg === 'UNASSIGNED') continue;
    if (activeFixedLeaseRegs.has(reg)) continue;
    if (!allKnownVehicles.has(reg)) {
      allKnownVehicles.set(reg, {
        registration: reg,
        model: t.vehicleModel || 'Partner Fleet Vehicle',
        fuelType: 'CNG',
        fleetStatus: 'Active',
        source: 'rapido'
      });
    }
  }

  // Single-pass index of Rapido API login hours & non-Fixed-Lease trips by date (O(N), zero loop disk reads)
  const loginHoursJson = readJson(RAPIDO_LOGIN_HOURS_FILE, { records: [] });
  const loginByDate = new Map();
  for (const r of (Array.isArray(loginHoursJson.records) ? loginHoursJson.records : [])) {
    const ld = toDateOnly(r.date);
    if (!ld || r.environment === 'staging') continue;
    if (!loginByDate.has(ld)) loginByDate.set(ld, []);
    loginByDate.get(ld).push({
      p10: normalizePhone10(r.phone),
      vReg: String(r.vehicleNumber || '').trim().toUpperCase(),
      mins: Number(r.loginMinutes || 0) || Math.round((Number(r.loginHours || 0) || 0) * 60)
    });
  }

  const tripsByDate = new Map();
  for (const t of allTrips) {
    const d = getTripDate(t);
    if (!d) continue;
    const tReg = String(t.vehicleNumber || t.vehicle || '').trim().toUpperCase();
    const tPhone = normalizePhone10(t.driverPhone);
    if (tReg && activeFixedLeaseRegs.has(tReg)) continue;
    if (tPhone && activeFixedLeasePhones.has(tPhone)) continue;
    if (!tripsByDate.has(d)) tripsByDate.set(d, []);
    tripsByDate.get(d).push({ t, d, p10: tPhone, reg: tReg });
  }

  // Helper to aggregate non-Fixed-Lease Rapido trips over a date window [wStart .. wEnd]
  const aggregateWindow = (wStart, wEnd) => {
    const windowDates = [];
    const windowTrips = [];
    let cur = wStart;
    let g = 0;
    while (cur && cur <= wEnd && g < 62) {
      windowDates.push(cur);
      const dayEntries = tripsByDate.get(cur);
      if (dayEntries && dayEntries.length) {
        for (const item of dayEntries) windowTrips.push(item);
      }
      cur = addDaysToDateOnly(cur, 1);
      g += 1;
    }

    const grouped = new Map();
    for (const item of windowTrips) {
      const key = item.p10 || item.reg || item.t.id;
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(item);
    }

    const rows = [];
    let totalCompleted = 0;
    let totalCancelled = 0;
    let totalLive = 0;
    let totalDisputed = 0;
    let totalCustomerCancelled = 0;
    let totalRiderCancelled = 0;
    let totalOtherCancelled = 0;
    let totalGross = 0;
    let totalKmSum = 0;
    let totalDriverShare = 0;
    let totalSikharShare = 0;
    let drivers10Plus = 0;
    const activeVehicleSet = new Set();

    for (const [key, entryList] of grouped.entries()) {
      const sample = entryList[0]?.t || {};
      const p10 = entryList[0]?.p10 || '';
      let vRegFromTrips = '—';
      for (const e of entryList) {
        if (e.reg && e.reg !== 'RAPIDO FLEET' && e.reg !== 'UNASSIGNED') {
          vRegFromTrips = e.reg;
          break;
        }
      }

      if (vRegFromTrips !== '—' && activeFixedLeaseRegs.has(vRegFromTrips)) continue;

      const matchedDriver = p10 ? driverByPhone.get(p10) : null;
      const lease = (p10 && activeLeaseByPhone.get(p10)) || (vRegFromTrips !== '—' && activeLeaseByVeh.get(vRegFromTrips)) || null;
      const fleetVeh = vRegFromTrips !== '—' ? fleetByVeh.get(vRegFromTrips) : null;

      for (const e of entryList) {
        if (e.reg && e.reg !== 'RAPIDO FLEET' && e.reg !== 'UNASSIGNED' && !activeFixedLeaseRegs.has(e.reg)) {
          activeVehicleSet.add(e.reg);
        }
      }

      const businessModel = 'Rapido Sharing';
      const dPct = Number(lease?.driverSharePercent || 20);
      const sPct = Number(lease?.sikharSharePercent || 80);
      const effectiveSlabs = (Array.isArray(lease?.revenueSlabs) && lease.revenueSlabs.length > 0)
        ? lease.revenueSlabs
        : DEFAULT_RAPIDO_REVENUE_SLABS;

      const completedList = [];
      const completedByDate = new Map();
      let cancelledCount = 0;
      let customerCancelCount = 0;
      let riderCancelCount = 0;
      let otherCancelCount = 0;
      let liveCount = 0;
      let disputedCount = 0;
      const cancelReasons = [];
      const tripLoginMinsByDate = new Map();

      for (const { t, d } of entryList) {
        const lm = Number(t.loginMinutes ?? t.login_minutes ?? t.onlineMinutes ?? t.online_minutes ?? 0) || 0;
        const lh = Number(t.loginHours ?? t.login_hours ?? t.onlineHours ?? t.online_hours ?? t.captainLoginHours ?? 0) || 0;
        const candMins = lm > 0 ? Math.round(lm) : Math.round(lh * 60);
        if (candMins > (tripLoginMinsByDate.get(d) || 0)) tripLoginMinsByDate.set(d, candMins);

        const cat = classifyTrip(t.status);
        if (cat === 'completed') {
          completedList.push(t);
          if (!completedByDate.has(d)) completedByDate.set(d, []);
          completedByDate.get(d).push(t);
        } else if (cat === 'cancelled') {
          cancelledCount += 1;
          const stLower = String(t.status || '').toLowerCase();
          if (stLower.includes('customer')) customerCancelCount += 1;
          else if (stLower.includes('rider')) riderCancelCount += 1;
          else otherCancelCount += 1;
          if (t.reason && !cancelReasons.includes(t.reason)) cancelReasons.push(t.reason);
        } else if (cat === 'disputed') {
          disputedCount += 1;
        } else {
          liveCount += 1;
        }
      }

      // Evaluate daily collection slabs per calendar date so Today, 7D, and MTD calculate identically per vehicle/day
      let aggGross = 0;
      let aggDriverShare = 0;
      let aggSikharShare = 0;
      let aggKm = 0;
      let lastDriverPct = dPct;
      let lastSikharPct = sPct;
      let lastSlab = null;

      if (completedByDate.size > 0) {
        for (const dayTripsList of completedByDate.values()) {
          const dayStats = computeRapidoSummaryForDriver(
            dayTripsList,
            p10,
            vRegFromTrips !== '—' ? vRegFromTrips : '',
            dPct,
            sPct,
            effectiveSlabs
          );
          aggGross += dayStats.grossEarnings;
          aggDriverShare += dayStats.driverShare;
          aggSikharShare += dayStats.sikharShare;
          aggKm += dayStats.totalKm;
          lastDriverPct = dayStats.driverSharePercent;
          lastSikharPct = dayStats.sikharSharePercent;
          lastSlab = dayStats.appliedSlab;
        }
      }

      const compSummary = {
        grossEarnings: Math.round(aggGross * 100) / 100,
        driverShare: Math.round(aggDriverShare * 100) / 100,
        sikharShare: Math.round(aggSikharShare * 100) / 100,
        totalKm: Math.round(aggKm * 10) / 10,
        driverSharePercent: lastDriverPct,
        sikharSharePercent: lastSikharPct,
        appliedSlab: lastSlab
      };

      // Compute API-only login hours across all dates in the window using pre-indexed lookups
      let totalLoginMinutes = 0;
      for (const dStr of windowDates) {
        let dayMaxMins = tripLoginMinsByDate.get(dStr) || 0;
        const apiRecords = loginByDate.get(dStr);
        if (apiRecords) {
          for (const rec of apiRecords) {
            if ((p10 && rec.p10 && p10 === rec.p10) || (vRegFromTrips !== '—' && rec.vReg && vRegFromTrips === rec.vReg)) {
              if (rec.mins > dayMaxMins) dayMaxMins = rec.mins;
            }
          }
        }
        totalLoginMinutes += dayMaxMins;
      }

      const settledCount = completedList.length + cancelledCount;
      const fulfillmentRate = settledCount > 0 ? Math.round((completedList.length / settledCount) * 1000) / 10 : 0;
      const cancellationRate = settledCount > 0 ? Math.round((cancelledCount / settledCount) * 1000) / 10 : 0;

      if (completedList.length >= 10) drivers10Plus += 1;

      totalCompleted += completedList.length;
      totalCancelled += cancelledCount;
      totalLive += liveCount;
      totalDisputed += disputedCount;
      totalCustomerCancelled += customerCancelCount;
      totalRiderCancelled += riderCancelCount;
      totalOtherCancelled += otherCancelCount;
      totalGross += compSummary.grossEarnings;
      totalKmSum += compSummary.totalKm;
      totalDriverShare += compSummary.driverShare;
      totalSikharShare += compSummary.sikharShare;

      rows.push({
        key,
        driverId: matchedDriver?.id || lease?.driverId || null,
        driverName: matchedDriver?.name || lease?.driverName || lease?.customerName || sample.driver || `Captain (${p10 || key})`,
        driverPhone: matchedDriver?.phone || lease?.driverPhone || sample.driverPhone || '—',
        vehicleRegistration: vRegFromTrips,
        vehicleModel: fleetVeh?.model || lease?.vehicleModel || sample.vehicleModel || 'Partner Fleet Vehicle',
        fuelType: fleetVeh?.fuelType || fleetVeh?.type || lease?.vehicleType || 'CNG',
        businessModel,
        leaseId: lease?.id || null,
        leaseNumber: lease?.leaseNumber || null,
        driverSharePercent: compSummary.driverSharePercent,
        sikharSharePercent: compSummary.sikharSharePercent,
        appliedSlab: compSummary.appliedSlab,
        totalOrders: entryList.length,
        completedTrips: completedList.length,
        cancelledTrips: cancelledCount,
        customerCancelled: customerCancelCount,
        riderCancelled: riderCancelCount,
        otherCancelled: otherCancelCount,
        liveTrips: liveCount,
        disputedTrips: disputedCount,
        fulfillmentRate,
        cancellationRate,
        totalKm: compSummary.totalKm,
        grossRevenue: compSummary.grossEarnings,
        driverShare: compSummary.driverShare,
        sikharShare: compSummary.sikharShare,
        loginHours: totalLoginMinutes > 0 ? Math.round((totalLoginMinutes / 60) * 100) / 100 : null,
        loginMinutes: totalLoginMinutes,
        loginHoursLabel: totalLoginMinutes > 0 ? formatMinutesAsHours(totalLoginMinutes) : null,
        cancelReasons,
        status: liveCount > 0 || completedList.length > 0 ? 'Active' : 'Cancelled Only'
      });
    }

    rows.sort((a, b) => (b.grossRevenue - a.grossRevenue) || (b.completedTrips - a.completedTrips));

    const totalSettled = totalCompleted + totalCancelled;
    const fulfillmentRate = totalSettled > 0 ? Math.round((totalCompleted / totalSettled) * 1000) / 10 : 0;
    const cancellationRate = totalSettled > 0 ? Math.round((totalCancelled / totalSettled) * 1000) / 10 : 0;

    return {
      rows,
      activeVehicleSet,
      activeDriversCount: rows.length,
      drivers10Plus,
      totalOrders: windowTrips.length,
      totalCompleted,
      totalCancelled,
      totalLive,
      totalDisputed,
      totalCustomerCancelled,
      totalRiderCancelled,
      totalOtherCancelled,
      fulfillmentRate,
      cancellationRate,
      totalKm: Math.round(totalKmSum * 10) / 10,
      totalGross: Math.round(totalGross * 100) / 100,
      totalDriverShare: Math.round(totalDriverShare * 100) / 100,
      totalSikharShare: Math.round(totalSikharShare * 100) / 100
    };
  };

  const currentAgg = aggregateWindow(rangeStart, rangeEnd);

  // Compute 7-day daily trend (anchorDate - 6d .. anchorDate)
  const trend7d = [];
  let baselineActiveSum = 0;
  let baselineFulfillSum = 0;
  let baselineCancelSum = 0;
  let baseline10PlusSum = 0;
  let baselineGrossSum = 0;
  let baselineDaysWithData = 0;

  for (let offset = -6; offset <= 0; offset += 1) {
    const dStr = addDaysToDateOnly(anchorDate, offset);
    const dayAgg = aggregateWindow(dStr, dStr);
    trend7d.push({
      date: dStr,
      label: formatDisplayDate(dStr).replace(/\s+\d{4}$/, ''),
      totalOrders: dayAgg.totalOrders,
      completed: dayAgg.totalCompleted,
      cancelled: dayAgg.totalCancelled,
      fulfillmentRate: dayAgg.fulfillmentRate,
      cancellationRate: dayAgg.cancellationRate,
      grossRevenue: dayAgg.totalGross,
      activeVehicles: dayAgg.activeVehicleSet.size
    });
    if (offset < 0 && dayAgg.totalOrders > 0) {
      baselineActiveSum += dayAgg.activeVehicleSet.size;
      baselineFulfillSum += dayAgg.fulfillmentRate;
      baselineCancelSum += dayAgg.cancellationRate;
      baseline10PlusSum += dayAgg.drivers10Plus;
      baselineGrossSum += dayAgg.totalGross;
      baselineDaysWithData += 1;
    }
  }

  // Match baseline apples-to-apples:
  // Single-day ('today'): compare vs preceding 7-day daily average.
  // Multi-day ('7d' | 'mtd' | 'custom'): compare vs preceding equal-length period ONLY when both have full daily coverage; else compare daily-rate metrics.
  const isSingleDayRange = rangeStart === rangeEnd;
  let baselineLabel = 'vs 7D daily avg';
  let baseActive = null;
  let baseFulfill = null;
  let baseCancel = null;
  let base10Plus = null;
  let baseGross = null;
  let currGrossForDelta = currentAgg.totalGross;

  if (isSingleDayRange) {
    baseActive = baselineDaysWithData > 0 ? baselineActiveSum / baselineDaysWithData : null;
    baseFulfill = baselineDaysWithData > 0 ? baselineFulfillSum / baselineDaysWithData : null;
    baseCancel = baselineDaysWithData > 0 ? baselineCancelSum / baselineDaysWithData : null;
    base10Plus = baselineDaysWithData > 0 ? baseline10PlusSum / baselineDaysWithData : null;
    baseGross = baselineDaysWithData > 0 ? baselineGrossSum / baselineDaysWithData : null;
  } else {
    baselineLabel = 'vs prev period';
    const daySpan = Math.max(1, Math.round((new Date(`${rangeEnd}T00:00:00Z`) - new Date(`${rangeStart}T00:00:00Z`)) / 86400000) + 1);
    const prevEnd = addDaysToDateOnly(rangeStart, -1);
    const prevStart = addDaysToDateOnly(prevEnd, -(daySpan - 1));

    let currActiveDays = 0;
    let prevActiveDays = 0;
    for (let i = 0; i < daySpan && i < 62; i += 1) {
      const cd = addDaysToDateOnly(rangeStart, i);
      const pd = addDaysToDateOnly(prevStart, i);
      if ((tripsByDate.get(cd)?.length || 0) > 0) currActiveDays += 1;
      if ((tripsByDate.get(pd)?.length || 0) > 0) prevActiveDays += 1;
    }

    const prevAgg = aggregateWindow(prevStart, prevEnd);
    if (prevAgg.totalOrders > 0) {
      baseFulfill = prevAgg.fulfillmentRate;
      baseCancel = prevAgg.cancellationRate;
      if (prevActiveDays > 0 && currActiveDays > 0) {
        // Normalize revenue comparison by active operating days when earlier window is sparse
        baselineLabel = prevActiveDays < currActiveDays ? 'vs prev daily avg' : 'vs prev period';
        currGrossForDelta = currentAgg.totalGross / currActiveDays;
        baseGross = prevAgg.totalGross / prevActiveDays;
      }
      if (prevActiveDays >= currActiveDays) {
        baseActive = prevAgg.activeVehicleSet.size;
        base10Plus = prevAgg.drivers10Plus;
      }
    }
  }

  // Rapido Fleet Mix & Inactive / Not Logged In vehicles (ZERO leased-out or Fixed Lease vehicles!)
  let revenueShareContractVehicles = 0;
  let rapidoFeedVehicles = 0;
  let maintCount = 0;
  const inactiveVehicles = [];
  let effectiveTotalFleet = 0;

  for (const [reg, veh] of allKnownVehicles.entries()) {
    const activeRevLease = activeLeaseByVeh.get(reg) || null;
    const isActiveInPeriod = currentAgg.activeVehicleSet.has(reg);
    const isMaint = String(veh.fleetStatus || '').toLowerCase().includes('maint');

    // Never show any vehicle currently given in a lease as free/inactive in Rapido Dashboard
    if (!isActiveInPeriod && anyActiveLeaseRegs.has(reg)) continue;

    effectiveTotalFleet += 1;
    if (activeRevLease) revenueShareContractVehicles += 1;
    else rapidoFeedVehicles += 1;

    if (!isActiveInPeriod) {
      if (isMaint) maintCount += 1;
      inactiveVehicles.push({
        registration: reg,
        model: veh.model,
        fuelType: veh.fuelType,
        businessModel: 'Rapido Sharing',
        driverName: 'Partner Captain',
        driverPhone: '',
        leaseNumber: null,
        reason: isMaint ? 'In Maintenance' : 'Not Logged In (Period)'
      });
    }
  }

  const totalFleetCount = effectiveTotalFleet;
  const activeOnPlatformCount = currentAgg.activeVehicleSet.size;
  const activePct = totalFleetCount > 0 ? Math.round((activeOnPlatformCount / totalFleetCount) * 1000) / 10 : 0;
  const remainingCount = Math.max(0, totalFleetCount - activeOnPlatformCount);
  maintCount = Math.min(remainingCount, maintCount);
  const idleCount = Math.max(0, remainingCount - maintCount);

  const revenueShareRows = currentAgg.rows.filter((r) => Boolean(r.leaseId));
  const cancellationRows = currentAgg.rows
    .filter((r) => r.cancelledTrips > 0)
    .sort((a, b) => (b.cancelledTrips - a.cancelledTrips) || (b.cancellationRate - a.cancellationRate));

  res.json({
    success: true,
    data: {
      range: rangeKey,
      rangeStart,
      rangeEnd,
      anchorDate,
      baselineLabel,
      kpis: {
        activeOnPlatform: activeOnPlatformCount,
        totalFleet: totalFleetCount,
        activePct,
        activeDeltaVs7d: baseActive !== null ? Math.round((activeOnPlatformCount - baseActive) * 10) / 10 : null,
        fulfillmentRate: currentAgg.fulfillmentRate,
        fulfillmentDeltaVs7d: baseFulfill !== null ? Math.round((currentAgg.fulfillmentRate - baseFulfill) * 10) / 10 : null,
        cancellationRate: currentAgg.cancellationRate,
        cancellationDeltaVs7d: baseCancel !== null ? Math.round((currentAgg.cancellationRate - baseCancel) * 10) / 10 : null,
        totalOrders: currentAgg.totalOrders,
        totalCompleted: currentAgg.totalCompleted,
        totalCancelled: currentAgg.totalCancelled,
        totalLive: currentAgg.totalLive,
        totalDisputed: currentAgg.totalDisputed,
        totalCustomerCancelled: currentAgg.totalCustomerCancelled,
        totalRiderCancelled: currentAgg.totalRiderCancelled,
        totalOtherCancelled: currentAgg.totalOtherCancelled,
        totalKm: currentAgg.totalKm,
        drivers10Plus: currentAgg.drivers10Plus,
        activeDriversCount: currentAgg.activeDriversCount,
        drivers10PlusDeltaPct: base10Plus !== null && base10Plus > 0
          ? Math.round(((currentAgg.drivers10Plus - base10Plus) / base10Plus) * 1000) / 10
          : null,
        grossRevenue: currentAgg.totalGross,
        grossDeltaPctVs7d: baseGross !== null && baseGross > 0
          ? Math.round(((currGrossForDelta - baseGross) / baseGross) * 1000) / 10
          : null,
        driverShareTotal: currentAgg.totalDriverShare,
        sikharShareTotal: currentAgg.totalSikharShare
      },
      utilization: {
        totalFleet: totalFleetCount,
        activeOnPlatform: activeOnPlatformCount,
        activePct,
        idleOrNotLoggedIn: idleCount,
        idlePct: totalFleetCount > 0 ? Math.round((idleCount / totalFleetCount) * 1000) / 10 : 0,
        maintenanceOnly: maintCount,
        maintenancePct: totalFleetCount > 0 ? Math.round((maintCount / totalFleetCount) * 1000) / 10 : 0
      },
      fleetMix: {
        totalFleet: totalFleetCount,
        rapidoFeedVehicles,
        rapidoFeedPct: totalFleetCount > 0 ? Math.round((rapidoFeedVehicles / totalFleetCount) * 1000) / 10 : 0,
        revenueShareContractVehicles,
        revenueShareContractPct: totalFleetCount > 0 ? Math.round((revenueShareContractVehicles / totalFleetCount) * 1000) / 10 : 0,
        activeInWindow: activeOnPlatformCount,
        activeInWindowPct: activePct,
        idleInWindow: idleCount,
        idleInWindowPct: totalFleetCount > 0 ? Math.round((idleCount / totalFleetCount) * 1000) / 10 : 0
      },
      trend7d,
      tabs: {
        performance: currentAgg.rows,
        revenueShare: revenueShareRows,
        inactive: inactiveVehicles,
        cancellations: cancellationRows
      }
    }
  });
});

// POST /api/rentals/rapido-sharing/generate-invoice - Generate invoice from Rapido Sharing earnings
router.post('/rapido-sharing/generate-invoice', (req, res) => {
  const {
    date,
    driverId = null,
    driverName,
    driverPhone = '',
    vehicleRegistration = '',
    vehicleModel = 'Partner Fleet Vehicle',
    grossEarnings = 0,
    driverShare = 0,
    sikharShare = 0,
    driverSharePercent = null,
    sikharSharePercent = null,
    appliedSlab = null,
    tripCount = 0,
    loginHours = null,
    loginMinutes = null,
    loginHoursLabel = null
  } = req.body || {};

  const billDate = toDateOnly(date) || getTodayDateOnly();
  const computedLogin = !loginHoursLabel
    ? computeLoginHoursForDriver(getAllTripsForDate(billDate), driverPhone, vehicleRegistration, billDate)
    : null;
  const finalLoginHours = loginHours !== null ? Number(loginHours) : (computedLogin?.loginHours ?? null);
  const finalLoginMinutes = loginMinutes !== null ? Number(loginMinutes) : (computedLogin?.loginMinutes || 0);
  const finalLoginLabel = loginHoursLabel || computedLogin?.loginHoursLabel || null;

  const grossNum = Math.round((Number(grossEarnings) || 0) * 100) / 100;
  const resolvedSplit = grossNum > 0
    ? resolveRevenueSplit(DEFAULT_RAPIDO_REVENUE_SLABS, grossNum, Number(driverSharePercent) || 20, Number(sikharSharePercent) || 80)
    : null;
  const effDriverPct = driverSharePercent !== null ? Number(driverSharePercent) : (resolvedSplit?.driverPercent ?? 20);
  const effSikharPct = sikharSharePercent !== null ? Number(sikharSharePercent) : (resolvedSplit?.sikharPercent ?? 80);
  const effSlab = appliedSlab || resolvedSplit?.appliedSlab || null;
  const computedDriverShare = grossNum > 0
    ? Math.round((grossNum * (effDriverPct / 100)) * 100) / 100
    : Math.round((Number(driverShare) || 0) * 100) / 100;
  const amount = grossNum > 0
    ? Math.round((grossNum - computedDriverShare) * 100) / 100
    : Math.round((Number(sikharShare) || 0) * 100) / 100;

  if (!driverName || amount <= 0) {
    return res.status(400).json({ success: false, message: 'Driver name and Sikhar share amount (> ₹0) are required to generate invoice.' });
  }

  const invoicesData = readJson(INVOICES_FILE, { summary: {}, invoices: [] });
  const p10 = normalizePhone10(driverPhone);
  const lease = findRevenueLeaseForDate(
    readJson(LEASES_FILE, { leases: [] }).leases,
    { id: driverId, phone: driverPhone, name: driverName },
    billDate
  );
  const existing = (invoicesData.invoices || []).find(
    inv =>
      toDateOnly(inv.invoiceDate) === billDate &&
      inv.source === 'rapido-sharing' &&
      ((lease && inv.leaseId === lease.id) ||
        (p10 && normalizePhone10(inv.driverPhone || inv.customerPhone) === p10))
  );
  if (existing) {
    return res.status(200).json({
      success: true,
      alreadyExists: true,
      message: `Invoice ${existing.invoiceNumber} already exists for ${driverName} on ${billDate}.`,
      data: existing
    });
  }
  if (!lease) {
    return res.status(409).json({
      success: false,
      code: 'NO_REVENUE_LEASE',
      message: `${driverName} had no revenue-share lease on ${formatDisplayDate(billDate)}, so no Rapido invoice can be generated.`
    });
  }

  const invNumber = `INV-26-${uniqueSuffix()}`;

  const newInvoice = {
    id: invNumber,
    invoiceNumber: invNumber,
    leaseId: lease.id,
    leaseNumber: lease.leaseNumber || null,
    customerName: driverName,
    customerId: `CUST-26-${uniqueSuffix()}`,
    driverId: driverId || null,
    driverName,
    driverPhone,
    vehicleRegistration: String(vehicleRegistration || 'UNASSIGNED').toUpperCase(),
    vehicleModel,
    invoiceDate: billDate,
    dueDate: billDate,
    startDate: billDate,
    endDate: billDate,
    period: formatDisplayDate(billDate),
    baseAmount: amount,
    gstPercent: 0,
    gstAmount: 0,
    totalAmount: amount,
    amountPaid: 0,
    balanceDue: amount,
    status: 'Pending',
    paymentMethod: null,
    paidDate: null,
    source: 'rapido-sharing',
    rapidoMeta: {
      date: billDate,
      tripCount: Number(tripCount) || 0,
      grossEarnings: grossNum,
      netEarnings: grossNum,
      driverShare: computedDriverShare,
      sikharShare: amount,
      driverSharePercent: effDriverPct,
      sikharSharePercent: effSikharPct,
      appliedSlab: effSlab,
      loginHours: finalLoginHours,
      loginMinutes: finalLoginMinutes,
      loginHoursLabel: finalLoginLabel
    },
    notes: `Rapido Revenue Share (${effDriverPct}% Driver / ${effSikharPct}% Sikhar${effSlab?.label ? ` · Slab ${effSlab.label}` : ''} on ${Number(tripCount) || 0} trips · Gross ₹${grossNum.toLocaleString('en-IN')}).`
  };

  const driversData = readJson(DRIVERS_FILE, { drivers: [] });
  const walletRes = applyWalletSettlementForInvoice(driversData, newInvoice, {
    txType: 'Rapido Share Auto-Debit',
    txMethodLabel: `Rapido Invoice ${invNumber} (${billDate})`
  });
  if (walletRes.driverModified) {
    writeJson(DRIVERS_FILE, driversData);
  }

  invoicesData.invoices.unshift(newInvoice);
  recalculateInvoiceSummaries(invoicesData);
  writeJson(INVOICES_FILE, invoicesData);

  res.status(201).json({
    success: true,
    message: walletRes.settled
      ? `Rapido invoice ${invNumber} (₹${amount.toLocaleString('en-IN')}) generated & auto-deducted from ${driverName}'s wallet.`
      : `Rapido invoice ${invNumber} (₹${amount.toLocaleString('en-IN')}) generated as Pending (added to pending dues).`,
    data: newInvoice
  });
});

// The share percentage depends on each day's gross fare, so the all-time figure is the sum of the days.
function computeAllTimeRapidoSummary(driverPhone, vehicleReg, driverPct, sikharPct, slabs) {
  const belongs = createTripMatcher(driverPhone, vehicleReg);
  const total = { tripCount: 0, grossEarnings: 0, driverShare: 0, sikharShare: 0, totalKm: 0, trips: [] };
  for (const dayTrips of getTripIndex().byDate.values()) {
    const own = dayTrips.filter((t) => isCompletedTrip(t) && belongs(t));
    if (own.length === 0) continue;
    const day = computeRapidoSummaryForDriver(own, driverPhone, vehicleReg, driverPct, sikharPct, slabs);
    total.tripCount += day.tripCount;
    total.grossEarnings += day.grossEarnings;
    total.driverShare += day.driverShare;
    total.sikharShare += day.sikharShare;
    total.totalKm += day.totalKm;
    total.trips.push(...day.trips);
  }
  const gross = roundMoney(total.grossEarnings);
  const driverShare = roundMoney(total.driverShare);
  const effectivePct = gross > 0 ? roundMoney((driverShare / gross) * 100) : driverPct;
  return {
    ...total,
    grossEarnings: gross,
    netEarnings: gross,
    driverShare,
    sikharShare: roundMoney(total.sikharShare),
    totalKm: Math.round(total.totalKm * 10) / 10,
    driverSharePercent: effectivePct,
    sikharSharePercent: roundMoney(100 - effectivePct),
    appliedSlab: null
  };
}

// GET /api/rentals/driver-summary - Consolidated Lease + Today/Total Rapido + Today Invoices for Driver Module
router.get('/driver-summary', (req, res) => {
  reconcileExpiredLeases();
  reconcileDailyLeaseInvoices();
  const { driverId = '', driverPhone = '', driverName = '' } = req.query;
  const todayStr = getTodayDateOnly();

  const leasesData = readJson(LEASES_FILE, { leases: [] });
  const invoicesData = readJson(INVOICES_FILE, { invoices: [] });

  const targetDriver = { id: driverId, phone: driverPhone, name: driverName };
  const driverLeases = (leasesData.leases || []).filter(l => matchesDriverSafe(targetDriver, l));
  const activeLease = driverLeases.find(l => l.status === 'Active') || driverLeases[0] || null;
  const allLeaves = Array.isArray(leasesData.leaves) ? leasesData.leaves : [];
  const driverLeaves = allLeaves.filter((lv) => {
    if (activeLease && (lv.leaseId === activeLease.id || lv.leaseNumber === activeLease.leaseNumber)) return true;
    return matchesDriverSafe(targetDriver, lv);
  });
  const approvedLeaveDates = activeLease ? getApprovedLeaveDatesForLease(activeLease, allLeaves) : [];

  const driverInvoices = (invoicesData.invoices || []).filter(i => matchesDriverSafe(targetDriver, i));
  const todayInvoices = driverInvoices.filter(i => toDateOnly(i.invoiceDate) === todayStr);

  const vReg = activeLease?.vehicleRegistration || '';
  const dPct = Number(activeLease?.driverSharePercent || 20);
  const sPct = Number(activeLease?.sikharSharePercent || 80);

  const todayRapido = computeRapidoSummaryForDriver(getTripsForDate(todayStr), driverPhone, vReg, dPct, sPct, activeLease?.revenueSlabs || null);
  const totalRapido = computeAllTimeRapidoSummary(driverPhone, vReg, dPct, sPct, activeLease?.revenueSlabs || null);

  res.json({
    success: true,
    data: {
      todayDate: todayStr,
      activeLease,
      leases: driverLeases,
      leaves: driverLeaves,
      approvedLeaveDates,
      todayOnLeave: approvedLeaveDates.includes(todayStr),
      todayInvoices,
      invoices: driverInvoices,
      rapidoSummary: {
        driverSharePercent: todayRapido.driverSharePercent || dPct,
        sikharSharePercent: todayRapido.sikharSharePercent || sPct,
        appliedSlab: todayRapido.appliedSlab || null,
        revenueSlabs: activeLease?.revenueSlabs || [],
        today: todayRapido,
        allTime: totalRapido
      }
    }
  });
});

// POST /api/rentals/leases/:id/pay-escrow-wallet - Settle remaining escrow security deposit directly from Driver Wallet
router.post('/leases/:id/pay-escrow-wallet', (req, res) => {
  const { id } = req.params;
  const leasesData = readJson(LEASES_FILE, { summary: {}, leases: [] });
  const driversData = readJson(DRIVERS_FILE, { drivers: [] });
  const invoicesData = readJson(INVOICES_FILE, { summary: {}, invoices: [] });

  const leaseIdx = (leasesData.leases || []).findIndex(l => l.id === id || l.leaseNumber === id);
  if (leaseIdx === -1) {
    return res.status(404).json({ success: false, message: 'Lease agreement not found.' });
  }
  const lease = leasesData.leases[leaseIdx];
  const pendingAmt = Math.round((Number(lease.depositPending ?? lease.securityDeposit ?? 0)) * 100) / 100;
  if (lease.depositStatus === 'Held in Escrow' || pendingAmt <= 0) {
    return res.status(400).json({ success: false, message: 'Escrow security deposit is already settled.' });
  }

  const drvIdx = (driversData.drivers || []).findIndex(d => matchesDriverSafe(d, lease));
  if (drvIdx === -1) {
    return res.status(404).json({ success: false, message: 'Driver wallet record not found.' });
  }

  const drv = driversData.drivers[drvIdx];
  drv.wallet = drv.wallet || { spendableBalance: 0, postedBalance: 0, outstandingDues: 0, pendingLeases: [] };
  const avail = Number(drv.wallet.spendableBalance || 0);

  if (avail < pendingAmt) {
    return res.status(400).json({
      success: false,
      message: `Insufficient wallet balance (₹${avail.toLocaleString('en-IN')}). Needs ₹${pendingAmt.toLocaleString('en-IN')} to settle escrow.`
    });
  }

  drv.wallet.spendableBalance = Math.round((avail - pendingAmt) * 100) / 100;
  drv.wallet.postedBalance = Math.round((Number(drv.wallet.postedBalance ?? avail) - pendingAmt) * 100) / 100;

  const dateTimeStr = `${formatDisplayDate(getTodayDateOnly())}, Security Deposit Payout`;
  const txEntry = {
    id: `WTX-ESC-${uniqueSuffix()}`,
    date: dateTimeStr,
    forDate: formatDisplayDate(getTodayDateOnly()),
    type: `Security Deposit Payout (${lease.leaseNumber})`,
    amount: `-₹${pendingAmt.toLocaleString('en-IN')}`,
    category: 'debit',
    method: `${lease.vehicleRegistration} · Security Deposit Settled`,
    balanceAfter: formatWalletBalanceAfter(drv.wallet.spendableBalance),
    status: 'Settled'
  };
  if (Array.isArray(drv.wallet.transactionHistory)) {
    drv.wallet.transactionHistory.unshift(txEntry);
  }
  drv.wallet.recentTransactions = [txEntry, ...(drv.wallet.recentTransactions || [])];

  // Update lease escrow fields
  lease.depositPaid = Number(lease.securityDeposit || pendingAmt);
  lease.depositPending = 0;
  lease.depositStatus = 'Held in Escrow';
  lease.depositReceipt = lease.depositReceipt || `WLT-ESC-${uniqueSuffix()}`;
  if (lease.agreementSigned) {
    lease.status = 'Active';
  }
  if (drv.deal) {
    drv.deal.depositStatus = 'Held in Escrow';
    drv.deal.leaseStatus = lease.status;
  }

  // Settle matching escrow invoice if present and clear pending dues
  const escrowInv = findOpenDepositInvoice(invoicesData, lease);
  if (escrowInv) {
    const escrowDue = invoiceDue(escrowInv);
    escrowInv.amountPaid = Number(escrowInv.totalAmount || pendingAmt);
    escrowInv.balanceDue = 0;
    escrowInv.status = 'Paid';
    escrowInv.paymentMethod = 'Driver Spendable Wallet';
    escrowInv.paidDate = new Date().toISOString();
    recalculateInvoiceSummaries(invoicesData);
    writeJson(INVOICES_FILE, invoicesData);
    clearDriverPendingFromInvoice(escrowInv, escrowDue);
  }

  // Re-read driversData if clearDriverPendingFromInvoice updated it, then save wallet tx & balance
  const latestDrivers = readJson(DRIVERS_FILE, { drivers: [] });
  const lIdx = (latestDrivers.drivers || []).findIndex(d => d.id === drv.id);
  if (lIdx !== -1) {
    latestDrivers.drivers[lIdx].wallet = {
      ...latestDrivers.drivers[lIdx].wallet,
      spendableBalance: drv.wallet.spendableBalance,
      postedBalance: drv.wallet.postedBalance,
      recentTransactions: drv.wallet.recentTransactions,
      transactionHistory: drv.wallet.transactionHistory
    };
    latestDrivers.drivers[lIdx].deal = drv.deal;
    writeJson(DRIVERS_FILE, latestDrivers);
  } else {
    writeJson(DRIVERS_FILE, driversData);
  }

  recalculateLeaseSummary(leasesData);
  writeJson(LEASES_FILE, leasesData);
  giveVehicleToLeaseDriver(lease);

  res.json({
    success: true,
    message: `Remaining escrow ₹${pendingAmt.toLocaleString('en-IN')} paid from ${drv.name}'s wallet for ${lease.leaseNumber}.`,
    data: lease
  });
});

// =========================================================================
// 5. DRIVER LEAVE & ABSENT MANAGEMENT (FIXED LEASE ONLY)
// =========================================================================

// GET /api/rentals/leaves - List leave requests & admin-marked absences
router.get('/leaves', (req, res) => {
  const { driverId = '', driverPhone = '', leaseId = '', status = 'all', date = '' } = req.query;
  const leasesData = readJson(LEASES_FILE, { summary: {}, leases: [], leaves: [] });
  let list = Array.isArray(leasesData.leaves) ? [...leasesData.leaves] : [];

  if (leaseId) {
    list = list.filter((lv) => lv.leaseId === leaseId || lv.leaseNumber === leaseId);
  }
  if (driverId || driverPhone) {
    const target = { id: driverId, phone: driverPhone };
    list = list.filter((lv) => matchesDriverSafe(target, lv));
  }
  if (status && status !== 'all') {
    const q = status.toLowerCase();
    list = list.filter((lv) => String(lv.status || '').toLowerCase() === q);
  }
  if (date) {
    const targetDate = toDateOnly(date);
    list = list.filter((lv) => {
      const dates = Array.isArray(lv.dates) && lv.dates.length > 0 ? lv.dates : expandLeaveDates(lv.startDate, lv.endDate);
      return dates.includes(targetDate);
    });
  }

  const allLeaves = Array.isArray(leasesData.leaves) ? leasesData.leaves : [];
  const todayStr = getTodayDateOnly();
  const approvedLeaves = allLeaves.filter((lv) => String(lv.status || '').toLowerCase() === 'approved');
  const todayAbsentLeaves = approvedLeaves.filter((lv) => {
    const dates = Array.isArray(lv.dates) && lv.dates.length > 0 ? lv.dates : expandLeaveDates(lv.startDate, lv.endDate);
    return dates.includes(todayStr);
  });

  res.json({
    success: true,
    data: {
      leaves: list,
      summary: {
        total: allLeaves.length,
        pendingCount: allLeaves.filter((lv) => String(lv.status || '').toLowerCase() === 'pending').length,
        approvedCount: approvedLeaves.length,
        rejectedCount: allLeaves.filter((lv) => String(lv.status || '').toLowerCase() === 'rejected').length,
        todayAbsentCount: todayAbsentLeaves.length,
        totalExemptedDays: approvedLeaves.reduce((s, lv) => s + Number(lv.daysCount || (lv.dates || []).length || 0), 0),
        totalWaivedAmount: Math.round(approvedLeaves.reduce((s, lv) => s + Number(lv.waivedAmount || 0), 0) * 100) / 100
      }
    }
  });
});

// POST /api/rentals/leaves - Create leave request (Driver) or mark Absent/Leave (Admin)
router.post('/leaves', (req, res) => {
  const {
    leaseId = '',
    leaseNumber = '',
    driverId = '',
    driverPhone = '',
    driverName = '',
    startDate,
    endDate,
    reason = 'Personal / Family',
    notes = '',
    source = 'driver',
    adminNote = ''
  } = req.body || {};

  const sDate = toDateOnly(startDate);
  const eDate = toDateOnly(endDate || startDate);
  if (!sDate || !eDate || sDate > eDate) {
    return res.status(400).json({
      success: false,
      message: 'Please provide valid leave start and end dates.'
    });
  }

  const dates = expandLeaveDates(sDate, eDate);
  if (dates.length === 0 || dates[dates.length - 1] !== eDate) {
    return res.status(400).json({
      success: false,
      message: 'Leave duration must be between 1 and 31 days.'
    });
  }

  const leasesData = readJson(LEASES_FILE, { summary: {}, leases: [], leaves: [] });
  const targetDriver = { id: driverId, phone: driverPhone, name: driverName };

  let lease = null;
  if (leaseId || leaseNumber) {
    lease = (leasesData.leases || []).find(
      (l) => (leaseId && l.id === leaseId) || (leaseNumber && l.leaseNumber === leaseNumber)
    );
  }
  if (!lease && (driverId || driverPhone || driverName)) {
    const driverLeases = (leasesData.leases || []).filter((l) => matchesDriverSafe(targetDriver, l));
    lease =
      driverLeases.find((l) => l.status === 'Active' && isFixedLeaseRecord(l)) ||
      driverLeases.find((l) => l.status === 'Active') ||
      driverLeases[0] ||
      null;
  }

  if (!lease) {
    return res.status(404).json({
      success: false,
      message: 'No active lease found for this driver.'
    });
  }

  if (!isFixedLeaseRecord(lease)) {
    return res.status(400).json({
      success: false,
      message: 'Leave requests are only applicable to Fixed Lease plans. Rapido / Revenue Share plans are billed per trip only—no rent is charged on off days.'
    });
  }

  const leaseStart = toDateOnly(lease.startDate);
  const leaseEnd = toDateOnly(lease.endDate);
  if (leaseStart && sDate < leaseStart) {
    return res.status(400).json({
      success: false,
      message: `Leave date cannot be before lease start date (${formatDisplayDate(leaseStart)}).`
    });
  }
  if (leaseEnd && eDate > leaseEnd) {
    return res.status(400).json({
      success: false,
      message: `Leave date cannot exceed lease end date (${formatDisplayDate(leaseEnd)}).`
    });
  }

  leasesData.leaves = Array.isArray(leasesData.leaves) ? leasesData.leaves : [];
  const existingConflict = leasesData.leaves.find((lv) => {
    if (lv.leaseId !== lease.id && lv.leaseNumber !== lease.leaseNumber) return false;
    const st = String(lv.status || '').toLowerCase();
    if (st === 'rejected') return false;
    const lvDates = Array.isArray(lv.dates) && lv.dates.length > 0 ? lv.dates : expandLeaveDates(lv.startDate, lv.endDate);
    return dates.some((d) => lvDates.includes(d));
  });

  if (existingConflict) {
    return res.status(409).json({
      success: false,
      message: `A ${existingConflict.status.toLowerCase()} leave already overlaps one or more selected dates (${existingConflict.startDate} to ${existingConflict.endDate}).`
    });
  }

  const isAdminSource = String(source).toLowerCase() === 'admin';
  const dailyRate = Number(lease.rateAmount || 0);
  const waivedAmount = Math.round(dailyRate * dates.length * 100) / 100;
  const leaveId = `LV-26-${uniqueSuffix()}`;

  const leaveRecord = {
    id: leaveId,
    leaseId: lease.id,
    leaseNumber: lease.leaseNumber,
    driverId: lease.driverId || driverId,
    driverName: lease.driverName || lease.customerName || driverName,
    driverPhone: lease.driverPhone || lease.customerPhone || driverPhone,
    vehicleRegistration: lease.vehicleRegistration || '',
    dealType: lease.dealType || 'Fixed Lease',
    dailyRate,
    startDate: sDate,
    endDate: eDate,
    dates,
    daysCount: dates.length,
    reason: String(reason || 'Personal / Family').trim(),
    notes: String(notes || '').trim(),
    status: isAdminSource ? 'Approved' : 'Pending',
    source: isAdminSource ? 'admin' : 'driver',
    requestedAt: new Date().toISOString(),
    reviewedAt: isAdminSource ? new Date().toISOString() : null,
    reviewedBy: isAdminSource ? 'Fleet Admin' : null,
    adminNote: isAdminSource ? String(adminNote || 'Marked absent / leave by Fleet Admin — lease rent exempted.').trim() : '',
    waivedAmount
  };

  let exemptionResult = { waivedCount: 0, refundedAmount: 0, driversModified: false, invoicesModified: false };
  if (isAdminSource) {
    const invoicesData = readJson(INVOICES_FILE, { summary: {}, invoices: [] });
    const driversData = readJson(DRIVERS_FILE, { drivers: [] });
    exemptionResult = applyLeaveExemptionToExistingInvoices(lease, leaveRecord, invoicesData, driversData);
    if (exemptionResult.invoicesModified) {
      recalculateInvoiceSummaries(invoicesData);
      writeJson(INVOICES_FILE, invoicesData);
    }
    if (exemptionResult.driversModified) {
      writeJson(DRIVERS_FILE, driversData);
    }
  }

  leasesData.leaves.unshift(leaveRecord);
  writeJson(LEASES_FILE, leasesData);

  res.status(201).json({
    success: true,
    message: isAdminSource
      ? `Marked ${leaveRecord.driverName} absent/on leave for ${dates.length} day(s). Daily lease rent (₹${waivedAmount.toLocaleString('en-IN')}) will not be cut${exemptionResult.refundedAmount > 0 ? ` (₹${exemptionResult.refundedAmount.toLocaleString('en-IN')} refunded to wallet)` : ''}.`
      : `Leave request (${dates.length} day${dates.length === 1 ? '' : 's'}) submitted for Fleet Admin approval.`,
    data: leaveRecord,
    exemption: exemptionResult
  });
});

// POST /api/rentals/leaves/:id/approve - Approve pending leave and waive/refund lease charges for those dates
router.post('/leaves/:id/approve', (req, res) => {
  const { id } = req.params;
  const { adminNote = '' } = req.body || {};
  const leasesData = readJson(LEASES_FILE, { summary: {}, leases: [], leaves: [] });
  const leaves = Array.isArray(leasesData.leaves) ? leasesData.leaves : [];
  const idx = leaves.findIndex((lv) => lv.id === id);

  if (idx === -1) {
    return res.status(404).json({ success: false, message: 'Leave request not found.' });
  }

  const leaveRecord = leaves[idx];
  if (String(leaveRecord.status || '').toLowerCase() === 'approved') {
    return res.json({ success: true, message: 'Leave request is already approved.', data: leaveRecord });
  }

  const lease = (leasesData.leases || []).find(
    (l) => l.id === leaveRecord.leaseId || l.leaseNumber === leaveRecord.leaseNumber
  );

  leaveRecord.status = 'Approved';
  leaveRecord.reviewedAt = new Date().toISOString();
  leaveRecord.reviewedBy = 'Fleet Admin';
  if (adminNote) leaveRecord.adminNote = String(adminNote).trim();

  let exemptionResult = { waivedCount: 0, refundedAmount: 0, driversModified: false, invoicesModified: false };
  if (lease) {
    const invoicesData = readJson(INVOICES_FILE, { summary: {}, invoices: [] });
    const driversData = readJson(DRIVERS_FILE, { drivers: [] });
    exemptionResult = applyLeaveExemptionToExistingInvoices(lease, leaveRecord, invoicesData, driversData);
    if (exemptionResult.invoicesModified) {
      recalculateInvoiceSummaries(invoicesData);
      writeJson(INVOICES_FILE, invoicesData);
    }
    if (exemptionResult.driversModified) {
      writeJson(DRIVERS_FILE, driversData);
    }
  }

  writeJson(LEASES_FILE, leasesData);

  res.json({
    success: true,
    message: `Leave approved for ${leaveRecord.driverName} (${leaveRecord.daysCount} day(s)). Lease rent will not be cut for those dates${exemptionResult.refundedAmount > 0 ? ` — ₹${exemptionResult.refundedAmount.toLocaleString('en-IN')} refunded to wallet` : ''}.`,
    data: leaveRecord,
    exemption: exemptionResult
  });
});

// POST /api/rentals/leaves/:id/reject - Reject pending leave request
router.post('/leaves/:id/reject', (req, res) => {
  const { id } = req.params;
  const { adminNote = '' } = req.body || {};
  const leasesData = readJson(LEASES_FILE, { summary: {}, leases: [], leaves: [] });
  const leaves = Array.isArray(leasesData.leaves) ? leasesData.leaves : [];
  const idx = leaves.findIndex((lv) => lv.id === id);

  if (idx === -1) {
    return res.status(404).json({ success: false, message: 'Leave request not found.' });
  }

  leaves[idx].status = 'Rejected';
  leaves[idx].reviewedAt = new Date().toISOString();
  leaves[idx].reviewedBy = 'Fleet Admin';
  leaves[idx].adminNote = String(adminNote || 'Rejected by Fleet Admin').trim();

  writeJson(LEASES_FILE, leasesData);

  res.json({
    success: true,
    message: `Leave request ${id} rejected.`,
    data: leaves[idx]
  });
});

// DELETE /api/rentals/leaves/:id - Cancel/remove a leave entry
router.delete('/leaves/:id', (req, res) => {
  const { id } = req.params;
  const leasesData = readJson(LEASES_FILE, { summary: {}, leases: [], leaves: [] });
  const leaves = Array.isArray(leasesData.leaves) ? leasesData.leaves : [];
  const idx = leaves.findIndex((lv) => lv.id === id);

  if (idx === -1) {
    return res.status(404).json({ success: false, message: 'Leave entry not found.' });
  }

  const [removed] = leaves.splice(idx, 1);
  leasesData.leaves = leaves;
  writeJson(LEASES_FILE, leasesData);
  reconcileDailyLeaseInvoices();

  res.json({
    success: true,
    message: `Leave entry ${removed.id} removed.`,
    data: removed
  });
});

export default router;
