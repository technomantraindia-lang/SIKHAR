import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { persistOperationalDomains } from '../config/operationalStore.js';

const router = express.Router();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const LEASES_FILE = path.join(__dirname, '../data/leases.json');
const INVOICES_FILE = path.join(__dirname, '../data/invoices.json');
const DRIVERS_FILE = path.join(__dirname, '../data/drivers.json');
const FLEET_FILE = path.join(__dirname, '../data/fleet.json');
const TRIPS_FILE = path.join(__dirname, '../data/trips.json');

// Helpers for safe file I/O
function readJson(file, fallback = {}) {
  try {
    if (!fs.existsSync(file)) return fallback;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    console.error(`Failed to read ${file}:`, err);
    return fallback;
  }
}

function writeJson(file, data) {
  try {
    fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
    return true;
  } catch (err) {
    console.error(`Failed to write ${file}:`, err);
    return false;
  }
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function toDateOnly(value) {
  if (!value) return '';
  const str = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  if (/^\d{4}-\d{2}-\d{2}T/.test(str) && (str.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(str))) {
    const parsed = new Date(str);
    if (!Number.isNaN(parsed.getTime())) {
      return new Date(parsed.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
    }
  }
  const isoMatch = str.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) return isoMatch[1];
  const dmyMatch = str.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})/);
  if (dmyMatch) {
    const months = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };
    const mon = months[dmyMatch[2].slice(0, 3).toLowerCase()];
    if (mon) {
      return `${dmyMatch[3]}-${mon}-${String(dmyMatch[1]).padStart(2, '0')}`;
    }
  }
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return '';
  return new Date(parsed.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function getTodayDateOnly() {
  return new Date(Date.now() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function normalizePhone10(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function matchesDriverSafe(driver, rec) {
  if (!driver || !rec) return false;
  const dPhone = normalizePhone10(driver.phone);
  const rPhone = normalizePhone10(rec.driverPhone || rec.customerPhone || rec.phone);
  if (dPhone && rPhone) {
    return dPhone === rPhone;
  }
  if (rec.driverId && driver.id && rec.driverId === driver.id) {
    return true;
  }
  const dName = String(driver.name || '').trim().toLowerCase();
  const rName = String(rec.driverName || rec.customerName || rec.name || '').trim().toLowerCase();
  return Boolean(dName && rName && dName === rName);
}

function formatDisplayDate(dateStr) {
  const only = toDateOnly(dateStr);
  if (!only) return dateStr || '';
  const [y, m, d] = only.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function isCompletedTrip(trip) {
  const st = String(trip?.status || '').toLowerCase();
  return st === 'dropped' || st === 'completed';
}

function getTripsForDate(dateOnly) {
  const tripsJson = readJson(TRIPS_FILE, { trips: [] });
  const rawList = Array.isArray(tripsJson) ? tripsJson : (tripsJson.trips || []);
  return rawList.filter((t) => {
    if (!isCompletedTrip(t)) return false;
    const tDate = toDateOnly(t.createdAt || t.updatedAt || t.invoiceDate || t.startTime || t.endTime);
    return tDate === dateOnly;
  });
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
      driverPercent: Number(fallbackDriverPct) || 75,
      sikharPercent: Number(fallbackSikharPct) || 25,
      appliedSlab: null
    };
  }

  const amt = Number(dailyAmount) || 0;
  let matched = list.find((s) => amt >= s.minAmount && (s.maxAmount === null || amt <= s.maxAmount));
  if (!matched) {
    matched = amt < list[0].minAmount ? list[0] : list[list.length - 1];
  }

  const label = matched.maxAmount === null
    ? `₹${matched.minAmount.toLocaleString('en-IN')}+`
    : `₹${matched.minAmount.toLocaleString('en-IN')}–₹${matched.maxAmount.toLocaleString('en-IN')}`;

  return {
    driverPercent: matched.driverPercent,
    sikharPercent: matched.sikharPercent,
    appliedSlab: { ...matched, label }
  };
}

function computeRapidoSummaryForDriver(tripsList, driverPhone, vehicleReg, driverSharePct = 75, sikharSharePct = 25, revenueSlabs = null) {
  const p10 = normalizePhone10(driverPhone);
  const vReg = String(vehicleReg || '').trim().toUpperCase();
  const matched = tripsList.filter((t) => {
    const tPhone = normalizePhone10(t.driverPhone);
    const tVeh = String(t.vehicleNumber || t.vehicle || '').trim().toUpperCase();
    if (p10 && tPhone && p10 === tPhone) return true;
    if (vReg && tVeh && vReg === tVeh) return true;
    return false;
  });

  let grossEarnings = 0;
  let netEarnings = 0;
  let totalKm = 0;

  for (const t of matched) {
    const gross = Number(t.grossFare ?? t.tripFare ?? 0) || 0;
    const net = Number(t.netFare ?? gross) || 0;
    const km = Number(t.distanceKm ?? t.estimatedDistance ?? 0) || 0;
    grossEarnings += gross;
    netEarnings += net;
    totalKm += km;
  }

  const hasSlabs = Array.isArray(revenueSlabs) && revenueSlabs.length > 0;
  const resolved = hasSlabs
    ? resolveRevenueSplit(revenueSlabs, grossEarnings, driverSharePct, sikharSharePct)
    : {
        driverPercent: Number(driverSharePct) || 75,
        sikharPercent: Number(sikharSharePct) || 25,
        appliedSlab: null
      };

  let driverShare = 0;
  let sikharShare = 0;
  const trips = [];

  for (const t of matched) {
    const gross = Number(t.grossFare ?? t.tripFare ?? 0) || 0;
    const net = Number(t.netFare ?? gross) || 0;
    const dShare = hasSlabs
      ? Math.round((net * (resolved.driverPercent / 100)) * 100) / 100
      : (t.driverShare !== undefined && t.driverShare !== null
          ? Number(t.driverShare) || 0
          : Math.round((net * (resolved.driverPercent / 100)) * 100) / 100);
    const sShare = hasSlabs
      ? Math.round((net * (resolved.sikharPercent / 100)) * 100) / 100
      : (t.sikharShare !== undefined && t.sikharShare !== null
          ? Number(t.sikharShare) || 0
          : Math.round((net * (resolved.sikharPercent / 100)) * 100) / 100);
    const km = Number(t.distanceKm ?? t.estimatedDistance ?? 0) || 0;

    driverShare += dShare;
    sikharShare += sShare;

    trips.push({
      id: t.id || t.tripId || t.rapidoOrderId || `TRP-${trips.length + 1}`,
      orderId: t.rapidoOrderId || t.orderId || t.id || '—',
      createdAt: t.createdAt || t.updatedAt || '',
      pickup: t.pickupAddress || t.pickupLocation || t.pickup || '—',
      drop: t.dropAddress || t.dropLocation || t.drop || '—',
      distanceKm: Math.round(km * 10) / 10,
      grossFare: Math.round(gross * 100) / 100,
      netFare: Math.round(net * 100) / 100,
      driverShare: Math.round(dShare * 100) / 100,
      sikharShare: Math.round(sShare * 100) / 100,
      status: t.status || 'completed'
    });
  }

  return {
    tripCount: matched.length,
    grossEarnings: Math.round(grossEarnings * 100) / 100,
    netEarnings: Math.round(netEarnings * 100) / 100,
    driverShare: Math.round(driverShare * 100) / 100,
    sikharShare: Math.round(sikharShare * 100) / 100,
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

function clearDriverPendingFromInvoice(invoice, clearedAmount) {
  if (!invoice || clearedAmount <= 0) return;
  try {
    const driversData = readJson(DRIVERS_FILE, { drivers: [] });
    const dIdx = (driversData.drivers || []).findIndex(d => matchesDriverSafe(d, invoice));
    if (dIdx === -1) return;

    const drv = driversData.drivers[dIdx];
    if (!drv.wallet) return;

    const prevOut = Number(drv.wallet.outstandingDues || 0);
    drv.wallet.outstandingDues = Math.max(0, Math.round((prevOut - clearedAmount) * 100) / 100);

    if (Array.isArray(drv.wallet.pendingLeases) && drv.wallet.pendingLeases.length > 0) {
      let rem = clearedAmount;
      const nextPending = [];
      const settledLeaseUpdates = new Map();

      for (const item of drv.wallet.pendingLeases) {
        const matchesLease =
          (invoice.invoiceNumber && item.invoiceNumber && item.invoiceNumber === invoice.invoiceNumber) ||
          (invoice.leaseId && item.leaseId === invoice.leaseId) ||
          (invoice.leaseNumber && item.leaseNumber === invoice.leaseNumber);
        const due = Number(item.pendingAmount) || 0;
        if (matchesLease && due > 0 && rem > 0) {
          const applied = Math.min(rem, due);
          rem = Math.round((rem - applied) * 100) / 100;
          const nextDue = Math.round((due - applied) * 100) / 100;
          const nextPaid = Math.round(((Number(item.paidAmount) || 0) + applied) * 100) / 100;
          if (item.leaseId || item.leaseNumber) {
            settledLeaseUpdates.set(item.leaseId || item.leaseNumber, { nextPaid, nextDue });
          }
          if (nextDue > 0) {
            nextPending.push({ ...item, paidAmount: nextPaid, pendingAmount: nextDue });
          }
        } else {
          nextPending.push(item);
        }
      }

      // Fallback FIFO if invoice had no leaseId/invoiceNumber match on pendingLeases
      if (rem > 0 && nextPending.length > 0 && !invoice.leaseId && !invoice.leaseNumber) {
        const fifoNext = [];
        for (const item of nextPending) {
          const due = Number(item.pendingAmount) || 0;
          if (due > 0 && rem > 0) {
            const applied = Math.min(rem, due);
            rem = Math.round((rem - applied) * 100) / 100;
            const nextDue = Math.round((due - applied) * 100) / 100;
            if (nextDue > 0) fifoNext.push({ ...item, pendingAmount: nextDue });
          } else {
            fifoNext.push(item);
          }
        }
        nextPending.length = 0;
        nextPending.push(...fifoNext);
      }

      drv.wallet.pendingLeases = nextPending;
      drv.wallet.pendingLeaseDues = Math.round(nextPending.reduce((s, it) => s + (Number(it.pendingAmount) || 0), 0) * 100) / 100;

      if (settledLeaseUpdates.size > 0 || (invoice.source === 'escrow-deposit' && invoice.status === 'Paid')) {
        const leasesData = readJson(LEASES_FILE, { leases: [] });
        let leaseChanged = false;
        (leasesData.leases || []).forEach((l) => {
          const upd = settledLeaseUpdates.get(l.id) || settledLeaseUpdates.get(l.leaseNumber);
          if (upd) {
            l.walletDeducted = upd.nextPaid;
            l.walletPending = upd.nextDue;
            l.walletChargeStatus = upd.nextDue <= 0 ? 'Paid from Wallet' : 'Pending Lease';
            leaseChanged = true;
          }
          if (invoice.source === 'escrow-deposit' && invoice.status === 'Paid' && ((invoice.leaseId && l.id === invoice.leaseId) || (invoice.leaseNumber && l.leaseNumber === invoice.leaseNumber))) {
            l.depositPaid = Number(l.securityDeposit || invoice.totalAmount || 0);
            l.depositPending = 0;
            l.depositStatus = 'Held in Escrow';
            if (l.agreementSigned) l.status = 'Active';
            if (drv.deal) {
              drv.deal.depositStatus = 'Held in Escrow';
              drv.deal.leaseStatus = l.status;
            }
            leaseChanged = true;
          }
        });
        if (leaseChanged) {
          recalculateLeaseSummary(leasesData);
          writeJson(LEASES_FILE, leasesData);
        }
      }
    } else if (invoice.source === 'escrow-deposit' && invoice.status === 'Paid') {
      const leasesData = readJson(LEASES_FILE, { leases: [] });
      let leaseChanged = false;
      (leasesData.leases || []).forEach((l) => {
        if ((invoice.leaseId && l.id === invoice.leaseId) || (invoice.leaseNumber && l.leaseNumber === invoice.leaseNumber)) {
          l.depositPaid = Number(l.securityDeposit || invoice.totalAmount || 0);
          l.depositPending = 0;
          l.depositStatus = 'Held in Escrow';
          if (l.agreementSigned) l.status = 'Active';
          if (drv.deal) {
            drv.deal.depositStatus = 'Held in Escrow';
            drv.deal.leaseStatus = l.status;
          }
          leaseChanged = true;
        }
      });
      if (leaseChanged) {
        recalculateLeaseSummary(leasesData);
        writeJson(LEASES_FILE, leasesData);
      }
    }

    const spendable = Number(drv.wallet.spendableBalance || 0);
    const threshold = Number(drv.wallet.lowBalanceThreshold || 500);
    if (drv.wallet.outstandingDues > 0 || spendable < 0) {
      drv.wallet.status = 'Breached';
    } else if (spendable <= threshold) {
      drv.wallet.status = 'Low Balance';
    } else {
      drv.wallet.status = 'Healthy';
    }

    writeJson(DRIVERS_FILE, driversData);
  } catch (err) {
    console.warn('Could not sync driver pending dues on invoice settlement:', err.message);
  }
}

function applyWalletSettlementForInvoice(driversData, invoice, { txType = 'Daily Lease Auto-Debit', txMethodLabel = '' } = {}) {
  const totalAmt = Number(invoice.totalAmount || 0);
  if (totalAmt <= 0 || !driversData || !Array.isArray(driversData.drivers)) {
    return { settled: false, driverModified: false };
  }

  const drvIdx = driversData.drivers.findIndex((d) => matchesDriverSafe(d, invoice));
  if (drvIdx === -1) {
    return { settled: false, driverModified: false };
  }

  const drv = driversData.drivers[drvIdx];
  drv.wallet = drv.wallet || {
    spendableBalance: 0,
    postedBalance: 0,
    activeHolds: 0,
    lowBalanceThreshold: 500,
    outstandingDues: 0,
    pendingLeaseDues: 0,
    pendingLeases: []
  };

  const avail = Number(drv.wallet.spendableBalance || 0);
  const invNumber = invoice.invoiceNumber || invoice.id;
  const dateStr = invoice.invoiceDate || getTodayDateOnly();
  const displayDate = formatDisplayDate(dateStr);

  if (avail >= totalAmt) {
    drv.wallet.spendableBalance = Math.round((avail - totalAmt) * 100) / 100;
    drv.wallet.postedBalance = Math.round(((Number(drv.wallet.postedBalance) || avail) - totalAmt) * 100) / 100;

    const txEntry = {
      id: `WTX-AUTO-${Date.now().toString().slice(-5)}`,
      date: `${displayDate}, Auto-Debit`,
      type: txType,
      amount: `-₹${totalAmt.toLocaleString('en-IN')}`,
      category: 'debit',
      method: txMethodLabel || `${invoice.vehicleRegistration || 'Fleet'} · ${invNumber}`,
      status: 'Settled'
    };

    if (Array.isArray(drv.wallet.transactionHistory)) {
      drv.wallet.transactionHistory.unshift(txEntry);
    }
    if (Array.isArray(drv.wallet.recentTransactions) || !Array.isArray(drv.wallet.transactionHistory)) {
      drv.wallet.recentTransactions = [txEntry, ...(drv.wallet.recentTransactions || [])];
    }

    invoice.amountPaid = totalAmt;
    invoice.balanceDue = 0;
    invoice.status = 'Paid';
    invoice.paymentMethod = 'Driver Spendable Wallet';
    invoice.paidDate = new Date().toISOString();

    const threshold = Number(drv.wallet.lowBalanceThreshold || 500);
    if (Number(drv.wallet.outstandingDues || 0) > 0 || drv.wallet.spendableBalance < 0) {
      drv.wallet.status = 'Breached';
    } else if (drv.wallet.spendableBalance <= threshold) {
      drv.wallet.status = 'Low Balance';
    } else {
      drv.wallet.status = 'Healthy';
    }

    return { settled: true, driverModified: true };
  }

  // Insufficient wallet balance: do NOT deduct, keep invoice Pending and track in pending dues
  drv.wallet.outstandingDues = Math.round((Number(drv.wallet.outstandingDues || 0) + totalAmt) * 100) / 100;
  drv.wallet.pendingLeaseDues = Math.round((Number(drv.wallet.pendingLeaseDues || 0) + totalAmt) * 100) / 100;
  drv.wallet.pendingLeases = Array.isArray(drv.wallet.pendingLeases) ? drv.wallet.pendingLeases : [];
  if (!drv.wallet.pendingLeases.some((p) => p.invoiceNumber === invNumber)) {
    drv.wallet.pendingLeases.push({
      leaseId: invoice.leaseId || null,
      leaseNumber: invoice.leaseNumber || null,
      invoiceNumber: invNumber,
      vehicleRegistration: invoice.vehicleRegistration || '',
      pendingAmount: totalAmt,
      date: dateStr
    });
  }
  drv.wallet.status = 'Breached';

  invoice.amountPaid = 0;
  invoice.balanceDue = totalAmt;
  invoice.status = 'Pending';
  invoice.paymentMethod = null;
  invoice.paidDate = null;

  return { settled: false, driverModified: true };
}

export function reconcileDailyLeaseInvoices() {
  const leasesData = readJson(LEASES_FILE, { summary: {}, leases: [] });
  const invoicesData = readJson(INVOICES_FILE, { summary: {}, invoices: [] });
  const driversData = readJson(DRIVERS_FILE, { drivers: [] });
  const todayStr = getTodayDateOnly();
  const todayCompletedTrips = getTripsForDate(todayStr);

  let createdCount = 0;
  let driversModified = false;

  for (const lease of (leasesData.leases || [])) {
    if (lease.status !== 'Active') continue;
    const startOnly = toDateOnly(lease.startDate) || todayStr;
    const endOnly = toDateOnly(lease.endDate);
    if (startOnly > todayStr) continue;
    if (endOnly && todayStr > endOnly) continue;

    const effectiveEnd = endOnly && endOnly < todayStr ? endOnly : todayStr;
    const isRevShare = String(lease.dealType || '').toLowerCase().includes('revenue');
    const matchedDriver = (driversData.drivers || []).find(d => matchesDriverSafe(d, lease));

    if (!isRevShare) {
      const rate = Number(lease.rateAmount || 0);
      if (rate <= 0) continue;

      const stepDays = String(lease.billingFrequency || '').toLowerCase().includes('weekly')
        ? 7
        : String(lease.billingFrequency || '').toLowerCase().includes('monthly')
        ? 30
        : 1;

      const backfillFloor = '2026-12-01';
      let cursor = startOnly < backfillFloor ? todayStr : startOnly;
      let guard = 0;

      while (cursor <= effectiveEnd && guard < 45) {
        guard++;
        const alreadyExists = (invoicesData.invoices || []).some(
          inv =>
            inv.source !== 'escrow-deposit' &&
            (inv.leaseId === lease.id || inv.leaseNumber === lease.leaseNumber) &&
            toDateOnly(inv.invoiceDate) === cursor
        );

        if (!alreadyExists) {
          const base = Math.round((rate / 1.05) * 100) / 100;
          const gst = Math.round((rate - base) * 100) / 100;
          const invNumber = `INV-26-${Date.now().toString().slice(-5)}${String(createdCount + 1).padStart(2, '0')}`;

          const newInv = {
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
            invoiceDate: cursor,
            dueDate: cursor,
            startDate: cursor,
            endDate: cursor,
            period: formatDisplayDate(cursor),
            baseAmount: base,
            gstPercent: 5,
            gstAmount: gst,
            totalAmount: rate,
            amountPaid: 0,
            balanceDue: rate,
            status: 'Pending',
            paymentMethod: null,
            paidDate: null,
            autoGenerated: true,
            notes: `Daily ${lease.billingFrequency || 'Daily'} lease invoice (${formatDisplayDate(cursor)}).`
          };

          const walletRes = applyWalletSettlementForInvoice(driversData, newInv, {
            txType: `Daily Lease Auto-Debit (${lease.leaseNumber})`,
            txMethodLabel: `${lease.vehicleRegistration} · ${invNumber}`
          });
          if (walletRes.driverModified) driversModified = true;

          invoicesData.invoices.unshift(newInv);
          lease.lastInvoiceId = invNumber;
          createdCount++;
        }

        cursor = addDaysToDateOnly(cursor, stepDays);
      }
    } else {
      const driverSharePct = Number(lease.driverSharePercent || 75);
      const sikharSharePct = Number(lease.sikharSharePercent || 25);
      const rSummary = computeRapidoSummaryForDriver(
        todayCompletedTrips,
        lease.driverPhone || lease.customerPhone,
        lease.vehicleRegistration,
        driverSharePct,
        sikharSharePct,
        lease.revenueSlabs || null
      );
      if (rSummary.tripCount > 0 && rSummary.sikharShare > 0) {
        const alreadyExists = (invoicesData.invoices || []).some(
          inv =>
            inv.source !== 'escrow-deposit' &&
            ((inv.leaseId === lease.id || inv.leaseNumber === lease.leaseNumber) ||
              (normalizePhone10(inv.driverPhone) && normalizePhone10(inv.driverPhone) === normalizePhone10(lease.driverPhone || lease.customerPhone))) &&
            toDateOnly(inv.invoiceDate) === todayStr
        );
        if (!alreadyExists) {
          const totalAmt = rSummary.sikharShare;
          const base = Math.round((totalAmt / 1.05) * 100) / 100;
          const gst = Math.round((totalAmt - base) * 100) / 100;
          const invNumber = `INV-26-${Date.now().toString().slice(-5)}${String(createdCount + 1).padStart(2, '0')}`;
          const effDriverPct = rSummary.driverSharePercent;
          const effSikharPct = rSummary.sikharSharePercent;

          const revInv = {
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
            invoiceDate: todayStr,
            dueDate: todayStr,
            startDate: todayStr,
            endDate: todayStr,
            period: formatDisplayDate(todayStr),
            baseAmount: base,
            gstPercent: 5,
            gstAmount: gst,
            totalAmount: totalAmt,
            amountPaid: 0,
            balanceDue: totalAmt,
            status: 'Pending',
            paymentMethod: null,
            paidDate: null,
            autoGenerated: true,
            source: 'rapido-sharing',
            rapidoMeta: {
              date: todayStr,
              tripCount: rSummary.tripCount,
              grossEarnings: rSummary.grossEarnings,
              netEarnings: rSummary.netEarnings,
              driverShare: rSummary.driverShare,
              sikharShare: rSummary.sikharShare,
              driverSharePercent: effDriverPct,
              sikharSharePercent: effSikharPct,
              appliedSlab: rSummary.appliedSlab
            },
            notes: `Rapido Revenue Share (${effDriverPct}% Driver / ${effSikharPct}% Sikhar${rSummary.appliedSlab ? ` · Slab ${rSummary.appliedSlab.label}` : ''} on ${rSummary.tripCount} trips).`
          };

          const walletRes = applyWalletSettlementForInvoice(driversData, revInv, {
            txType: 'Rapido Share Auto-Debit',
            txMethodLabel: `Rapido Invoice ${invNumber} (${effDriverPct}/${effSikharPct})`
          });
          if (walletRes.driverModified) driversModified = true;

          invoicesData.invoices.unshift(revInv);
          lease.lastInvoiceId = invNumber;
          createdCount++;
        }
      }
    }
  }

  if (createdCount > 0) {
    recalculateInvoiceSummaries(invoicesData);
    writeJson(INVOICES_FILE, invoicesData);
    writeJson(LEASES_FILE, leasesData);
    if (driversModified) writeJson(DRIVERS_FILE, driversData);
    persistOperationalDomains(['invoices', 'leases', 'drivers']).catch((err) => {
      console.warn('Could not persist daily generated invoices to DB:', err?.message || err);
    });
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

  const otherActiveDriverLease = (allLeases || []).some(l =>
    l.id !== lease.id &&
    l.status === 'Active' &&
    (
      (lease.driverId && l.driverId === lease.driverId) ||
      (lease.driverName && l.driverName?.toLowerCase() === lease.driverName.toLowerCase()) ||
      (lease.customerPhone && l.customerPhone === lease.customerPhone)
    )
  );

  const matchedDriver = lease.driverId
    ? (driversData.drivers || []).find(d => d.id === lease.driverId)
    : (driversData.drivers || []).find(
        d =>
          (lease.driverName && d.name?.toLowerCase() === lease.driverName.toLowerCase()) ||
          (lease.customerPhone && d.phone === lease.customerPhone)
      );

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
        matchedVehicle.status = 'Ready to Deploy';
        matchedVehicle.driver = 'Unassigned';
        if ('assignedDriver' in matchedVehicle) matchedVehicle.assignedDriver = null;
        if ('currentDriver' in matchedVehicle) matchedVehicle.currentDriver = null;
      }
    }
  }
}

export function reconcileExpiredLeases() {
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
  persistOperationalDomains(['leases', 'drivers', 'fleet']).catch((err) => {
    console.warn('Could not persist expired lease reconciliation to DB:', err?.message || err);
  });

  return { updatedCount: expiredNow.length };
}

function syncDriverFromLease(lease) {
  if (!lease?.driverId) return;
  const driversData = readJson(DRIVERS_FILE, { drivers: [] });
  const driver = (driversData.drivers || []).find(d => d.id === lease.driverId);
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

  res.json({
    success: true,
    data: {
      summary: data.summary,
      leases: list,
      totalCount: (data.leases || []).length,
      filteredCount: list.length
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
  const orderId = `ORD-26-${Date.now().toString().slice(-6)}`;
  const leaseNumber = `LSE-2026-${(data.leases.length + 1).toString().padStart(4, '0')}`;

  const isRevShare = dealType.toLowerCase().includes('revenue');
  const numericRate = isRevShare ? 0 : (Number(rateAmount) || 0);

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

  const newLease = {
    id: orderId,
    leaseNumber,
    customerName: customerName.trim(),
    customerPhone: customerPhone.trim(),
    customerId: `CUST-26-${Date.now().toString().slice(-5)}`,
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
    rateAmount: numericRate,
    rateDisplay: isRevShare
      ? (sanitizedSlabs.length > 0
          ? `${sanitizedSlabs.length} Daily Earning Slabs`
          : `Driver ${driverSharePercent}% · Sikhar ${sikharSharePercent}%`)
      : `₹${Number(rateAmount || 1000).toLocaleString('en-IN')} / ${billingFrequency.toLowerCase()}`,
    taxPercent: Number(taxPercent) || 0,
    driverSharePercent: isRevShare ? Number(driverSharePercent) || 0 : null,
    sikharSharePercent: isRevShare ? Number(sikharSharePercent) || 0 : null,
    revenueSlabs: sanitizedSlabs,
    rapidoDriverId: isRevShare ? (rapidoDriverId || null) : null,
    securityDeposit: numDeposit,
    depositStatus: depStatus,
    depositPaid: paidAmt,
    depositPending: pendAmt,
    depositReceipt: isConfirmed ? (depositReceiptRef || `UTR-ESC-${Date.now().toString().slice(-4)}`) : null,
    agreementVersion: agreementSigned === true ? 'v1.0 (Executed)' : null,
    agreementSigned: agreementSigned === true,
    signedDate: agreementSigned === true ? new Date().toISOString() : null,
    startDate: normalizedStartDate,
    endDate: normalizedEndDate,
    status: autoActivate && agreementSigned === true && isConfirmed ? 'Active' : 'Pending Activation',
    invoiceSchedule: isRevShare ? 'Rapido API Settlement Feed Sync' : `${billingFrequency} Debit on Billing Date`,
    lastInvoiceId: null,
    walletChargeApplied: false,
    walletChargeStatus: isRevShare ? 'Revenue Share' : 'Not Charged',
    walletDeducted: 0,
    walletPending: 0,
    notes: isRevShare ? 'Rapido revenue share agreement.' : 'Fixed commercial fleet lease agreement.'
  };

  // Sync with Drivers & automatically deduct lease cost from Driver Wallet (or record Pending Lease)
  const driversData = readJson(DRIVERS_FILE, { drivers: [] });
  const matchedDriver = newLease.driverId
    ? (driversData.drivers || []).find(d => d.id === newLease.driverId)
    : (driversData.drivers || []).find(
        d =>
          (newLease.driverName && d.name?.toLowerCase() === newLease.driverName.toLowerCase()) ||
          (newLease.customerPhone && d.phone === newLease.customerPhone)
      );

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

    if (newLease.vehicleRegistration) {
      matchedDriver.vehicle = {
        registration: newLease.vehicleRegistration,
        model: newLease.vehicleModel,
        type: newLease.vehicleType,
        status: 'Assigned 1:1'
      };
      matchedDriver.status = 'On Duty';
    }

    // Automatic Wallet Cost Deduction for Fixed Lease
    if (!isRevShare && numericRate > 0) {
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

      if (availableSpendable >= numericRate) {
        const nextSpendable = Math.round((availableSpendable - numericRate) * 100) / 100;
        const nextPosted = Math.round((currentPosted - numericRate) * 100) / 100;
        matchedDriver.wallet.spendableBalance = nextSpendable;
        matchedDriver.wallet.postedBalance = nextPosted;
        if (Number(matchedDriver.wallet.outstandingDues || 0) > 0) {
          matchedDriver.wallet.status = 'Pending Lease';
        } else if (nextSpendable > 500) {
          matchedDriver.wallet.status = 'Healthy';
        } else if (nextSpendable > 0) {
          matchedDriver.wallet.status = 'Low Balance';
        } else {
          matchedDriver.wallet.status = 'Zero Balance';
        }

        const paidTxn = {
          id: `WTX-LSE-${Date.now().toString().slice(-4)}`,
          date: dateStr,
          type: `Lease Rental Auto-Debit (${newLease.leaseNumber})`,
          amount: `-₹${numericRate.toLocaleString('en-IN')}.00`,
          method: `${newLease.vehicleRegistration} · Deducted from Wallet`,
          status: 'Settled'
        };
        matchedDriver.wallet.recentTransactions = [
          paidTxn,
          ...(matchedDriver.wallet.recentTransactions || [])
        ];
        matchedDriver.wallet.lastTopup = `${dateStr} · Lease Paid (-₹${numericRate.toLocaleString('en-IN')})`;

        newLease.walletChargeApplied = true;
        newLease.walletChargeStatus = 'Paid from Wallet';
        newLease.walletDeducted = numericRate;
        newLease.walletPending = 0;
      } else {
        // Insufficient wallet balance: do NOT deduct from wallet; record full amount in pending dues
        const deductedNow = 0;
        const shortfall = numericRate;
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
            status: 'Pending Lease',
            createdAt: new Date().toISOString()
          },
          ...(matchedDriver.wallet.pendingLeases || [])
        ];
        matchedDriver.wallet.lastTopup = `Pending Lease: ₹${shortfall.toLocaleString('en-IN')} Due (${newLease.leaseNumber})`;

        newLease.walletChargeApplied = false;
        newLease.walletChargeStatus = 'Pending Lease';
        newLease.walletDeducted = 0;
        newLease.walletPending = shortfall;
      }
    }

    writeJson(DRIVERS_FILE, driversData);
  }

  data.leases.unshift(newLease);
  recalculateLeaseSummary(data);

  writeJson(LEASES_FILE, data);

  // Update Fleet vehicle status to On Road
  const fleetData = readJson(FLEET_FILE, { vehicles: [] });
  const matchedVehicle = (fleetData.vehicles || []).find(v => v.registration === newLease.vehicleRegistration);
  if (matchedVehicle) {
    matchedVehicle.status = 'On Road';
    matchedVehicle.driver = newLease.driverName || newLease.customerName;
    writeJson(FLEET_FILE, fleetData);
  }

  // Generate initial invoice synced with wallet deduction status
  if (!isRevShare) {
    const invoicesData = readJson(INVOICES_FILE, { summary: {}, invoices: [] });
    const invId = `INV-26-${Date.now().toString().slice(-6)}`;
    const base = Math.round((newLease.rateAmount / 1.05) * 100) / 100;
    const gst = Math.round((newLease.rateAmount - base) * 100) / 100;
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
      gstPercent: 5,
      gstAmount: gst,
      totalAmount: newLease.rateAmount,
      amountPaid: paidFromWallet,
      balanceDue: remainingDue,
      status: invStatus,
      paymentMethod: paidFromWallet > 0 ? 'Driver Spendable Wallet' : null,
      paidDate: invStatus === 'Paid' ? new Date().toISOString() : null,
      notes: `Opening ${newLease.billingFrequency} rental invoice (${newLease.walletChargeStatus}).`
    };

    invoicesData.invoices.unshift(initialInvoice);
    recalculateInvoiceSummaries(invoicesData);
    writeJson(INVOICES_FILE, invoicesData);

    newLease.lastInvoiceId = invId;
    writeJson(LEASES_FILE, data);
  }

  // Generate Escrow Security Deposit Invoice & auto-cut remaining escrow from wallet if pending
  if (numDeposit > 0) {
    const invoicesData = readJson(INVOICES_FILE, { summary: {}, invoices: [] });
    const escrowInvId = `INV-26-${(Date.now() + 17).toString().slice(-6)}`;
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
      paymentMethod: pendAmt <= 0 ? 'Escrow Security Deposit' : (paidAmt > 0 ? 'Partial Escrow Deposit' : null),
      paidDate: pendAmt <= 0 ? new Date().toISOString() : null,
      autoGenerated: true,
      source: 'escrow-deposit',
      notes: `Security Deposit / Escrow Invoice for ${newLease.leaseNumber}.`
    };

    if (pendAmt > 0) {
      const escrowWalletTemp = {
        ...escrowInvoice,
        totalAmount: pendAmt
      };
      const escrowRes = applyWalletSettlementForInvoice(driversData, escrowWalletTemp, {
        txType: `Escrow Deposit Auto-Debit (${newLease.leaseNumber})`,
        txMethodLabel: `${newLease.vehicleRegistration} · Escrow ${escrowInvId}`
      });
      if (escrowRes.driverModified) {
        if (escrowRes.settled) {
          escrowInvoice.amountPaid = numDeposit;
          escrowInvoice.balanceDue = 0;
          escrowInvoice.status = 'Paid';
          escrowInvoice.paymentMethod = paidAmt > 0 ? 'Escrow + Driver Wallet' : 'Driver Spendable Wallet';
          escrowInvoice.paidDate = new Date().toISOString();
          newLease.depositPaid = numDeposit;
          newLease.depositPending = 0;
          newLease.depositStatus = 'Held in Escrow';
          if (matchedDriver?.deal) {
            matchedDriver.deal.depositStatus = 'Held in Escrow';
          }
          if (newLease.agreementSigned) {
            newLease.status = 'Active';
            if (matchedDriver?.deal) matchedDriver.deal.leaseStatus = 'Active';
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

// POST /api/rentals/leases/:id/deposit - Confirm Escrow Deposit (PDF Step 05)
router.post('/leases/:id/deposit', (req, res) => {
  const { id } = req.params;
  const { amount, reference = `DEP-${Date.now().toString().slice(-6)}` } = req.body;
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

  if (data.summary) {
    data.summary.totalEscrowDeposits = data.leases.filter(l => l.depositStatus === 'Held in Escrow').reduce((sum, l) => sum + (Number(l.depositPaid || l.securityDeposit) || 0), 0);
    data.summary.pendingEscrowDeposits = data.leases.filter(l => l.depositStatus === 'Pending').reduce((sum, l) => sum + (Number(l.depositPending || l.securityDeposit) || 0), 0);
  }
  writeJson(LEASES_FILE, data);
  syncDriverFromLease(data.leases[index]);

  res.json({
    success: true,
    message: `Security deposit of ₹${depositAmount.toLocaleString('en-IN')} confirmed and locked in escrow.`,
    data: data.leases[index]
  });
});

// POST /api/rentals/leases/:id/activate - Final Activation Gate (PDF Step 06)
router.post('/leases/:id/activate', (req, res) => {
  const { id } = req.params;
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

  reconcileExpiredLeases();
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
  recalculateLeaseSummary(data);
  writeJson(LEASES_FILE, data);
  syncDriverFromLease(lease);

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
  const invs = invoicesData.invoices || [];
  invoicesData.summary = invoicesData.summary || {};
  invoicesData.summary.totalInvoices = invs.length;
  invoicesData.summary.totalBilled = Math.round(invs.reduce((sum, i) => sum + (Number(i.totalAmount) || 0), 0) * 100) / 100;
  invoicesData.summary.totalCollected = Math.round(invs.reduce((sum, i) => sum + (Number(i.amountPaid) || 0), 0) * 100) / 100;
  invoicesData.summary.totalPending = Math.round(invs.reduce((sum, i) => {
    if (i.status === 'Waived') return sum;
    const due = Number(i.balanceDue !== undefined ? i.balanceDue : (i.totalAmount - (i.amountPaid || 0)));
    return sum + Math.max(0, due);
  }, 0) * 100) / 100;
  invoicesData.summary.paidCount = invs.filter(i => i.status === 'Paid').length;
  invoicesData.summary.overdueCount = invs.filter(i => i.status !== 'Paid' && i.status !== 'Waived').length;
  invoicesData.summary.partialCount = invs.filter(i => i.status === 'Partially Paid' || (i.amountPaid > 0 && i.balanceDue > 0)).length;
}

// GET /api/rentals/invoices - List invoices with filters
router.get('/invoices', (req, res) => {
  reconcileDailyLeaseInvoices();
  const { status, search, driverId, driverPhone } = req.query;
  const data = readJson(INVOICES_FILE, { summary: {}, invoices: [] });
  const leasesData = readJson(LEASES_FILE, { leases: [] });
  const leaseMap = new Map();
  (leasesData.leases || []).forEach(l => {
    if (l.id) leaseMap.set(l.id, l);
    if (l.leaseNumber) leaseMap.set(l.leaseNumber, l);
  });

  let list = (data.invoices || []).map(inv => {
    const linkedLease = leaseMap.get(inv.leaseId) || leaseMap.get(inv.leaseNumber);
    return {
      ...inv,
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
      summary: data.summary,
      invoices: list,
      totalCount: (data.invoices || []).length,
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
    vehicleModel = 'Maruti WagonR Tour H3',
    leaseId = null,
    leaseNumber = null,
    amount = 1000,
    startDate,
    dueDate,
    endDate,
    notes = 'Daily lease rental fee'
  } = req.body;

  if (!customerName || !amount) {
    return res.status(400).json({ success: false, message: 'Customer name and amount are required.' });
  }

  const data = readJson(INVOICES_FILE, { summary: {}, invoices: [] });
  const invNumber = `INV-26-${Date.now().toString().slice(-6)}`;
  const totalAmt = Number(amount) || 1000;
  const base = Math.round((totalAmt / 1.05) * 100) / 100;
  const gst = Math.round((totalAmt - base) * 100) / 100;

  const newInvoice = {
    id: invNumber,
    invoiceNumber: invNumber,
    customerName: customerName.trim(),
    customerId: `CUST-26-${Date.now().toString().slice(-5)}`,
    driverId: driverId || 'drv-01',
    driverName: (driverName || customerName).trim(),
    driverPhone: driverPhone || '+91 98112 34567',
    vehicleRegistration: (vehicleRegistration || 'HR26DK8821').trim().toUpperCase(),
    vehicleModel,
    leaseId: leaseId || null,
    leaseNumber: leaseNumber || null,
    invoiceDate: startDate || new Date().toISOString().split('T')[0],
    dueDate: dueDate || endDate || new Date().toISOString().split('T')[0],
    startDate: startDate || new Date().toISOString().split('T')[0],
    endDate: endDate || dueDate || new Date().toISOString().split('T')[0],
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

  const currentDue = Number(invoice.balanceDue !== undefined ? invoice.balanceDue : (invoice.totalAmount - (invoice.amountPaid || 0)));

  // Load Driver Wallet to check and deduct spendable balance
  const driversData = readJson(DRIVERS_FILE, { drivers: [] });
  const driverIndex = (driversData.drivers || []).findIndex(d =>
    d.id === invoice.driverId ||
    d.name.toLowerCase() === invoice.driverName.toLowerCase() ||
    d.phone === invoice.driverPhone
  );

  const driver = driverIndex !== -1 ? driversData.drivers[driverIndex] : null;
  const spendable = driver?.wallet?.spendableBalance || 0;

  if (spendable <= 0) {
    return res.status(400).json({
      success: false,
      message: `Driver spendable wallet has ₹0. Please top up the wallet or collect payment via UPI/Cash.`
    });
  }

  const requestedAmount = amount !== undefined && amount !== null && amount !== '' ? Number(amount) : null;
  const deductAmount = (requestedAmount !== null && !isNaN(requestedAmount) && requestedAmount > 0)
    ? Math.min(requestedAmount, currentDue)
    : Math.min(spendable, currentDue);

  if (spendable < deductAmount) {
    return res.status(400).json({
      success: false,
      message: `Insufficient spendable wallet funds. Driver has ₹${spendable.toLocaleString('en-IN')}, but required amount is ₹${deductAmount.toLocaleString('en-IN')}.`
    });
  }

  // Deduct from driver wallet
  const dateStr = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) + ', ' + new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  const txnId = `WTX-INV-${Date.now().toString().slice(-4)}`;
  const receiptNumber = `RCP-${Date.now().toString().slice(-6)}`;
  const isFull = deductAmount >= currentDue;

  driver.wallet.spendableBalance = Math.max(0, driver.wallet.spendableBalance - deductAmount);
  driver.wallet.postedBalance = Math.max(0, driver.wallet.postedBalance - deductAmount);
  driver.wallet.outstandingDues = Math.max(0, (driver.wallet.outstandingDues || 0) - deductAmount);
  if (driver.wallet.spendableBalance <= 500 && driver.wallet.spendableBalance > 0) {
    driver.wallet.status = 'Low Balance';
  }

  const debitTxn = {
    id: txnId,
    date: dateStr,
    type: 'Invoice Auto-Debit',
    amount: `-₹${deductAmount.toLocaleString('en-IN')}.00`,
    method: `${isFull ? 'Full Settlement' : 'Partial Payment'}: ${invoice.invoiceNumber} [${invoice.vehicleRegistration}]`,
    status: 'Settled'
  };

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
  const { paymentMethod = 'UPI', reference = `UPI-${Date.now().toString().slice(-6)}`, amount } = req.body;

  const invoicesData = readJson(INVOICES_FILE, { summary: {}, invoices: [] });
  const index = (invoicesData.invoices || []).findIndex(i => i.id === id || i.invoiceNumber === id);
  if (index === -1) {
    return res.status(404).json({ success: false, message: 'Invoice not found.' });
  }

  const invoice = invoicesData.invoices[index];
  if (invoice.status === 'Paid' && (invoice.balanceDue === 0 || invoice.balanceDue === undefined)) {
    return res.status(400).json({ success: false, message: 'Invoice is already fully paid.' });
  }

  const currentDue = Number(invoice.balanceDue !== undefined ? invoice.balanceDue : (invoice.totalAmount - (invoice.amountPaid || 0)));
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

  const receiptNumber = `RCP-${Date.now().toString().slice(-6)}`;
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
  const { reason = 'Service waiver / administrative adjustment' } = req.body;

  const invoicesData = readJson(INVOICES_FILE, { summary: {}, invoices: [] });
  const index = (invoicesData.invoices || []).findIndex(i => i.id === id || i.invoiceNumber === id);
  if (index === -1) {
    return res.status(404).json({ success: false, message: 'Invoice not found.' });
  }

  const invoice = invoicesData.invoices[index];
  const creditNoteId = `CN-26-${Date.now().toString().slice(-6)}`;

  const prevBalanceDue = Number(invoice.balanceDue !== undefined ? invoice.balanceDue : (invoice.totalAmount - (invoice.amountPaid || 0))) || 0;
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

  const currentDue = Number(invoice.balanceDue !== undefined ? invoice.balanceDue : (invoice.totalAmount - (invoice.amountPaid || 0)));
  const reqAmt = amount !== undefined && amount !== null && amount !== '' ? Number(amount) : currentDue;
  const payAmount = Math.min(currentDue, Math.max(0, Math.round((reqAmt || currentDue) * 100) / 100));
  if (payAmount <= 0) {
    return res.status(400).json({ success: false, message: 'Payment amount must be greater than ₹0.' });
  }

  const payRef = razorpayPaymentId || `pay_RZP_DEMO_${Date.now().toString().slice(-8)}`;
  const receiptNumber = `RCP-RZP-${Date.now().toString().slice(-6)}`;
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
          amount: `₹${payAmount.toLocaleString('en-IN')}.00`,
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
  const leasesData = readJson(LEASES_FILE, { leases: [] });
  const driversData = readJson(DRIVERS_FILE, { drivers: [] });
  const invoicesData = readJson(INVOICES_FILE, { invoices: [] });

  const entriesMap = new Map();

  for (const lease of (leasesData.leases || [])) {
    if (!String(lease.dealType || '').toLowerCase().includes('revenue')) continue;
    const p10 = normalizePhone10(lease.driverPhone || lease.customerPhone);
    const key = p10 || lease.driverId || lease.vehicleRegistration || lease.id;
    const dPct = Number(lease.driverSharePercent || 75);
    const sPct = Number(lease.sikharSharePercent || 25);
    const stats = computeRapidoSummaryForDriver(completedTrips, p10, lease.vehicleRegistration, dPct, sPct, lease.revenueSlabs || null);
    const existingInvoice = (invoicesData.invoices || []).find(
      inv =>
        toDateOnly(inv.invoiceDate) === selectedDate &&
        (inv.leaseId === lease.id ||
          inv.leaseNumber === lease.leaseNumber ||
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
      driverSharePercent: dPct,
      sikharSharePercent: sPct,
      ...stats,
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
    const p10 = normalizePhone10(t.driverPhone);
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
    const stats = computeRapidoSummaryForDriver(list, p10, sample.vehicleNumber || sample.vehicle, 75, 25);
    const existingInvoice = (invoicesData.invoices || []).find(
      inv =>
        toDateOnly(inv.invoiceDate) === selectedDate &&
        ((p10 && normalizePhone10(inv.driverPhone || inv.customerPhone) === p10) ||
          (sample.vehicleNumber && String(inv.vehicleRegistration || '').toUpperCase() === String(sample.vehicleNumber).toUpperCase()))
    );

    entriesMap.set(key, {
      key,
      driverId: matchedDriver?.id || null,
      driverName: matchedDriver?.name || sample.driver || `Captain (${sample.driverPhone || key})`,
      driverPhone: matchedDriver?.phone || sample.driverPhone || '—',
      vehicleRegistration: sample.vehicleNumber || sample.vehicle || '—',
      vehicleModel: sample.vehicleModel || 'Partner Fleet Vehicle',
      leaseId: null,
      leaseNumber: null,
      leaseStatus: 'Rapido Feed',
      driverSharePercent: 75,
      sikharSharePercent: 25,
      ...stats,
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
      return acc;
    },
    { driversCount: 0, totalTrips: 0, totalGross: 0, totalDriverShare: 0, totalSikharShare: 0 }
  );
  totals.totalGross = Math.round(totals.totalGross * 100) / 100;
  totals.totalDriverShare = Math.round(totals.totalDriverShare * 100) / 100;
  totals.totalSikharShare = Math.round(totals.totalSikharShare * 100) / 100;

  res.json({
    success: true,
    data: {
      date: selectedDate,
      totals,
      drivers: rows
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
    leaseId = null,
    leaseNumber = null,
    grossEarnings = 0,
    driverShare = 0,
    sikharShare = 0,
    tripCount = 0
  } = req.body || {};

  const billDate = toDateOnly(date) || getTodayDateOnly();
  const amount = Math.round((Number(sikharShare) || 0) * 100) / 100;
  if (!driverName || amount <= 0) {
    return res.status(400).json({ success: false, message: 'Driver name and Sikhar share amount (> ₹0) are required to generate invoice.' });
  }

  const invoicesData = readJson(INVOICES_FILE, { summary: {}, invoices: [] });
  const p10 = normalizePhone10(driverPhone);
  const existing = (invoicesData.invoices || []).find(
    inv =>
      toDateOnly(inv.invoiceDate) === billDate &&
      inv.source === 'rapido-sharing' &&
      ((leaseId && inv.leaseId === leaseId) ||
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

  const invNumber = `INV-26-${Date.now().toString().slice(-6)}`;
  const base = Math.round((amount / 1.05) * 100) / 100;
  const gst = Math.round((amount - base) * 100) / 100;

  const newInvoice = {
    id: invNumber,
    invoiceNumber: invNumber,
    leaseId: leaseId || null,
    leaseNumber: leaseNumber || null,
    customerName: driverName,
    customerId: `CUST-26-${Date.now().toString().slice(-5)}`,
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
    baseAmount: base,
    gstPercent: 5,
    gstAmount: gst,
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
      grossEarnings: Number(grossEarnings) || 0,
      driverShare: Number(driverShare) || 0,
      sikharShare: amount
    },
    notes: `Rapido Revenue Share (${Number(tripCount) || 0} trips · Gross ₹${Number(grossEarnings || 0).toLocaleString('en-IN')}).`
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

// GET /api/rentals/driver-summary - Consolidated Lease + Today/Total Rapido + Today Invoices for Driver Module
router.get('/driver-summary', (req, res) => {
  reconcileExpiredLeases();
  reconcileDailyLeaseInvoices();
  const { driverId = '', driverPhone = '', driverName = '' } = req.query;
  const todayStr = getTodayDateOnly();

  const leasesData = readJson(LEASES_FILE, { leases: [] });
  const invoicesData = readJson(INVOICES_FILE, { invoices: [] });
  const tripsJson = readJson(TRIPS_FILE, { trips: [] });
  const rawTrips = Array.isArray(tripsJson) ? tripsJson : (tripsJson.trips || []);

  const targetDriver = { id: driverId, phone: driverPhone, name: driverName };
  const driverLeases = (leasesData.leases || []).filter(l => matchesDriverSafe(targetDriver, l));
  const activeLease = driverLeases.find(l => l.status === 'Active') || driverLeases[0] || null;

  const driverInvoices = (invoicesData.invoices || []).filter(i => matchesDriverSafe(targetDriver, i));
  const todayInvoices = driverInvoices.filter(i => toDateOnly(i.invoiceDate) === todayStr);

  const vReg = activeLease?.vehicleRegistration || '';
  const dPct = Number(activeLease?.driverSharePercent || 75);
  const sPct = Number(activeLease?.sikharSharePercent || 25);

  const completedAll = rawTrips.filter(isCompletedTrip);
  const completedToday = completedAll.filter(t => toDateOnly(t.createdAt || t.updatedAt || t.invoiceDate || t.startTime || t.endTime) === todayStr);

  const todayRapido = computeRapidoSummaryForDriver(completedToday, driverPhone, vReg, dPct, sPct, activeLease?.revenueSlabs || null);
  const totalRapido = computeRapidoSummaryForDriver(completedAll, driverPhone, vReg, dPct, sPct);

  res.json({
    success: true,
    data: {
      todayDate: todayStr,
      activeLease,
      leases: driverLeases,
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
  drv.wallet.postedBalance = Math.round(((Number(drv.wallet.postedBalance) || avail) - pendingAmt) * 100) / 100;

  const dateTimeStr = `${formatDisplayDate(getTodayDateOnly())}, Escrow Payout`;
  const txEntry = {
    id: `WTX-ESC-${Date.now().toString().slice(-5)}`,
    date: dateTimeStr,
    type: `Escrow Deposit Payout (${lease.leaseNumber})`,
    amount: `-₹${pendingAmt.toLocaleString('en-IN')}`,
    category: 'debit',
    method: `${lease.vehicleRegistration} · Escrow Settled`,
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
  lease.depositReceipt = lease.depositReceipt || `WLT-ESC-${Date.now().toString().slice(-4)}`;
  if (lease.agreementSigned) {
    lease.status = 'Active';
  }
  if (drv.deal) {
    drv.deal.depositStatus = 'Held in Escrow';
    drv.deal.leaseStatus = lease.status;
  }

  // Settle matching escrow invoice if present and clear pending dues
  const escrowInv = (invoicesData.invoices || []).find(
    inv => inv.source === 'escrow-deposit' && (inv.leaseId === lease.id || inv.leaseNumber === lease.leaseNumber) && inv.status !== 'Paid'
  );
  if (escrowInv) {
    escrowInv.amountPaid = Number(escrowInv.totalAmount || pendingAmt);
    escrowInv.balanceDue = 0;
    escrowInv.status = 'Paid';
    escrowInv.paymentMethod = 'Driver Spendable Wallet';
    escrowInv.paidDate = new Date().toISOString();
    recalculateInvoiceSummaries(invoicesData);
    writeJson(INVOICES_FILE, invoicesData);
    clearDriverPendingFromInvoice(escrowInv);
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

  res.json({
    success: true,
    message: `Remaining escrow ₹${pendingAmt.toLocaleString('en-IN')} paid from ${drv.name}'s wallet for ${lease.leaseNumber}.`,
    data: lease
  });
});

export default router;
