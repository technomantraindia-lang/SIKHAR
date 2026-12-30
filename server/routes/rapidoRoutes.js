import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { getTodayDateOnly, toDateOnly } from '../utils/dates.js';
import { readJsonFile, writeJsonFile } from '../utils/jsonStore.js';
import {
  buildDailyTripCollections,
  calculateTripKpis,
  classifyTripStatus,
  enrichTripRecord,
  enrichTripsCollection,
  loadDriverAndFleetLookups
} from '../utils/tripNormalization.js';

const router = express.Router();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const tripsFilePath = path.join(__dirname, '../data/trips.json');
const stagingTripsFilePath = path.join(__dirname, '../data/trips-staging.json');
const loginHoursFilePath = path.join(__dirname, '../data/rapido-login-hours.json');

// Rapido / Zaptric Authorized API Keys for Staging and Production
const PROD_API_KEY = process.env.RAPIDO_API_KEY_PROD || 'AGVvQ0JAWYCIThN7N4JFRbJcm9oDOSc3';
const STAGING_API_KEY = process.env.RAPIDO_API_KEY_STAGE || 'STAGE_9CGUxCY9v8Q4tEsSrG3cF0XRPX3';

const EXAMPLE_KEYS = [
  '9CGUxCY9v8Q4tEsSrG3cF0XRPX3cfS6k', // Documentation example key
  'STAGE_9CGUxCY9v8Q4tEsSrG3cF0XRPX3cfS6k'
];

/**
 * Middleware: Verify Rapido / Zaptric API Key per environment
 */
function verifyRapidoApiKey(req, res, next, expectedEnv = 'production') {
  const header = req.headers['apikey'] || req.headers['api-key'] || req.headers['x-api-key'] || req.headers['authorization'] || '';
  const apiKey = String(header).replace(/^Bearer\s+/i, '').trim();
  const accepted = expectedEnv === 'staging' ? [STAGING_API_KEY, ...EXAMPLE_KEYS] : [PROD_API_KEY];
  if (apiKey && accepted.includes(apiKey)) return next();

  if (process.env.RAPIDO_ENFORCE_API_KEY === 'true') {
    return res.status(401).json({ success: false, message: 'A valid API key is required.' });
  }
  console.warn(`[RAPIDO ${expectedEnv.toUpperCase()}] Accepted a request ${apiKey ? 'with an unknown' : 'without an'} API key. Set RAPIDO_ENFORCE_API_KEY=true to refuse these.`);
  next();
}

function formatLocationString(loc) {
  if (!loc) return '—';
  if (typeof loc === 'string') return loc;
  if (typeof loc === 'object') {
    if (loc.lat && loc.lng) return `${loc.lat}, ${loc.lng}`;
    const vals = Object.values(loc).filter(Boolean);
    return vals.length ? vals.join(', ') : 'GPS Location';
  }
  return String(loc);
}

// The /staging/api base address is always staging, whatever the rest of the path says.
function environmentOf(req, environment) {
  return req.baseUrl.toLowerCase().startsWith('/staging') ? 'staging' : environment;
}

/**
 * Common handler for Order Status Updates
 */
function handleOrderStatus(req, res, requestedEnvironment = 'production') {
  const environment = environmentOf(req, requestedEnvironment);
  // Extract orderId from URL param, JSON body (camelCase or snake_case)
  const orderId = req.params.orderId || req.body?.orderId || req.body?.order_id || `ORD-${Date.now()}`;
  const {
    phone,
    vehicleNumber,
    vehicle_number,
    pickupLocation,
    dropLocation,
    estimatedDistance,
    estimatedTimeToDrop,
    status: reportedStatus,
    tripFare,
    reason,
    captainEarnings,
    waitingCharges,
    parkingCharges,
    nightCharges,
    tollCharges,
    loginHours,
    login_hours,
    onlineHours,
    online_hours,
    captainLoginHours,
    loginMinutes,
    login_minutes,
    onlineMinutes,
    online_minutes
  } = req.body || {};

  const targetFile = environment === 'staging' ? stagingTripsFilePath : tripsFilePath;

  try {
    const tripsData = readJsonFile(targetFile, { kpis: {}, trips: [] });
    if (!Array.isArray(tripsData.trips)) {
      tripsData.trips = [];
    }

    const existingTripIndex = tripsData.trips.findIndex(t => t.id === orderId || t.rapidoOrderId === orderId);
    const existingTrip = existingTripIndex >= 0 ? tripsData.trips[existingTripIndex] : null;
    const nowIso = new Date().toISOString();

    // Updates can be partial or arrive late: keep what is already known, and never reopen a finished trip.
    let status = reportedStatus || existingTrip?.status || 'started';
    if (existingTrip && classifyTripStatus(existingTrip.status) === 'completed' && classifyTripStatus(status) === 'live') {
      status = existingTrip.status;
    }
    const amountOf = (value, key) => Number(value ?? existingTrip?.[key]) || 0;
    const fare = amountOf(tripFare, 'tripFare') || Number(existingTrip?.grossFare) || 0;

    const baseRecord = {
      id: orderId,
      rapidoOrderId: orderId,
      partnerTripId: orderId,
      platform: 'Rapido / Zaptric Fleet',
      source: 'Rapido',
      environment,
      driverPhone: phone || existingTrip?.driverPhone || '',
      vehicleNumber: vehicleNumber || vehicle_number || existingTrip?.vehicleNumber || '',
      status,
      pickupLocation: pickupLocation ? formatLocationString(pickupLocation) : (existingTrip?.pickupLocation || '—'),
      dropLocation: dropLocation ? formatLocationString(dropLocation) : (existingTrip?.dropLocation || '—'),
      pickupCoordinates: (pickupLocation && typeof pickupLocation === 'object') ? pickupLocation : (existingTrip?.pickupCoordinates || null),
      dropCoordinates: (dropLocation && typeof dropLocation === 'object') ? dropLocation : (existingTrip?.dropCoordinates || null),
      estimatedDistance: amountOf(estimatedDistance, 'estimatedDistance'),
      estimatedTimeToDrop: estimatedTimeToDrop || existingTrip?.estimatedTimeToDrop || '',
      grossFare: fare,
      tripFare: fare,
      captainEarnings: amountOf(captainEarnings, 'captainEarnings'),
      waitingCharges: amountOf(waitingCharges, 'waitingCharges'),
      parkingCharges: amountOf(parkingCharges, 'parkingCharges'),
      nightCharges: amountOf(nightCharges, 'nightCharges'),
      tollCharges: amountOf(tollCharges, 'tollCharges'),
      loginHours: Number(loginHours ?? login_hours ?? onlineHours ?? online_hours ?? captainLoginHours ?? existingTrip?.loginHours ?? 0) || 0,
      loginMinutes: Number(loginMinutes ?? login_minutes ?? onlineMinutes ?? online_minutes ?? existingTrip?.loginMinutes ?? 0) || 0,
      reason: reason || existingTrip?.reason || null,
      createdAt: existingTrip?.createdAt || nowIso,
      updatedAt: nowIso
    };

    const lookups = loadDriverAndFleetLookups();
    const previewList = existingTripIndex >= 0
      ? tripsData.trips.map((t, i) => (i === existingTripIndex ? { ...t, ...baseRecord } : t))
      : [baseRecord, ...tripsData.trips];
    const dailyTotals = buildDailyTripCollections(previewList, lookups);
    const enrichedRecord = enrichTripRecord(baseRecord, lookups, dailyTotals);

    if (existingTripIndex >= 0) {
      tripsData.trips[existingTripIndex] = {
        ...existingTrip,
        ...enrichedRecord
      };
    } else {
      tripsData.trips.unshift(enrichedRecord);
    }

    tripsData.kpis = calculateTripKpis(enrichTripsCollection(tripsData.trips, lookups));
    writeJsonFile(targetFile, tripsData);

    return res.status(200).json({
      success: true,
      environment,
      message: `[${environment.toUpperCase()}] Order ${orderId} status updated to '${status}' successfully.`,
      orderId,
      status,
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    console.error(`[RAPIDO ${environment.toUpperCase()} WEBHOOK ERROR]:`, err);
    return res.status(500).json({
      success: false,
      environment,
      message: `Internal server error processing Rapido ${environment} callback.`
    });
  }
}

// ==========================================
// 1. PRODUCTION ENDPOINTS
// Primary:   PUT /api/v1/fleet/on_order_status
// With ID:   PUT /api/v1/fleet/on_order_status/:orderId
// Aliases:   PUT /api/v1/fleet/prod/on_order_status
// ==========================================
router.put('/on_order_status', (req, res, next) => verifyRapidoApiKey(req, res, next, 'production'), (req, res) => handleOrderStatus(req, res, 'production'));
router.put('/on_order_status/:orderId', (req, res, next) => verifyRapidoApiKey(req, res, next, 'production'), (req, res) => handleOrderStatus(req, res, 'production'));
router.put('/prod/on_order_status', (req, res, next) => verifyRapidoApiKey(req, res, next, 'production'), (req, res) => handleOrderStatus(req, res, 'production'));
router.put('/prod/on_order_status/:orderId', (req, res, next) => verifyRapidoApiKey(req, res, next, 'production'), (req, res) => handleOrderStatus(req, res, 'production'));

// ==========================================
// 2. STAGING ENDPOINTS
// Primary:   PUT /api/v1/fleet/staging/on_order_status
// With ID:   PUT /api/v1/fleet/staging/on_order_status/:orderId
// Aliases:   PUT /api/v1/fleet/stage/on_order_status
// ==========================================
router.put('/staging/on_order_status', (req, res, next) => verifyRapidoApiKey(req, res, next, 'staging'), (req, res) => handleOrderStatus(req, res, 'staging'));
router.put('/staging/on_order_status/:orderId', (req, res, next) => verifyRapidoApiKey(req, res, next, 'staging'), (req, res) => handleOrderStatus(req, res, 'staging'));
router.put('/stage/on_order_status', (req, res, next) => verifyRapidoApiKey(req, res, next, 'staging'), (req, res) => handleOrderStatus(req, res, 'staging'));
router.put('/stage/on_order_status/:orderId', (req, res, next) => verifyRapidoApiKey(req, res, next, 'staging'), (req, res) => handleOrderStatus(req, res, 'staging'));

/**
 * Store API-reported daily captain login hours (production & staging)
 */
function handleLoginHoursUpdate(req, res, requestedEnvironment = 'production') {
  const environment = environmentOf(req, requestedEnvironment);
  const {
    phone,
    vehicleNumber,
    vehicle_number,
    date,
    loginHours,
    login_hours,
    onlineHours,
    online_hours,
    captainLoginHours,
    loginMinutes,
    login_minutes,
    onlineMinutes,
    online_minutes
  } = req.body || {};

  const hoursVal = Number(loginHours ?? login_hours ?? onlineHours ?? online_hours ?? captainLoginHours ?? 0) || 0;
  const minsVal = Number(loginMinutes ?? login_minutes ?? onlineMinutes ?? online_minutes ?? 0) || 0;
  const totalMinutes = minsVal > 0 ? Math.round(minsVal) : Math.round(hoursVal * 60);
  const p10 = String(phone || '').replace(/\D/g, '').slice(-10);
  const veh = String(vehicleNumber || vehicle_number || '').trim().toUpperCase();

  if ((!p10 && !veh) || totalMinutes <= 0) {
    return res.status(400).json({
      success: false,
      message: 'Valid driver phone or vehicleNumber and positive loginHours/loginMinutes are required.'
    });
  }

  const targetDate = toDateOnly(date) || getTodayDateOnly();
  const store = readJsonFile(loginHoursFilePath, { records: [] });
  if (!Array.isArray(store.records)) store.records = [];

  const idx = store.records.findIndex(
    // Two captains can use one vehicle on the same day, so the vehicle only decides without a phone.
    (r) => r.date === targetDate && (r.environment || 'production') === environment &&
      (p10 && r.phone ? r.phone === p10 : Boolean(veh && r.vehicleNumber === veh))
  );
  const record = {
    date: targetDate,
    phone: p10,
    vehicleNumber: veh,
    loginMinutes: totalMinutes,
    loginHours: Math.round((totalMinutes / 60) * 100) / 100,
    environment,
    updatedAt: new Date().toISOString()
  };

  if (idx >= 0) store.records[idx] = record;
  else store.records.unshift(record);

  writeJsonFile(loginHoursFilePath, store);

  return res.status(200).json({
    success: true,
    environment,
    message: 'Rapido login hours recorded from API.',
    data: record
  });
}

router.put('/login_hours', (req, res, next) => verifyRapidoApiKey(req, res, next, 'production'), (req, res) => handleLoginHoursUpdate(req, res, 'production'));
router.post('/login_hours', (req, res, next) => verifyRapidoApiKey(req, res, next, 'production'), (req, res) => handleLoginHoursUpdate(req, res, 'production'));
router.put('/staging/login_hours', (req, res, next) => verifyRapidoApiKey(req, res, next, 'staging'), (req, res) => handleLoginHoursUpdate(req, res, 'staging'));
router.post('/staging/login_hours', (req, res, next) => verifyRapidoApiKey(req, res, next, 'staging'), (req, res) => handleLoginHoursUpdate(req, res, 'staging'));

function maskKey(key) {
  return `${key.slice(0, 4)}…${key.slice(-4)}`;
}

/**
 * GET /api/v1/fleet/integration-status
 * Health & configuration inspection for Rapido integration
 */
router.get('/integration-status', (req, res) => {
  res.json({
    success: true,
    platform: 'Rapido / Zaptric Fleet API Gateway',
    version: '2.0.0',
    status: 'ACTIVE',
    serverIp: '147.93.101.51',
    hostname: 'https://sikharfleet.com',
    environments: {
      production: {
        environment: 'production',
        endpoint: 'https://sikharfleet.com/api/v1/fleet/on_order_status',
        aliasEndpoint: 'https://sikharfleet.com/api/v1/fleet/prod/on_order_status',
        apiKey: maskKey(PROD_API_KEY),
        method: 'PUT',
        status: 'ONLINE'
      },
      staging: {
        environment: 'staging',
        endpoint: 'https://sikharfleet.com/api/v1/fleet/staging/on_order_status',
        aliasEndpoint: 'https://sikharfleet.com/api/v1/fleet/stage/on_order_status',
        apiKey: maskKey(STAGING_API_KEY),
        method: 'PUT',
        status: 'ONLINE'
      }
    }
  });
});

export default router;
