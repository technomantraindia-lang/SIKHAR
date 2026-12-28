import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { withLiveValidity } from '../utils/compliance.js';
import { getTodayDateOnly, toDateOnly } from '../utils/dates.js';
import { matchesDriver } from '../utils/driverMatch.js';
import { nextSequence, uniqueSuffix } from '../utils/ids.js';
import { readJsonFile, writeJsonFile } from '../utils/jsonStore.js';
import { normalizePlate } from '../utils/plates.js';
import { postWalletDeduction } from '../utils/wallet.js';

const router = express.Router();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const complianceDataPath = path.join(__dirname, '../data/compliance.json');
const driversDataPath = path.join(__dirname, '../data/drivers.json');

// Helper to read data safely
function getComplianceData() {
  const data = readJsonFile(complianceDataPath);
  data.documents = (data.documents || []).map(withLiveValidity);
  data.challans = data.challans || [];
  return data;
}

// Helper to write data safely
function saveComplianceData(data) {
  writeJsonFile(complianceDataPath, data);
}

// Calculate KPIs from the same records that power the compliance tables.
// Do not use the values persisted in compliance.json as the source of truth;
// those values can become stale after a document/challan is filtered or updated.
function calculateComplianceKpis(data) {
  const docs = data.documents || [];
  const challans = data.challans || [];

  const totalMonitored = docs.length;
  const expiringSoon = docs.filter(d => d.status === 'Expiring Soon').length;
  const breachedDocs = docs.filter(d => d.status === 'Breached');
  const breachedExpired = breachedDocs.length;

  const pendingChallansList = challans.filter(c => c.status === 'Pending Payment');
  const pendingChallansCount = pendingChallansList.length;
  const totalChallanAmount = pendingChallansList.reduce((sum, c) => sum + (Number(c.fineAmount) || 0), 0);
  const vehicles = new Set(docs.map(d => d.vehicle).filter(Boolean));
  const breachedVehicles = new Set(breachedDocs.map(d => d.vehicle).filter(Boolean));

  return {
    totalMonitored,
    compliantVehicles: Math.max(0, vehicles.size - breachedVehicles.size),
    expiringSoon,
    breachedExpired,
    pendingChallans: pendingChallansCount,
    totalChallanAmount
  };
}

const DEDUCTED = 'Deducted from Wallet';

// Takes the fine out of the driver's wallet. Returns a message when no single driver can be identified.
function deductChallanFromWallet(challan) {
  const driversData = readJsonFile(driversDataPath, { drivers: [] });
  const byName = (driversData.drivers || []).filter(d => matchesDriver(d, { driverId: challan.driverId, driverPhone: challan.driverPhone, driver: challan.driver }));
  const byPlate = byName.filter(d => normalizePlate(d.vehicle?.registration) === normalizePlate(challan.vehicle));
  const [driver, another] = byPlate.length ? byPlate : byName;
  if (!driver) return `"${challan.driver}" is not in the driver list, so nothing was deducted.`;
  if (another) return `More than one driver is called "${challan.driver}", so nothing was deducted. Please use Driver Wallets for this deduction.`;

  postWalletDeduction(driver, {
    id: `WTX-CHL-${uniqueSuffix()}`,
    amount: Number(challan.fineAmount) || 0,
    type: 'Traffic Challan Deduction',
    method: `${challan.challanNumber} · ${challan.vehicle}`
  });
  writeJsonFile(driversDataPath, driversData);
  challan.driverDeduction = DEDUCTED;
  challan.notes = `${challan.notes ? `${challan.notes} ` : ''}₹${challan.fineAmount} deducted from driver wallet.`;
  return null;
}

function updateComplianceKpis(data) {
  data.kpis = calculateComplianceKpis(data);
}

// GET /api/compliance - Returns compliance dashboard, documents, and challans
router.get('/', (req, res) => {
  try {
    const data = getComplianceData();
    const { docType, status, search, vehicle } = req.query;

    let documents = [...(data.documents || [])];
    let challans = [...(data.challans || [])];

    if (docType && docType !== 'all') {
      const typeQuery = docType.toLowerCase();
      documents = documents.filter(d => String(d.type || '').toLowerCase().includes(typeQuery));
    }

    if (vehicle && vehicle !== 'all') {
      const vQuery = vehicle.toLowerCase();
      documents = documents.filter(d => String(d.vehicle || '').toLowerCase().includes(vQuery));
      challans = challans.filter(c => String(c.vehicle || '').toLowerCase().includes(vQuery));
    }

    if (status && status !== 'all') {
      const sQuery = status.toLowerCase();
      documents = documents.filter(d => String(d.status || '').toLowerCase() === sQuery);
      challans = challans.filter(c => String(c.status || '').toLowerCase() === sQuery);
    }

    if (search) {
      const q = search.toLowerCase();
      documents = documents.filter(d =>
        String(d.id || '').toLowerCase().includes(q) ||
        String(d.vehicle || '').toLowerCase().includes(q) ||
        String(d.driver || '').toLowerCase().includes(q) ||
        String(d.docNumber || '').toLowerCase().includes(q) ||
        String(d.issuer || '').toLowerCase().includes(q) ||
        String(d.type || '').toLowerCase().includes(q)
      );
      challans = challans.filter(c =>
        String(c.id || '').toLowerCase().includes(q) ||
        String(c.challanNumber || '').toLowerCase().includes(q) ||
        String(c.vehicle || '').toLowerCase().includes(q) ||
        String(c.driver || '').toLowerCase().includes(q) ||
        String(c.violation || '').toLowerCase().includes(q) ||
        String(c.location || '').toLowerCase().includes(q)
      );
    }

    return res.json({
      success: true,
      data: {
        // Always return KPIs calculated from the current records, not stale
        // values saved by an earlier version of the dashboard.
        // KPIs must describe the exact arrays returned below. This prevents
        // a pending count from showing while the current challan view is empty
        // because of an active search/status/vehicle filter.
        kpis: calculateComplianceKpis({ documents, challans }),
        documents,
        challans
      }
    });
  } catch (error) {
    console.error('Compliance API error:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

// POST /api/compliance/document - Add/Upload new compliance document
router.post('/document', (req, res) => {
  try {
    const data = getComplianceData();
    const { vehicle, driver, type, docNumber, issuer, coverage, startDate, expiryDate, premiumInr, feeInr } = req.body;

    if (!vehicle || !type || !docNumber || !expiryDate) {
      return res.status(400).json({ success: false, message: 'Vehicle, Document Type, Document Number, and Expiry Date are required.' });
    }

    if (!toDateOnly(expiryDate)) {
      return res.status(400).json({ success: false, message: 'Please enter a valid expiry date.' });
    }

    const sequence = nextSequence(data.documents.map(d => d.id), /-(\d+)$/);
    const prefix = type.slice(0, 3).toUpperCase();
    const newDoc = withLiveValidity({
      id: `CMP-${prefix}-${String(sequence).padStart(3, '0')}`,
      vehicle,
      driver: driver || 'Assigned Driver',
      type,
      docNumber,
      issuer: issuer || 'RTO Authority / Insurer',
      coverage: coverage || `${type} Compliance Certificate`,
      startDate: startDate || getTodayDateOnly(),
      expiryDate,
      premiumInr: Number(premiumInr) || 0,
      feeInr: Number(feeInr) || 0,
      lastVerified: getTodayDateOnly(),
      documentUrl: `/docs/${type.toLowerCase()}_${vehicle}.pdf`
    });

    data.documents.unshift(newDoc);
    updateComplianceKpis(data);
    saveComplianceData(data);

    return res.status(201).json({
      success: true,
      message: `${type} record registered for ${vehicle}. Validity active until ${expiryDate}.`,
      document: newDoc,
      kpis: data.kpis
    });
  } catch (error) {
    console.error('Error creating compliance document:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

// PUT /api/compliance/document/:id/renew - Renew existing compliance document
router.put('/document/:id/renew', (req, res) => {
  try {
    const data = getComplianceData();
    const doc = data.documents.find(d => d.id === req.params.id);

    if (!doc) {
      return res.status(404).json({ success: false, message: 'Compliance record not found.' });
    }

    const { docNumber, issuer, expiryDate, premiumInr, feeInr, notes } = req.body;

    if (docNumber) doc.docNumber = docNumber;
    if (issuer) doc.issuer = issuer;
    if (expiryDate) {
      if (!toDateOnly(expiryDate)) {
        return res.status(400).json({ success: false, message: 'Please enter a valid expiry date.' });
      }
      Object.assign(doc, withLiveValidity({ ...doc, expiryDate }));
    }
    if (premiumInr) doc.premiumInr = Number(premiumInr);
    if (feeInr) doc.feeInr = Number(feeInr);
    doc.lastVerified = getTodayDateOnly();
    if (notes) doc.notes = notes;

    updateComplianceKpis(data);
    saveComplianceData(data);

    return res.json({
      success: true,
      message: `Document ${doc.id} renewed successfully. Status updated to ${doc.status}.`,
      document: doc,
      kpis: data.kpis
    });
  } catch (error) {
    console.error('Error renewing compliance document:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

// POST /api/compliance/challan - Log traffic e-challan
router.post('/challan', (req, res) => {
  try {
    const data = getComplianceData();
    const { challanNumber, vehicle, driver, violation, location, authority, fineAmount, dueDate, courtStatus } = req.body;

    if (!challanNumber || !vehicle || !violation || !fineAmount) {
      return res.status(400).json({ success: false, message: 'Challan Number, Vehicle, Violation, and Fine Amount are required.' });
    }

    const sequence = nextSequence(data.challans.map(c => c.id), /^CHL-(\d+)$/);
    const newChallan = {
      id: `CHL-${String(sequence).padStart(3, '0')}`,
      challanNumber,
      vehicle,
      driver: driver || 'Assigned Driver',
      violation,
      violationDate: new Date().toISOString(),
      location: location || 'NCR Traffic Police Camera Grid',
      authority: authority || 'Traffic Police E-Court Portal',
      fineAmount: Number(fineAmount),
      status: 'Pending Payment',
      driverDeduction: 'Pending Approval',
      dueDate: dueDate || new Date(Date.now() + 15 * 86400000).toISOString().split('T')[0],
      courtStatus: courtStatus || 'Notice Issued / Virtual Court',
      evidenceUrl: '/images/challan_sample.jpg'
    };

    data.challans.unshift(newChallan);
    updateComplianceKpis(data);
    saveComplianceData(data);

    return res.status(201).json({
      success: true,
      message: `E-Challan ${newChallan.challanNumber} logged for ${vehicle}. Fine: ₹${newChallan.fineAmount}.`,
      challan: newChallan,
      kpis: data.kpis
    });
  } catch (error) {
    console.error('Error logging challan:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

// POST /api/compliance/challan/:id/pay - Settle / Pay traffic challan
router.post('/challan/:id/pay', (req, res) => {
  try {
    const data = getComplianceData();
    const challan = data.challans.find(c => c.id === req.params.id);

    if (!challan) {
      return res.status(404).json({ success: false, message: 'Challan record not found.' });
    }

    const { paymentMethod, utrReference } = req.body;
    if (challan.status === 'Paid') {
      return res.status(409).json({ success: false, message: 'This challan is already paid.' });
    }
    if (paymentMethod === 'Driver Wallet' && challan.driverDeduction !== DEDUCTED) {
      const problem = deductChallanFromWallet(challan);
      if (problem) return res.status(400).json({ success: false, message: problem });
    }
    challan.status = 'Paid';
    challan.paymentDate = new Date().toISOString();
    challan.utrReference = utrReference || `CHL-PAY-${uniqueSuffix()}`;
    challan.courtStatus = 'Closed & Disposed';

    updateComplianceKpis(data);
    saveComplianceData(data);

    return res.json({
      success: true,
      message: `Challan ${challan.challanNumber} settled and marked Paid. Court notice disposed.`,
      challan,
      kpis: data.kpis
    });
  } catch (error) {
    console.error('Error paying challan:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

// PUT /api/compliance/challan/:id/deduct-wallet - Deduct challan penalty from driver wallet
router.put('/challan/:id/deduct-wallet', (req, res) => {
  try {
    const data = getComplianceData();
    const challan = data.challans.find(c => c.id === req.params.id);

    if (!challan) {
      return res.status(404).json({ success: false, message: 'Challan record not found.' });
    }

    if (challan.driverDeduction === DEDUCTED) {
      return res.status(409).json({ success: false, message: 'This penalty has already been deducted from the wallet.' });
    }
    const problem = deductChallanFromWallet(challan);
    if (problem) return res.status(400).json({ success: false, message: problem });

    saveComplianceData(data);

    return res.json({
      success: true,
      message: `Penalty ₹${challan.fineAmount} successfully posted as wallet deduction for ${challan.driver}.`,
      challan
    });
  } catch (error) {
    console.error('Error deducting challan from wallet:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

export default router;
