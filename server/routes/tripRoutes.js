import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { getTodayDateOnly } from '../utils/dates.js';
import { matchesDriver } from '../utils/driverMatch.js';
import { nextSequence, uniqueSuffix } from '../utils/ids.js';
import { readJsonFile, writeJsonFile } from '../utils/jsonStore.js';
import { createTicket } from '../utils/tickets.js';
import {
  calculateTripKpis,
  classifyTripStatus,
  enrichTripRecord,
  enrichTripsCollection,
  loadDriverAndFleetLookups,
  resolveDailySlabSplit
} from '../utils/tripNormalization.js';

const router = express.Router();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const tripsDataPath = path.join(__dirname, '../data/trips.json');
const escalationsDataPath = path.join(__dirname, '../data/escalations.json');
const driversDataPath = path.join(__dirname, '../data/drivers.json');

function nextTripId(trips) {
  const sequence = nextSequence(trips.map(t => t.id), /^TRP-\d{4}-\d{2}-(\d+)$/);
  return `TRP-${getTodayDateOnly().slice(0, 7)}-${String(sequence).padStart(4, '0')}`;
}

// Helper to read data safely
function getTripsData() {
  return readJsonFile(tripsDataPath, { kpis: {}, trips: [] });
}

// Helper to write data safely
function saveTripsData(data) {
  writeJsonFile(tripsDataPath, data);
}

// Helper to recalculate KPIs
function updateKpiCounts(data) {
  const enriched = enrichTripsCollection(data.trips || []);
  data.kpis = calculateTripKpis(enriched);
}

// GET /api/trips - List trips with filters & KPIs
router.get('/', (req, res) => {
  try {
    const data = getTripsData();
    const lookups = loadDriverAndFleetLookups();
    const enrichedTrips = enrichTripsCollection(data.trips || [], lookups);
    const { status, source, search, vehicle, driver } = req.query;

    let filtered = [...enrichedTrips];

    // Status filter
    if (status && status !== 'all') {
      const s = status.toLowerCase().trim();
      filtered = filtered.filter(t => {
        const cat = classifyTripStatus(t.status);
        if (s === 'live') return cat === 'live';
        if (s === 'completed') return cat === 'completed';
        if (s.includes('cancel')) return cat === 'cancelled';
        if (s.includes('disput')) return cat === 'disputed';
        return (t.status || '').toLowerCase() === s;
      });
    }

    // Source filter (Platform)
    if (source && source !== 'all') {
      filtered = filtered.filter(t => (t.source || '').toLowerCase() === source.toLowerCase());
    }

    // Vehicle filter
    if (vehicle && vehicle !== 'all') {
      const v = vehicle.toUpperCase().replace(/\s+/g, '');
      filtered = filtered.filter(t => (t.vehicle || '').toUpperCase().replace(/\s+/g, '').includes(v));
    }

    // Driver filter
    if (driver && driver !== 'all') {
      const d = driver.toLowerCase();
      filtered = filtered.filter(t =>
        (t.driver || '').toLowerCase().includes(d) ||
        (t.driverPhone || '').toLowerCase().includes(d)
      );
    }

    // Text search (Trip ID, Partner ID, Driver, Phone, Vehicle, Locations)
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      filtered = filtered.filter(t =>
        (t.id && t.id.toLowerCase().includes(q)) ||
        (t.partnerTripId && t.partnerTripId.toLowerCase().includes(q)) ||
        (t.rapidoOrderId && t.rapidoOrderId.toLowerCase().includes(q)) ||
        (t.driver && t.driver.toLowerCase().includes(q)) ||
        (t.driverPhone && t.driverPhone.toLowerCase().includes(q)) ||
        (t.vehicle && t.vehicle.toLowerCase().includes(q)) ||
        (t.pickupLocation && String(t.pickupLocation).toLowerCase().includes(q)) ||
        (t.dropLocation && String(t.dropLocation).toLowerCase().includes(q))
      );
    }

    const kpis = calculateTripKpis(enrichedTrips);

    res.json({
      success: true,
      kpis,
      total: filtered.length,
      trips: filtered
    });
  } catch (err) {
    console.error('Error fetching trips:', err);
    res.status(500).json({ success: false, message: 'Internal server error while fetching trips' });
  }
});

// GET /api/trips/:id - Single trip detail
router.get('/:id', (req, res) => {
  try {
    const data = getTripsData();
    const rawTrip = data.trips.find(t => t.id === req.params.id);
    if (!rawTrip) {
      return res.status(404).json({ success: false, message: 'Trip not found' });
    }
    const trip = enrichTripsCollection(data.trips || [], loadDriverAndFleetLookups()).find(t => t.id === req.params.id);
    res.json({ success: true, trip });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/trips - Log a manual or direct trip
router.post('/', (req, res) => {
  try {
    const data = getTripsData();
    const body = req.body;

    if (!body.vehicle || !body.driver) {
      return res.status(400).json({ success: false, message: 'Vehicle and Driver are required' });
    }

    const newId = nextTripId(data.trips);

    const grossFare = Number(body.grossFare) || 0;
    const tollTax = Number(body.tollTax) || 0;
    const partnerFee = Number(body.partnerFee) || 0;
    const netFare = Math.max(0, grossFare - tollTax - partnerFee);

    const splitType = body.splitType || 'Daily Earning Slabs';
    let driverShare = 0;
    let sikharShare = 0;

    if (String(splitType).toLowerCase().includes('fixed lease')) {
      driverShare = netFare;
      sikharShare = 0;
    } else {
      const resolved = resolveDailySlabSplit(grossFare || netFare);
      driverShare = Number((netFare * (resolved.driverPercent / 100)).toFixed(2));
      sikharShare = Number((netFare - driverShare).toFixed(2));
    }

    const newTrip = {
      id: newId,
      partnerTripId: body.partnerTripId || `DIR-${uniqueSuffix()}`,
      source: body.source || 'Direct / Sikhar',
      vehicle: (body.vehicle || '').toUpperCase().trim(),
      vehicleModel: body.vehicleModel || 'TATA TIGOR EV XPRESS T',
      driver: String(body.driver).trim(),
      driverPhone: body.driverPhone || '',
      pickupLocation: body.pickupLocation || 'Sikhar Hub Central Yard, Gurgaon',
      dropLocation: body.dropLocation || 'Cyber Hub, DLF Phase 2, Gurgaon',
      startTime: body.startTime || new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }),
      endTime: body.status === 'Completed' ? (body.endTime || new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })) : '—',
      duration: body.duration || (body.status === 'Live' ? 'In Transit' : '30m'),
      distanceKm: Number(body.distanceKm) || 10.0,
      status: body.status || 'Live',
      grossFare: grossFare,
      tollTax: tollTax,
      partnerFee: partnerFee,
      netFare: netFare,
      splitType: splitType,
      driverShare: driverShare,
      sikharShare: sikharShare,
      settlementStatus: body.status === 'Completed' ? 'Credited to Wallet' : 'Pending',
      telematics: {
        avgSpeed: body.avgSpeed || '30 km/h',
        maxSpeed: body.maxSpeed || '55 km/h',
        startBattery: body.startBattery || '95%',
        endBattery: body.endBattery || '88%',
        batteryConsumed: body.batteryConsumed || '7%',
        startOdo: body.startOdo || '0 km',
        endOdo: body.endOdo || `${Number(body.distanceKm || 10)} km`
      },
      notes: body.notes || 'Manually logged by fleet operations team.'
    };

    data.trips.unshift(newTrip);
    updateKpiCounts(data);
    saveTripsData(data);

    res.status(201).json({
      success: true,
      message: 'Trip logged successfully',
      trip: newTrip,
      kpis: data.kpis
    });
  } catch (err) {
    console.error('Error logging trip:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/trips/import - Batch import from statement / CSV simulation
router.post('/import', (req, res) => {
  try {
    const data = getTripsData();
    const importedList = req.body.trips;

    if (!Array.isArray(importedList) || importedList.length === 0) {
      return res.status(400).json({ success: false, message: 'Valid array of trips is required for import' });
    }

    let addedCount = 0;
    let skippedCount = 0;
    const knownPartnerIds = new Set(data.trips.map(t => t.partnerTripId).filter(Boolean));
    const nowStr = new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

    importedList.forEach((item) => {
      // Rows without a vehicle, driver or fare cannot be billed, and a statement may be imported twice.
      if (!item?.vehicle || !item.driver || !(Number(item.grossFare) > 0) || knownPartnerIds.has(item.partnerTripId)) {
        skippedCount++;
        return;
      }
      if (item.partnerTripId) knownPartnerIds.add(item.partnerTripId);
      const grossFare = Number(item.grossFare);
      const tollTax = Number(item.tollTax) || 0;
      const partnerFee = Number(item.partnerFee) || 0;
      const netFare = Math.max(0, grossFare - tollTax - partnerFee);
      const splitType = item.splitType || 'Daily Earning Slabs';
      const isFixed = String(splitType).toLowerCase().includes('fixed lease');
      const resolved = resolveDailySlabSplit(grossFare || netFare);
      const driverShare = isFixed ? netFare : Number((netFare * (resolved.driverPercent / 100)).toFixed(2));
      const sikharShare = isFixed ? 0 : Number((netFare - driverShare).toFixed(2));

      const formatted = {
        id: nextTripId(data.trips),
        partnerTripId: item.partnerTripId || `RPD-${uniqueSuffix()}`,
        source: item.source || 'Rapido',
        vehicle: String(item.vehicle).toUpperCase().trim(),
        vehicleModel: item.vehicleModel || 'TATA TIGOR EV XPRESS T',
        driver: String(item.driver).trim(),
        driverPhone: item.driverPhone || '',
        pickupLocation: item.pickupLocation || 'Cyber City, Gurgaon',
        dropLocation: item.dropLocation || 'Aerocity, New Delhi',
        startTime: item.startTime || nowStr,
        endTime: item.endTime || nowStr,
        duration: item.duration || '35m',
        distanceKm: Number(item.distanceKm) || 12.5,
        status: item.status || 'Completed',
        grossFare: grossFare,
        tollTax: tollTax,
        partnerFee: partnerFee,
        netFare: netFare,
        splitType: splitType,
        driverShare: driverShare,
        sikharShare: sikharShare,
        settlementStatus: 'Credited to Wallet',
        telematics: {
          avgSpeed: '32 km/h',
          maxSpeed: '58 km/h',
          startBattery: '90%',
          endBattery: '84%',
          batteryConsumed: '6%',
          startOdo: '—',
          endOdo: '—'
        },
        notes: item.notes || 'Imported via Partner Settlement Reconciliation Statement.'
      };

      data.trips.unshift(formatted);
      addedCount++;
    });

    updateKpiCounts(data);
    saveTripsData(data);

    res.json({
      success: true,
      message: `Successfully imported and reconciled ${addedCount} partner trips.${skippedCount ? ` ${skippedCount} skipped (already imported or missing vehicle, driver or fare).` : ''}`,
      kpis: data.kpis
    });
  } catch (err) {
    console.error('Error importing trips:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// PATCH /api/trips/:id/status - Update trip status (e.g. Complete, Cancel, Dispute)
router.patch('/:id/status', (req, res) => {
  try {
    const data = getTripsData();
    const trip = data.trips.find(t => t.id === req.params.id);

    if (!trip) {
      return res.status(404).json({ success: false, message: 'Trip not found' });
    }

    const { status, notes, settlementStatus } = req.body;

    if (status) {
      trip.status = status;
      if (status === 'Completed' && (trip.endTime === '—' || !trip.endTime)) {
        trip.endTime = new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
        trip.duration = String(trip.duration || '').replace('In Transit', '').replace(/[()]/g, '').trim() || '35m';
      }
    }

    if (settlementStatus) {
      trip.settlementStatus = settlementStatus;
    }

    if (notes) {
      trip.notes = `${trip.notes ? trip.notes + ' · ' : ''}${notes}`;
    }

    updateKpiCounts(data);
    saveTripsData(data);

    res.json({
      success: true,
      message: `Trip ${trip.id} status updated to ${trip.status}`,
      trip,
      kpis: data.kpis
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/trips/:id/escalate - Seamlessly link a trip issue to Escalation Master
router.post('/:id/escalate', (req, res) => {
  try {
    const data = getTripsData();
    const trip = data.trips.find(t => t.id === req.params.id);

    if (!trip) {
      return res.status(404).json({ success: false, message: 'Trip not found' });
    }

    const { category, problem, priority } = req.body;

    const escData = readJsonFile(escalationsDataPath, { categories: [], tickets: [] });
    const drivers = readJsonFile(driversDataPath, { drivers: [] }).drivers || [];
    const newTicketId = createTicket(escData, {
      driver: trip.driver || 'Unknown driver',
      driverId: drivers.find(d => matchesDriver(d, { driverPhone: trip.driverPhone, driver: trip.driver }))?.id,
      driverPhone: trip.driverPhone,
      vehicle: trip.vehicle || trip.vehicleNumber,
      vehicleModel: trip.vehicleModel,
      category: category || 'Payment / Earnings',
      priority: priority || 'P2',
      team: 'Driver Support',
      problem: problem || `Disputed fare and settlement for Trip ${trip.id} (${trip.partnerTripId}). Pickup: ${trip.pickupLocation} → Drop: ${trip.dropLocation}.`,
      impact: 'Driver wallet settlement on hold pending dispute resolution.',
      location: String(trip.pickupLocation || ''),
      source: 'Trips Control Tower',
      linkedRecords: { trip: trip.id }
    }).id;
    writeJsonFile(escalationsDataPath, escData);

    // Update trip status
    trip.status = 'Disputed';
    trip.settlementStatus = 'Disputed';
    trip.notes = `${trip.notes ? trip.notes + ' · ' : ''}Escalation ticket ${newTicketId} opened.`;

    updateKpiCounts(data);
    saveTripsData(data);

    res.json({
      success: true,
      message: `Escalation ${newTicketId} created successfully for Trip ${trip.id}`,
      escalationId: newTicketId,
      trip
    });
  } catch (err) {
    console.error('Error creating trip escalation:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

export default router;
