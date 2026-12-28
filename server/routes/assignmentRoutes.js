import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { getTodayDateOnly } from '../utils/dates.js';
import { uniqueSuffix } from '../utils/ids.js';
import { readJsonFile, writeJsonFile } from '../utils/jsonStore.js';
import { findVehicle, normalizePlate } from '../utils/plates.js';

const router = express.Router();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ASSIGNMENTS_FILE = path.join(__dirname, '../data/assignments.json');
const FLEET_FILE = path.join(__dirname, '../data/fleet.json');
const DRIVERS_FILE = path.join(__dirname, '../data/drivers.json');

// Helper to read JSON safely
function readJson(filePath, defaultVal = {}) {
  return readJsonFile(filePath, defaultVal);
}

// Helper to write JSON safely
function writeJson(filePath, data) {
  return writeJsonFile(filePath, data);
}

// Ends a temporary assignment: the borrowed car goes back to the yard and the driver gets the original car,
// unless that car has been given to someone else in the meantime. Returns the restored registration.
function restoreOriginalVehicle(assignment, driversData, fleetData, { returnOdometer } = {}) {
  const driver = (driversData.drivers || []).find(d => d.id === assignment.driverId);
  const original = assignment.originalVehicle;
  const originalPlate = original?.registration && original.registration !== 'Unassigned' ? normalizePlate(original.registration) : '';
  const originalVehicle = findVehicle(fleetData.vehicles, originalPlate);
  const holder = String(originalVehicle?.driver || '').trim();
  const driverName = driver?.name || assignment.driverName;
  const takenByOther = Boolean(holder && holder !== 'Unassigned' && holder.toLowerCase() !== String(driverName).trim().toLowerCase());
  const canRestore = Boolean(originalPlate) && !takenByOther;

  if (driver) {
    delete driver.temporaryAssignment;
    driver.vehicle = canRestore
      ? { registration: original.registration, model: original.model, type: original.type, status: 'Assigned 1:1' }
      : null;
    driver.status = canRestore ? 'On Duty' : 'Ready';
  }

  const borrowed = findVehicle(fleetData.vehicles, assignment.assignedVehicle?.registration);
  if (borrowed) {
    Object.assign(borrowed, {
      driver: 'Unassigned',
      driverPhone: '—',
      driverStatus: 'Available in Yard',
      status: 'Ready to Deploy',
      location: 'Sikhar Hub Central Operations Yard',
      since: 'Returned just now',
      duration: '0d 0h',
      allocatedTo: null,
      allocatedUntil: null,
      nextAction: 'Put on Road',
      actionType: 'PUT_ON_ROAD',
      notes: `${borrowed.notes || ''} [Returned from temporary assignment with ${assignment.driverName} on ${new Date().toLocaleDateString('en-IN')}]`
    });
    if (returnOdometer) borrowed.odometer = String(returnOdometer).includes('km') ? returnOdometer : `${returnOdometer} km`;
  }

  if (canRestore && originalVehicle) {
    originalVehicle.driver = driverName;
    originalVehicle.driverPhone = driver?.phone || assignment.driverPhone;
    originalVehicle.driverStatus = 'On Duty';
    // A car still being repaired stays in the workshop until maintenance releases it.
    if (!/workshop|maintenance|breakdown/i.test(originalVehicle.status || '')) {
      originalVehicle.status = 'On Road';
      originalVehicle.nextAction = 'Operating normally';
      originalVehicle.actionType = 'NORMAL';
    }
    originalVehicle.since = 'Restored today';
    originalVehicle.notes = `${originalVehicle.notes || ''} [Driver ${driverName} restored to primary vehicle after temporary assignment completed]`;
  }
  return canRestore ? original.registration : null;
}

// Auto-check and expire any temporary assignments whose time is over
export function syncAndExpireAssignments() {
  const asgData = readJson(ASSIGNMENTS_FILE, { activeAssignments: [], history: [] });
  const driversData = readJson(DRIVERS_FILE, { summary: {}, drivers: [] });
  const fleetData = readJson(FLEET_FILE, { summary: {}, vehicles: [] });
  const now = new Date();
  let changed = false;

  const remainingActive = [];
  for (const asg of asgData.activeAssignments || []) {
    const isExpired = asg.assignmentType === 'temporary' && asg.endDate && new Date(asg.endDate) <= now;
    if (isExpired) {
      changed = true;
      asg.status = 'Completed';
      asg.completedAt = now.toISOString();
      asg.completionReason = `Time expired: Scheduled ${asg.durationDays || 1}-day temporary allocation concluded automatically.`;
      if (!asgData.history) asgData.history = [];
      asgData.history.unshift(asg);

      restoreOriginalVehicle(asg, driversData, fleetData);
    } else {
      remainingActive.push(asg);
    }
  }

  if (changed) {
    asgData.activeAssignments = remainingActive;
    writeJson(ASSIGNMENTS_FILE, asgData);
    writeJson(DRIVERS_FILE, driversData);
    writeJson(FLEET_FILE, fleetData);
  }

  return asgData;
}

// GET /api/assignments - Fetch all assignments & history
router.get('/', (req, res) => {
  try {
    const data = syncAndExpireAssignments();
    return res.json({
      success: true,
      activeAssignments: data.activeAssignments || [],
      history: data.history || []
    });
  } catch (error) {
    console.error('Failed to get assignments:', error);
    return res.status(500).json({ success: false, message: 'Failed to retrieve assignment data.' });
  }
});

// POST /api/assignments - Assign/Reassign vehicle to driver (Temporary or Permanent)
router.post('/', (req, res) => {
  try {
    syncAndExpireAssignments();

    const {
      driverId,
      newVehicleId,
      assignmentType = 'temporary', // 'temporary' | 'permanent'
      durationDays = 2,
      startDate = new Date().toISOString(),
      endDate,
      oldVehicleAction = 'yard_reserve', // 'yard_reserve' | 'workshop' | 'none'
      reason = 'Operational Duty Swap',
      notes = '',
      startOdometer,
      adminName = 'Fleet Administrator'
    } = req.body;

    if (!driverId || !newVehicleId) {
      return res.status(400).json({ success: false, message: 'Driver and Target Vehicle are both required.' });
    }

    const assignmentsData = readJson(ASSIGNMENTS_FILE, { activeAssignments: [], history: [] });
    const driversData = readJson(DRIVERS_FILE, { summary: {}, drivers: [] });
    const fleetData = readJson(FLEET_FILE, { summary: {}, vehicles: [] });

    // 1. Locate Driver
    const driverIndex = driversData.drivers.findIndex(d => d.id === driverId || String(d.name || '').toLowerCase() === String(driverId).toLowerCase());
    if (driverIndex === -1) {
      return res.status(404).json({ success: false, message: `Driver "${driverId}" not found in system.` });
    }
    const driver = driversData.drivers[driverIndex];

    // 2. Locate New Vehicle
    const newVehicle = findVehicle(fleetData.vehicles, newVehicleId);
    if (!newVehicle) {
      return res.status(404).json({ success: false, message: `Vehicle "${newVehicleId}" not found in fleet master.` });
    }
    if (!newVehicle.registration) {
      return res.status(400).json({ success: false, message: 'Add the registration number to this vehicle before assigning it.' });
    }
    const normNewVehicleId = normalizePlate(newVehicle.registration);

    // Enforce business rule: Vehicles in Maintenance / At Workshop CANNOT be assigned
    const newVehStatus = (newVehicle.status || '').toLowerCase();
    if (newVehStatus.includes('workshop') || newVehStatus.includes('maintenance')) {
      return res.status(400).json({
        success: false,
        message: `Vehicle ${newVehicle.registration} is currently In Maintenance / At Workshop (${newVehicle.location || 'Workshop'}). It cannot be assigned to any driver until maintenance is completed, QC is approved, and vehicle is released to 'Ready to Deploy'.`
      });
    }

    // STRICT BUSINESS RULE: An allocated car CANNOT be allocated to anyone else until the allocation time is over
    const isAlreadyAllocated = (newVehicle.status === 'Allocated' || newVehicle.status === 'On Road') &&
      newVehicle.driver &&
      newVehicle.driver !== 'Unassigned' &&
      newVehicle.driver.toLowerCase() !== driver.name.toLowerCase();

    if (isAlreadyAllocated) {
      return res.status(400).json({
        success: false,
        message: `⛔ Allocation Blocked: Vehicle ${newVehicle.registration} is currently ALLOCATED to ${newVehicle.driver}. Under Sikhar allocation policy, an allocated vehicle cannot be allocated to another driver until the allocation time is over or released.`
      });
    }

    // STRICT BUSINESS RULE: If driver already has an active vehicle, admin cannot assign another car unless it's a Temporary Reallocation (e.g. for 1 or 2 days)
    const hasCurrentCar = driver.vehicle && driver.vehicle.registration && driver.vehicle.registration !== 'Unassigned';
    if (hasCurrentCar && assignmentType === 'permanent') {
      return res.status(400).json({
        success: false,
        message: `⛔ Driver ${driver.name} is already operating vehicle ${driver.vehicle.model || driver.vehicle.registration}. You cannot assign another permanent car while an assignment is active. You can choose 'Temporary Reallocation' to temporarily give a replacement car (e.g. for 1 or 2 days), or end/return the current vehicle first.`
      });
    }

    // Check active/pending leases overlap for target vehicle and driver/phone
    const leasesPath = path.join(__dirname, '../data/leases.json');
    const leasesData = readJson(leasesPath, { leases: [] });
    const todayIso = getTodayDateOnly();
    const drvPhone10 = String(driver.phone || '').replace(/\D/g, '').slice(-10);
    const conflictingLease = (leasesData.leases || []).find((l) => {
      const st = String(l.status || '').toLowerCase();
      if (st === 'ended' || st === 'expired' || st === 'cancelled') return false;
      if (l.endDate && String(l.endDate).slice(0, 10) < todayIso) return false;
      const lVeh = String(l.vehicleRegistration || '').trim().toUpperCase().replace(/\s+/g, '');
      const lPhone10 = String(l.driverPhone || l.customerPhone || '').replace(/\D/g, '').slice(-10);
      const vehConflict = lVeh && lVeh === normNewVehicleId && String(l.driverName || l.customerName || '').toLowerCase() !== driver.name.toLowerCase();
      const drvConflict = assignmentType === 'permanent' && ((l.driverId && l.driverId === driver.id) || (drvPhone10 && lPhone10 === drvPhone10));
      return vehConflict || drvConflict;
    });
    if (conflictingLease) {
      return res.status(409).json({
        success: false,
        message: `⛔ Allocation Blocked: ${conflictingLease.vehicleRegistration} / ${conflictingLease.driverName || conflictingLease.customerName} has an active lease (${conflictingLease.leaseNumber}) until ${conflictingLease.endDate || 'lease ends'}.`
      });
    }

    const prevVehicleOfDriver = driver.vehicle ? { ...driver.vehicle } : null;
    // When one temporary car replaces another, the driver still goes back to the first, permanent car.
    const runningTemporary = (assignmentsData.activeAssignments || []).find(a =>
      a.driverId === driver.id && a.status === 'Active' && a.assignmentType === 'temporary'
    );
    const vehicleToRestore = runningTemporary ? runningTemporary.originalVehicle : prevVehicleOfDriver;

    // Calculate dates
    const startObj = new Date(startDate);
    if (Number.isNaN(startObj.getTime()) || (endDate && Number.isNaN(new Date(endDate).getTime()))) {
      return res.status(400).json({ success: false, message: 'Please enter valid assignment dates.' });
    }
    let calculatedEndDate = endDate;
    if (!calculatedEndDate) {
      const endObj = new Date(startObj.getTime() + (Number(durationDays) || 1) * 24 * 60 * 60 * 1000);
      calculatedEndDate = endObj.toISOString();
    }

    const assignmentId = `ASG-${new Date().getFullYear()}-${uniqueSuffix()}`;

    const newAssignment = {
      id: assignmentId,
      driverId: driver.id,
      driverName: driver.name,
      driverPhone: driver.phone,
      originalVehicle: vehicleToRestore,
      assignedVehicle: {
        registration: newVehicle.registration,
        model: newVehicle.model,
        type: newVehicle.type,
        startOdometer: startOdometer || newVehicle.odometer || '0 km'
      },
      assignmentType,
      durationDays: Number(durationDays) || 1,
      startDate: startObj.toISOString(),
      endDate: calculatedEndDate,
      reason,
      notes,
      oldVehicleAction,
      status: 'Active',
      assignedBy: adminName,
      createdAt: new Date().toISOString()
    };

    // 3. Update Driver Record in drivers.json
    driver.vehicle = {
      registration: newVehicle.registration,
      model: newVehicle.model,
      type: newVehicle.type,
      status: assignmentType === 'temporary' ? `Temporary Duty (${durationDays} Days)` : 'Assigned 1:1'
    };
    driver.status = 'On Duty';

    if (assignmentType === 'temporary') {
      driver.temporaryAssignment = {
        assignmentId,
        isTemporary: true,
        originalVehicle: vehicleToRestore,
        assignedVehicle: {
          registration: newVehicle.registration,
          model: newVehicle.model,
          type: newVehicle.type
        },
        durationDays: Number(durationDays) || 2,
        startDate: startObj.toISOString(),
        endDate: calculatedEndDate,
        reason,
        status: 'Active'
      };
    } else {
      delete driver.temporaryAssignment;
    }

    // 4. Update New Vehicle in fleet.json
    newVehicle.driver = driver.name;
    newVehicle.driverPhone = driver.phone;
    newVehicle.driverStatus = assignmentType === 'temporary' 
      ? `On Duty (Temporary Swap · ${durationDays}d)`
      : 'On Duty';
    newVehicle.status = 'Allocated';
    newVehicle.allocatedTo = driver.name;
    newVehicle.allocatedUntil = calculatedEndDate;
    newVehicle.allocationType = assignmentType;
    newVehicle.since = 'Allocated just now';
    newVehicle.duration = `${durationDays}d Allocation`;
    newVehicle.nextAction = 'Operating normally';
    newVehicle.actionType = 'NORMAL';

    if (!newVehicle.assignmentHistory) newVehicle.assignmentHistory = [];
    newVehicle.assignmentHistory.unshift({
      driver: driver.name,
      shiftType: assignmentType === 'temporary' ? `Temporary Duty (${durationDays} Days)` : '24-Hour Dedicated',
      fromDate: new Date().toLocaleDateString('en-GB'),
      toDate: assignmentType === 'temporary' ? `Scheduled ${durationDays}d` : 'Present',
      handoverKm: startOdometer || newVehicle.odometer || '0 km',
      status: 'Active',
      reason
    });

    // 5. Update Old Vehicle in fleet.json (if driver had one)
    if (prevVehicleOfDriver && prevVehicleOfDriver.registration) {
      const oldVeh = findVehicle(fleetData.vehicles, prevVehicleOfDriver.registration);
      if (oldVeh && oldVeh !== newVehicle) {
        if (oldVehicleAction === 'workshop') {
          oldVeh.status = 'At Workshop';
          oldVeh.driver = 'Unassigned';
          oldVeh.driverStatus = 'Scheduled for Service';
          oldVeh.nextAction = 'Job Card Service Check';
          oldVeh.actionType = 'JOB_CARD';
          oldVeh.notes = `${oldVeh.notes || ''} [Temp swap for driver ${driver.name}: Old car moved to workshop - ${new Date().toLocaleDateString('en-IN')}]`;
        } else {
          // Default: Yard reserve / available pool
          oldVeh.status = 'Ready to Deploy';
          oldVeh.driver = 'Unassigned';
          oldVeh.driverPhone = '—';
          oldVeh.driverStatus = 'Available in Yard (Temporary Reserve)';
          oldVeh.location = 'Sikhar Hub Central Yard';
          oldVeh.nextAction = 'Put on Road';
          oldVeh.actionType = 'PUT_ON_ROAD';
          oldVeh.notes = `${oldVeh.notes || ''} [Duty swap: ${driver.name} temporarily allocated ${newVehicle.registration} for ${durationDays} days. Car reserved in yard.]`;
        }
      }
    }

    // 6. Save in assignments.json
    if (!assignmentsData.activeAssignments) assignmentsData.activeAssignments = [];
    // If driver already had an active assignment, move it to history
    assignmentsData.activeAssignments = assignmentsData.activeAssignments.filter(a => {
      if (a.driverId === driver.id && a.status === 'Active') {
        a.status = 'Superseded';
        a.supersededAt = new Date().toISOString();
        if (!assignmentsData.history) assignmentsData.history = [];
        assignmentsData.history.unshift(a);
        return false;
      }
      return true;
    });

    assignmentsData.activeAssignments.unshift(newAssignment);

    // Save all stores
    writeJson(ASSIGNMENTS_FILE, assignmentsData);
    writeJson(DRIVERS_FILE, driversData);
    writeJson(FLEET_FILE, fleetData);

    return res.status(201).json({
      success: true,
      message: `Successfully assigned ${newVehicle.model} (${newVehicle.registration}) to ${driver.name} for ${durationDays} day(s).`,
      assignment: newAssignment
    });
  } catch (error) {
    console.error('Assignment creation failed:', error);
    return res.status(500).json({ success: false, message: 'Failed to process vehicle assignment.' });
  }
});

// POST /api/assignments/:id/revert - Check-in temporary car and restore driver's original vehicle
router.post('/:id/revert', (req, res) => {
  try {
    const { id } = req.params;
    const { returnOdometer, returnNotes = 'Temporary duty finished, car returned to yard in good condition.' } = req.body;

    const assignmentsData = readJson(ASSIGNMENTS_FILE, { activeAssignments: [], history: [] });
    const driversData = readJson(DRIVERS_FILE, { summary: {}, drivers: [] });
    const fleetData = readJson(FLEET_FILE, { summary: {}, vehicles: [] });

    const asgIndex = (assignmentsData.activeAssignments || []).findIndex(a => a.id === id);
    if (asgIndex === -1) {
      return res.status(404).json({ success: false, message: 'Active assignment record not found.' });
    }

    const assignment = assignmentsData.activeAssignments[asgIndex];
    assignment.status = 'Completed';
    assignment.returnedAt = new Date().toISOString();
    assignment.returnNotes = returnNotes;
    if (returnOdometer) assignment.assignedVehicle.endOdometer = returnOdometer;

    // Remove from activeAssignments, move to history
    assignmentsData.activeAssignments.splice(asgIndex, 1);
    if (!assignmentsData.history) assignmentsData.history = [];
    assignmentsData.history.unshift(assignment);

    const restored = restoreOriginalVehicle(assignment, driversData, fleetData, { returnOdometer });

    writeJson(ASSIGNMENTS_FILE, assignmentsData);
    writeJson(DRIVERS_FILE, driversData);
    writeJson(FLEET_FILE, fleetData);

    return res.json({
      success: true,
      message: `Assignment successfully completed. ${restored ? `${assignment.driverName} restored to original vehicle (${restored}).` : `${assignment.driverName} has no original vehicle to return to and is now on standby.`}`,
      assignment
    });
  } catch (error) {
    console.error('Failed to revert assignment:', error);
    return res.status(500).json({ success: false, message: 'Failed to revert vehicle assignment.' });
  }
});

// POST /api/assignments/:id/extend - Extend temporary allocation duration
router.post('/:id/extend', (req, res) => {
  try {
    const { id } = req.params;
    const { additionalDays = 1, newEndDate, extendReason = 'Duty extended upon client request' } = req.body;

    const assignmentsData = readJson(ASSIGNMENTS_FILE, { activeAssignments: [], history: [] });
    const driversData = readJson(DRIVERS_FILE, { summary: {}, drivers: [] });

    const assignment = (assignmentsData.activeAssignments || []).find(a => a.id === id);
    if (!assignment) {
      return res.status(404).json({ success: false, message: 'Active assignment not found.' });
    }

    const currentEnd = new Date(assignment.endDate);
    let nextEnd;
    if (newEndDate) {
      nextEnd = new Date(newEndDate);
      if (Number.isNaN(nextEnd.getTime())) {
        return res.status(400).json({ success: false, message: 'Please enter a valid end date.' });
      }
    } else {
      nextEnd = new Date(currentEnd.getTime() + (Number(additionalDays) || 1) * 24 * 60 * 60 * 1000);
    }

    const addedDays = newEndDate
      ? Math.max(0, Math.round((nextEnd - currentEnd) / 86400000))
      : Number(additionalDays) || 1;
    assignment.durationDays = (Number(assignment.durationDays) || 0) + addedDays;
    assignment.endDate = nextEnd.toISOString();
    assignment.notes = `${assignment.notes || ''} [Extended by +${addedDays}d on ${new Date().toLocaleDateString('en-IN')}: ${extendReason}]`;

    // Also update driver's temporaryAssignment if present
    const driver = driversData.drivers.find(d => d.id === assignment.driverId);
    if (driver && driver.temporaryAssignment) {
      driver.temporaryAssignment.durationDays = assignment.durationDays;
      driver.temporaryAssignment.endDate = assignment.endDate;
    }

    writeJson(ASSIGNMENTS_FILE, assignmentsData);
    writeJson(DRIVERS_FILE, driversData);

    return res.json({
      success: true,
      message: `Assignment duration extended by +${addedDays} day(s). New expiry: ${nextEnd.toLocaleDateString('en-GB')}.`,
      assignment
    });
  } catch (error) {
    console.error('Failed to extend assignment:', error);
    return res.status(500).json({ success: false, message: 'Failed to extend assignment.' });
  }
});

export default router;
