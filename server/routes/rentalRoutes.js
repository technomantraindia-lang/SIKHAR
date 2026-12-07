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

function toDateOnly(value) {
  if (!value) return '';
  const str = String(value).trim();
  const isoMatch = str.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) return isoMatch[1];
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return '';
  const y = parsed.getFullYear();
  const m = String(parsed.getMonth() + 1).padStart(2, '0');
  const d = String(parsed.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getTodayDateOnly() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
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

  const data = readJson(LEASES_FILE, { summary: {}, leases: [] });
  const orderId = `ORD-26-${Date.now().toString().slice(-6)}`;
  const leaseNumber = `LSE-2026-${(data.leases.length + 1).toString().padStart(4, '0')}`;

  const isRevShare = dealType.toLowerCase().includes('revenue');
  const numericRate = isRevShare ? 0 : (Number(rateAmount) || 0);

  const isConfirmed = isDepositConfirmed === true;
  const depStatus = isConfirmed ? 'Held in Escrow' : 'Pending';
  const numDeposit = Number(securityDeposit) || 0;
  const paidAmt = isConfirmed ? numDeposit : (Number(depositPaid) || 0);
  const pendAmt = isConfirmed ? 0 : (depositPending !== undefined ? Number(depositPending) : numDeposit);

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
    rateDisplay: isRevShare ? `Driver ${driverSharePercent}% · Sikhar ${sikharSharePercent}%` : `₹${Number(rateAmount || 1000).toLocaleString('en-IN')} / ${billingFrequency.toLowerCase()}`,
    taxPercent: Number(taxPercent) || 0,
    driverSharePercent: isRevShare ? Number(driverSharePercent) || 0 : null,
    sikharSharePercent: isRevShare ? Number(sikharSharePercent) || 0 : null,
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
        const deductedNow = availableSpendable;
        const shortfall = Math.round((numericRate - deductedNow) * 100) / 100;
        matchedDriver.wallet.spendableBalance = 0;
        matchedDriver.wallet.postedBalance = Math.round((currentPosted - numericRate) * 100) / 100;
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

        const newTxns = [];
        if (deductedNow > 0) {
          newTxns.push({
            id: `WTX-LSEP-${Date.now().toString().slice(-4)}`,
            date: dateStr,
            type: `Partial Lease Debit (${newLease.leaseNumber})`,
            amount: `-₹${deductedNow.toLocaleString('en-IN')}.00`,
            method: `${newLease.vehicleRegistration} · Partial Wallet Balance`,
            status: 'Partial Debit'
          });
        }
        newTxns.push({
          id: `WTX-PLSE-${Date.now().toString().slice(-4)}`,
          date: dateStr,
          type: `Pending Lease (${newLease.leaseNumber})`,
          amount: `-₹${shortfall.toLocaleString('en-IN')}.00`,
          method: `${newLease.vehicleRegistration} · Insufficient Wallet Balance`,
          status: 'Pending Lease'
        });

        matchedDriver.wallet.recentTransactions = [
          ...newTxns,
          ...(matchedDriver.wallet.recentTransactions || [])
        ];
        matchedDriver.wallet.lastTopup = `Pending Lease: ₹${shortfall.toLocaleString('en-IN')} Due (${newLease.leaseNumber})`;

        newLease.walletChargeApplied = true;
        newLease.walletChargeStatus = 'Pending Lease';
        newLease.walletDeducted = deductedNow;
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
    const cleanId = (driverId || '').trim().toLowerCase();
    const cleanPhone = (driverPhone || '').replace(/\D/g, '').slice(-10);
    list = list.filter(i => {
      const matchId = cleanId && (
        (i.driverId && i.driverId.toLowerCase() === cleanId) ||
        (i.customerId && i.customerId.toLowerCase() === cleanId)
      );
      const matchPhone = cleanPhone && (
        (i.driverPhone && i.driverPhone.replace(/\D/g, '').includes(cleanPhone)) ||
        (i.customerPhone && i.customerPhone.replace(/\D/g, '').includes(cleanPhone))
      );
      return matchId || matchPhone;
    });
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

  data.invoices.unshift(newInvoice);
  data.summary.totalInvoices = data.invoices.length;
  data.summary.totalBilled = (data.summary.totalBilled || 0) + totalAmt;
  data.summary.totalPending = (data.summary.totalPending || 0) + totalAmt;
  data.summary.overdueCount = (data.summary.overdueCount || 0) + 1;
  writeJson(INVOICES_FILE, data);

  res.status(201).json({
    success: true,
    message: `Invoice ${invNumber} generated for ${newInvoice.customerName}.`,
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

  // Update driver wallet outstanding dues if applicable
  try {
    const driversData = readJson(DRIVERS_FILE, { drivers: [] });
    const dIdx = (driversData.drivers || []).findIndex(d =>
      d.id === invoice.driverId ||
      d.name?.toLowerCase() === invoice.driverName?.toLowerCase() ||
      d.phone === invoice.driverPhone
    );
    if (dIdx !== -1 && driversData.drivers[dIdx].wallet) {
      const drv = driversData.drivers[dIdx];
      drv.wallet.outstandingDues = Math.max(0, (drv.wallet.outstandingDues || 0) - collectAmount);
      writeJson(DRIVERS_FILE, driversData);
    }
  } catch (e) {
    console.warn('Could not update driver wallet dues on direct payment:', e.message);
  }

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

  invoice.status = 'Waived';
  invoice.paymentMethod = `Credit Note (${creditNoteId})`;
  invoice.paidDate = new Date().toISOString();
  invoice.notes = `Waived: ${reason}`;
  invoice.balanceDue = 0;

  recalculateInvoiceSummaries(invoicesData);
  writeJson(INVOICES_FILE, invoicesData);

  res.json({
    success: true,
    message: `Invoice ${invoice.invoiceNumber} waived. Credit note ${creditNoteId} issued.`,
    data: invoice
  });
});

export default router;
