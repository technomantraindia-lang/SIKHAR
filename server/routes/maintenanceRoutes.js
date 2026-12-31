import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { nextSequence, uniqueSuffix } from '../utils/ids.js';
import { findVehicle, normalizePlate } from '../utils/plates.js';
import { readJsonFile, writeJsonFile } from '../utils/jsonStore.js';

const router = express.Router();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const maintDataPath = path.join(__dirname, '../data/maintenance.json');
const fleetDataPath = path.join(__dirname, '../data/fleet.json');
const escalationsDataPath = path.join(__dirname, '../data/escalations.json');

// Puts a repaired vehicle back into service. An open ticket keeps its vehicle locked until it is resolved.
function returnVehicleToService(job) {
  const plate = normalizePlate(job.vehicle);
  const tickets = readJsonFile(escalationsDataPath, { tickets: [] }).tickets || [];
  const locked = tickets.some(t =>
    t.maintenanceState?.active && !['Resolved', 'Closed'].includes(t.status) && normalizePlate(t.vehicle) === plate
  );
  if (locked) return;

  const fleetData = readJsonFile(fleetDataPath, { vehicles: [] });
  const vehicle = findVehicle(fleetData.vehicles, plate);
  if (!vehicle || !['at workshop', 'in maintenance', 'breakdown'].includes(String(vehicle.status || '').toLowerCase())) return;
  const hasDriver = vehicle.driver && vehicle.driver !== 'Unassigned';
  vehicle.status = hasDriver ? 'On Road' : 'Ready to Deploy';
  vehicle.nextAction = hasDriver ? 'Operating normally' : 'Put on Road';
  vehicle.actionType = hasDriver ? 'NORMAL' : 'PUT_ON_ROAD';
  vehicle.since = 'Released from maintenance';
  writeJsonFile(fleetDataPath, fleetData);
}

// Marks a vehicle At Workshop in fleet registry when a job card enters active workshop stages.
function markVehicleAtWorkshop(job) {
  const plate = normalizePlate(job.vehicle);
  const fleetData = readJsonFile(fleetDataPath, { vehicles: [] });
  const vehicle = findVehicle(fleetData.vehicles, plate);
  if (!vehicle) return;
  if (vehicle.status !== 'At Workshop') {
    vehicle.status = 'At Workshop';
    vehicle.nextAction = `In Workshop (${job.id})`;
    vehicle.actionType = 'MAINTENANCE';
    vehicle.since = `Job Card ${job.id}`;
    writeJsonFile(fleetDataPath, fleetData);
  }
}

const STAGE_STATUS_MAP = {
  1: { key: 'service-due', name: 'Service Due', status: 'Service Due' },
  2: { key: 'job-card', name: 'Job Card', status: 'Job Card Created' },
  3: { key: 'workshop', name: 'Workshop Check-In', status: 'At Workshop' },
  4: { key: 'estimate', name: 'Estimate Approval', status: 'Estimate Approval' },
  5: { key: 'work', name: 'Work In Progress', status: 'At Workshop' },
  6: { key: 'qc', name: 'QC & Completion', status: 'QC & Completion' },
  7: { key: 'bill', name: 'Final Bill Verification', status: 'Bill Verification' },
  8: { key: 'payment', name: 'Vendor Payment', status: 'Payment Due' },
  9: { key: 'closure', name: 'Job Card Closure', status: 'Closure Pending' },
  10: { key: 'ready', name: 'Ready to Deploy', status: 'Ready to Deploy' }
};

// Helper to read data safely
function getMaintenanceData() {
  return readJsonFile(maintDataPath);
}

// Helper to write data safely
function saveMaintenanceData(data) {
  writeJsonFile(maintDataPath, data);
}

// Recalculate KPIs based on current job cards
function updateMaintKpis(data) {
  const cards = data.jobCards || [];
  const serviceDueCount = cards.filter(c => c.stageIndex === 1).length;
  const openJobCardsCount = cards.filter(c => c.stageIndex >= 2 && c.stageIndex <= 5).length;
  const atWorkshopCount = cards.filter(c => c.status === 'At Workshop' || (c.stageIndex >= 3 && c.stageIndex <= 6)).length;
  const billsPendingCount = cards.filter(c => c.stageIndex === 7 || (!c.bill && c.stageIndex >= 6)).length;
  const readyCount = cards.filter(c => c.stageIndex === 10 || c.status === 'Ready to Deploy').length;

  // Payments due sum
  const pendingPaymentsSum = cards
    .filter(c => c.bill && (!c.payment || !c.payment.utr))
    .reduce((sum, c) => sum + (Number(c.bill.billedAmount) || 0), 0);

  data.kpis = {
    serviceDue: serviceDueCount,
    openJobCards: openJobCardsCount,
    atWorkshop: atWorkshopCount,
    billsPending: billsPendingCount,
    paymentsDue: pendingPaymentsSum,
    readyToDeploy: readyCount
  };
}

// GET /api/maintenance - List all maintenance records with filters & KPIs
router.get('/', (req, res) => {
  try {
    const data = getMaintenanceData();
    const { stage, status, search, vehicle } = req.query;

    let filtered = [...data.jobCards];

    // Filter by stage key
    if (stage && stage !== 'all') {
      const s = stage.toLowerCase().trim();
      filtered = filtered.filter(c => (c.stageKey || '').toLowerCase() === s);
    }

    // Filter by status
    if (status && status !== 'all') {
      const st = status.toLowerCase().trim();
      filtered = filtered.filter(c => (c.status || '').toLowerCase().includes(st));
    }

    // Filter by vehicle
    if (vehicle && vehicle !== 'all') {
      const v = vehicle.toUpperCase().replace(/\s+/g, '');
      filtered = filtered.filter(c => (c.vehicle || '').toUpperCase().replace(/\s+/g, '').includes(v));
    }

    // Search query
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      filtered = filtered.filter(c =>
        (c.id && c.id.toLowerCase().includes(q)) ||
        (c.vehicle && c.vehicle.toLowerCase().includes(q)) ||
        (c.driver && c.driver.toLowerCase().includes(q)) ||
        (c.workshop && c.workshop.toLowerCase().includes(q)) ||
        (c.serviceType && c.serviceType.toLowerCase().includes(q)) ||
        (c.complaint && c.complaint.toLowerCase().includes(q))
      );
    }

    updateMaintKpis(data);

    res.json({
      success: true,
      kpis: data.kpis,
      stages: data.stages,
      total: filtered.length,
      jobCards: filtered
    });
  } catch (err) {
    console.error('Error fetching maintenance:', err);
    res.status(500).json({ success: false, message: 'Internal server error while fetching maintenance' });
  }
});

// GET /api/maintenance/:id - Single Job Card Detail
router.get('/:id', (req, res) => {
  try {
    const data = getMaintenanceData();
    const job = data.jobCards.find(c => c.id === req.params.id);
    if (!job) {
      return res.status(404).json({ success: false, message: 'Maintenance job card not found' });
    }
    res.json({ success: true, jobCard: job, stages: data.stages });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/maintenance/job-cards - Create new Job Card
router.post('/job-cards', (req, res) => {
  try {
    const data = getMaintenanceData();
    const body = req.body;

    if (!body.vehicle) {
      return res.status(400).json({ success: false, message: 'Vehicle registration is required' });
    }

    const requestedStage = Number(body.initialStageIndex);
    const startStageIdx = Number.isInteger(requestedStage) && requestedStage >= 1 && requestedStage <= 10 ? requestedStage : 2;
    const startStageInfo = STAGE_STATUS_MAP[startStageIdx] || STAGE_STATUS_MAP[2];

    const nextId = `JC-${new Date().getFullYear()}-${String(nextSequence(data.jobCards.map(c => c.id), /^JC-\d{4}-(\d+)$/, 100)).padStart(5, '0')}`;
    const newJob = {
      id: nextId,
      vehicle: (body.vehicle || '').toUpperCase().trim(),
      vehicleModel: body.vehicleModel || 'TATA TIGOR EV XPRESS T',
      driver: body.driver || 'Unassigned',
      driverPhone: body.driverPhone || '',
      stageIndex: startStageIdx,
      stageKey: startStageInfo.key,
      stageName: startStageInfo.name,
      status: body.status || startStageInfo.status,
      serviceType: body.serviceType || 'Periodic Scheduled Maintenance',
      priority: body.priority || 'Normal',
      workshop: body.workshop || 'ABC Motors · Okhla Authorized Hub',
      odometer: body.odometer || '30,000 km',
      reportedDate: new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
      expectedCompletion: body.expectedCompletion || 'Within 48 Hours',
      complaint: body.complaint || 'Periodic maintenance and diagnostic inspection.',
      checklist: {
        keysReceived: false,
        odometerVerified: false,
        batteryLevel: body.batteryLevel || '80%',
        testDriveDone: false,
        qcPassed: false,
        billVerified: false,
        paymentDone: false
      },
      estimate: body.estimateAmount ? (() => {
        const estVal = Math.round(Number(body.estimateAmount) * 100) / 100;
        const labour = Math.round(estVal * 0.4);
        return {
          labour,
          parts: Math.round((estVal - labour) * 100) / 100,
          gst: 0,
          total: estVal,
          status: 'Pending Approval',
          approvedBy: 'Operations Manager'
        };
      })() : null,
      bill: null,
      payment: null,
      nextService: body.nextService || 'TBD on closure',
      notes: body.notes || 'Job card initialized from maintenance terminal.'
    };

    data.jobCards.unshift(newJob);
    updateMaintKpis(data);
    saveMaintenanceData(data);
    if (startStageIdx >= 3 && startStageIdx <= 9) markVehicleAtWorkshop(newJob);

    res.status(201).json({
      success: true,
      message: `Job Card ${newJob.id} created successfully`,
      jobCard: newJob,
      kpis: data.kpis
    });
  } catch (err) {
    console.error('Error creating job card:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// PUT /api/maintenance/:id - Edit existing Maintenance Job Card details & optional stage
router.put('/:id', (req, res) => {
  try {
    const data = getMaintenanceData();
    const job = data.jobCards.find(c => c.id === req.params.id);
    if (!job) {
      return res.status(404).json({ success: false, message: 'Maintenance job card not found' });
    }

    const body = req.body || {};
    if (body.vehicle !== undefined) {
      const nextVehicle = String(body.vehicle || '').toUpperCase().trim();
      if (!nextVehicle) {
        return res.status(400).json({ success: false, message: 'Vehicle registration cannot be empty.' });
      }
      job.vehicle = nextVehicle;
    }
    if (body.vehicleModel !== undefined) job.vehicleModel = String(body.vehicleModel || '').trim() || job.vehicleModel;
    if (body.driver !== undefined) job.driver = String(body.driver || '').trim() || 'Unassigned';
    if (body.driverPhone !== undefined) job.driverPhone = String(body.driverPhone || '').trim();
    if (body.serviceType !== undefined) job.serviceType = String(body.serviceType || '').trim() || job.serviceType;
    if (body.priority !== undefined) job.priority = String(body.priority || '').trim() || job.priority;
    if (body.workshop !== undefined) job.workshop = String(body.workshop || '').trim() || job.workshop;
    if (body.odometer !== undefined) job.odometer = String(body.odometer || '').trim() || job.odometer;
    if (body.expectedCompletion !== undefined) job.expectedCompletion = String(body.expectedCompletion || '').trim() || job.expectedCompletion;
    if (body.complaint !== undefined) job.complaint = String(body.complaint || '').trim() || job.complaint;
    if (body.nextService !== undefined) job.nextService = String(body.nextService || '').trim() || job.nextService;
    if (body.notes !== undefined) job.notes = String(body.notes || '').trim();

    if (body.estimateAmount !== undefined && body.estimateAmount !== '' && body.estimateAmount !== null) {
      const estBase = Math.round(Number(body.estimateAmount) * 100) / 100;
      if (Number.isFinite(estBase) && estBase > 0) {
        const labour = Math.round(estBase * 0.4);
        job.estimate = {
          ...(job.estimate || {}),
          labour,
          parts: Math.round((estBase - labour) * 100) / 100,
          gst: 0,
          total: estBase,
          status: job.estimate?.status || 'Pending Approval',
          approvedBy: job.estimate?.approvedBy || 'Operations Manager'
        };
      }
    }

    const requestedStage = Number(body.stageIndex ?? body.initialStageIndex);
    if (Number.isInteger(requestedStage) && requestedStage >= 1 && requestedStage <= 10) {
      const mapped = STAGE_STATUS_MAP[requestedStage];
      const stageObj = (data.stages || []).find(s => s.index === requestedStage) || mapped;
      job.stageIndex = requestedStage;
      job.stageKey = stageObj.key;
      job.stageName = stageObj.name;
      job.status = body.status || mapped?.status || stageObj.name;
    } else if (body.status) {
      job.status = String(body.status).trim();
    }

    updateMaintKpis(data);
    saveMaintenanceData(data);

    if (job.stageIndex === 10) returnVehicleToService(job);
    else if (job.stageIndex >= 3 && job.stageIndex <= 9) markVehicleAtWorkshop(job);

    res.json({
      success: true,
      message: `Job Card ${job.id} updated successfully`,
      jobCard: job,
      kpis: data.kpis
    });
  } catch (err) {
    console.error('Error updating job card:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// PATCH /api/maintenance/:id/advance-stage - Advance to Next Pipeline Stage
router.patch('/:id/advance-stage', (req, res) => {
  try {
    const data = getMaintenanceData();
    const job = data.jobCards.find(c => c.id === req.params.id);

    if (!job) {
      return res.status(404).json({ success: false, message: 'Job card not found' });
    }

    const { targetStageIndex, status: customStatus, notes, checklistUpdates } = req.body;
    const stageIdx = Number(targetStageIndex) || Math.min(10, job.stageIndex + 1);
    if (!Number.isInteger(stageIdx) || stageIdx < 1 || stageIdx > 10) {
      return res.status(400).json({ success: false, message: 'Stage must be between 1 and 10.' });
    }

    const mapped = STAGE_STATUS_MAP[stageIdx];
    const stageObj = (data.stages || []).find(s => s.index === stageIdx) || {
      name: mapped?.name || `Stage ${stageIdx}`,
      key: mapped?.key || `stage-${stageIdx}`
    };

    job.stageIndex = stageIdx;
    job.stageKey = stageObj.key;
    job.stageName = stageObj.name;
    job.status = customStatus || mapped?.status || stageObj.name;

    if (checklistUpdates) {
      job.checklist = { ...job.checklist, ...checklistUpdates };
    }

    if (notes) {
      job.notes = `${job.notes ? job.notes + ' · ' : ''}${notes}`;
    }

    updateMaintKpis(data);
    saveMaintenanceData(data);
    if (stageIdx === 10) returnVehicleToService(job);
    else if (stageIdx >= 3 && stageIdx <= 9) markVehicleAtWorkshop(job);

    res.json({
      success: true,
      message: `Job Card ${job.id} advanced to Stage ${stageIdx} (${job.stageName})`,
      jobCard: job,
      kpis: data.kpis
    });
  } catch (err) {
    console.error('Error advancing maintenance stage:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/maintenance/:id/estimate - Submit / Approve Estimate
router.post('/:id/estimate', (req, res) => {
  try {
    const data = getMaintenanceData();
    const job = data.jobCards.find(c => c.id === req.params.id);

    if (!job) return res.status(404).json({ success: false, message: 'Job card not found' });

    const { labour, parts, approvedBy, note } = req.body;
    const l = Number(labour) || 1500;
    const p = Number(parts) || 2500;
    const gst = Math.round((l + p) * 0.18);
    const total = l + p + gst;

    job.estimate = {
      labour: l,
      parts: p,
      gst: gst,
      total: total,
      status: 'Approved',
      approvedBy: approvedBy || 'Operations Manager',
      note: note || 'Approved within authorized credit limit'
    };

    job.stageIndex = 5; // Work In Progress
    job.stageKey = 'work';
    job.stageName = 'Work In Progress';
    job.status = 'At Workshop';

    updateMaintKpis(data);
    saveMaintenanceData(data);

    res.json({
      success: true,
      message: `Estimate ₹${total} approved. Repair work authorized.`,
      jobCard: job,
      kpis: data.kpis
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/maintenance/:id/qc - Record QC, Test Drive and Road Inspection
router.post('/:id/qc', (req, res) => {
  try {
    const data = getMaintenanceData();
    const job = data.jobCards.find(c => c.id === req.params.id);

    if (!job) return res.status(404).json({ success: false, message: 'Job card not found' });

    const { testDrivePassed, technician, completedOdo, qcNotes } = req.body;

    job.checklist = job.checklist || {};
    job.checklist.testDriveDone = true;
    job.checklist.qcPassed = testDrivePassed !== false;
    job.technician = technician || 'Lead Technician';
    job.completedOdo = completedOdo || job.odometer;

    if (testDrivePassed !== false) {
      job.stageIndex = 7; // Final Bill Verification
      job.stageKey = 'bill';
      job.stageName = 'Final Bill Verification';
      job.status = 'Bill Verification';
      job.notes = `${job.notes ? job.notes + ' · ' : ''}QC & road test passed (${qcNotes || 'Vehicle roadworthy'}).`;
    } else {
      job.stageIndex = 5; // Send back to WIP
      job.stageKey = 'work';
      job.stageName = 'Work In Progress';
      job.status = 'At Workshop';
      job.notes = `${job.notes ? job.notes + ' · ' : ''}QC failed: ${qcNotes || 'Rework required'}.`;
    }

    updateMaintKpis(data);
    saveMaintenanceData(data);

    res.json({
      success: true,
      message: testDrivePassed !== false ? 'QC approved! Moved to bill verification.' : 'QC failed. Returned to workshop WIP.',
      jobCard: job,
      kpis: data.kpis
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/maintenance/:id/bill - Verify Vendor Invoice (3-Way Match)
router.post('/:id/bill', (req, res) => {
  try {
    const data = getMaintenanceData();
    const job = data.jobCards.find(c => c.id === req.params.id);

    if (!job) return res.status(404).json({ success: false, message: 'Job card not found' });

    const { invoiceNo, billedAmount, invoiceDate } = req.body;
    const estTotal = job.estimate ? job.estimate.total : 0;
    const actualBilled = Number(billedAmount) || estTotal;
    const variance = actualBilled - estTotal;

    job.bill = {
      invoiceNo: invoiceNo || `VND/INV/${uniqueSuffix()}`,
      invoiceDate: invoiceDate || new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
      billedAmount: actualBilled,
      variance: variance,
      matched: Math.abs(variance) <= 50
    };

    job.checklist = job.checklist || {};
    job.checklist.billVerified = true;
    job.stageIndex = 8; // Vendor Payment
    job.stageKey = 'payment';
    job.stageName = 'Vendor Payment';
    job.status = 'Payment Due';

    updateMaintKpis(data);
    saveMaintenanceData(data);

    res.json({
      success: true,
      message: `Final invoice verified (₹${actualBilled}). Queued for accounts payable.`,
      jobCard: job,
      kpis: data.kpis
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/maintenance/:id/payment - Record Vendor Payment
router.post('/:id/payment', (req, res) => {
  try {
    const data = getMaintenanceData();
    const job = data.jobCards.find(c => c.id === req.params.id);

    if (!job) return res.status(404).json({ success: false, message: 'Job card not found' });

    const { method, utr, amount } = req.body;

    job.payment = {
      method: method || 'Bank Transfer / NEFT',
      utr: utr || `UTR-${uniqueSuffix()}`,
      amount: Number(amount) || (job.bill ? job.bill.billedAmount : 0),
      date: new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
    };

    job.checklist = job.checklist || {};
    job.checklist.paymentDone = true;
    job.stageIndex = 9; // Job Card Closure
    job.stageKey = 'closure';
    job.stageName = 'Job Card Closure';
    job.status = 'Closure Pending';

    updateMaintKpis(data);
    saveMaintenanceData(data);

    res.json({
      success: true,
      message: `Payment reference ${job.payment.utr} recorded. Ready for job card closure.`,
      jobCard: job,
      kpis: data.kpis
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/maintenance/:id/release - Close Job Card & Release Vehicle to Ready to Deploy
router.post('/:id/release', (req, res) => {
  try {
    const data = getMaintenanceData();
    const job = data.jobCards.find(c => c.id === req.params.id);

    if (!job) return res.status(404).json({ success: false, message: 'Job card not found' });

    const { nextServiceKm, nextServiceDate, closureNotes } = req.body;

    job.stageIndex = 10;
    job.stageKey = 'ready';
    job.stageName = 'Ready to Deploy';
    job.status = 'Ready to Deploy';
    job.nextService = `${nextServiceKm || '10,000 km'} / ${nextServiceDate || 'In 3 Months'}`;
    job.notes = `${job.notes ? job.notes + ' · ' : ''}Job Card closed and vehicle certified Ready to Deploy (${closureNotes || 'Release checklist verified'}). Driver assignment preserved.`;

    updateMaintKpis(data);
    saveMaintenanceData(data);
    returnVehicleToService(job);

    res.json({
      success: true,
      message: `Vehicle ${job.vehicle} successfully released from maintenance to Ready to Deploy! Driver assignment preserved.`,
      jobCard: job,
      kpis: data.kpis
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

export default router;
