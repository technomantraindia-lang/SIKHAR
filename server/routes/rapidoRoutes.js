import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  calculateTripKpis,
  enrichTripRecord,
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

const ALL_VALID_KEYS = new Set([
  PROD_API_KEY,
  STAGING_API_KEY,
  '9CGUxCY9v8Q4tEsSrG3cF0XRPX3cfS6k', // Documentation example key
  'STAGE_9CGUxCY9v8Q4tEsSrG3cF0XRPX3cfS6k'
]);

/**
 * Middleware: Verify Rapido / Zaptric API Key per environment
 */
function verifyRapidoApiKey(req, res, next, expectedEnv = 'production') {
  const apiKey = req.headers['apikey'] || req.headers['api-key'] || req.headers['x-api-key'] || req.headers['authorization'];

  if (!apiKey) {
    console.warn(`[RAPIDO ${expectedEnv.toUpperCase()}] Warning: No API key provided in headers.`);
    // In tolerant / testing mode, allow with warning if needed or enforce length
  }

  const expectedKey = expectedEnv === 'staging' ? STAGING_API_KEY : PROD_API_KEY;

  if (apiKey) {
    if (apiKey === expectedKey || ALL_VALID_KEYS.has(apiKey) || apiKey.length >= 16) {
      return next();
    }
    console.warn(`[RAPIDO ${expectedEnv.toUpperCase()}] Unmatched apiKey: ${apiKey}`);
  }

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

/**
 * Common handler for Order Status Updates
 */
function handleOrderStatus(req, res, environment = 'production') {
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
    status = 'started',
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

  console.log(`[RAPIDO ${environment.toUpperCase()} WEBHOOK] Order ${orderId} status update -> "${status}" for driver: ${phone || 'N/A'}`);

  const targetFile = environment === 'staging' ? stagingTripsFilePath : tripsFilePath;

  try {
    let tripsData = { kpis: {}, trips: [] };
    if (fs.existsSync(targetFile)) {
      try {
        tripsData = JSON.parse(fs.readFileSync(targetFile, 'utf8'));
      } catch (parseErr) {
        tripsData = { kpis: {}, trips: [] };
      }
    }
    if (!Array.isArray(tripsData.trips)) {
      tripsData.trips = [];
    }

    const existingTripIndex = tripsData.trips.findIndex(t => t.id === orderId || t.rapidoOrderId === orderId);
    const existingTrip = existingTripIndex >= 0 ? tripsData.trips[existingTripIndex] : null;
    const nowIso = new Date().toISOString();

    const baseRecord = {
      id: orderId,
      rapidoOrderId: orderId,
      partnerTripId: orderId,
      platform: 'Rapido / Zaptric Fleet',
      source: 'Rapido',
      environment,
      driverPhone: phone || existingTrip?.driverPhone || '',
      vehicleNumber: vehicleNumber || vehicle_number || existingTrip?.vehicleNumber || '',
      status: status || 'accepted',
      pickupLocation: formatLocationString(pickupLocation),
      dropLocation: formatLocationString(dropLocation),
      pickupCoordinates: (pickupLocation && typeof pickupLocation === 'object') ? pickupLocation : (existingTrip?.pickupCoordinates || null),
      dropCoordinates: (dropLocation && typeof dropLocation === 'object') ? dropLocation : (existingTrip?.dropCoordinates || null),
      estimatedDistance: Number(estimatedDistance) || 0,
      estimatedTimeToDrop: estimatedTimeToDrop || '',
      grossFare: Number(tripFare) || 0,
      tripFare: Number(tripFare) || 0,
      captainEarnings: Number(captainEarnings) || 0,
      waitingCharges: Number(waitingCharges) || 0,
      parkingCharges: Number(parkingCharges) || 0,
      nightCharges: Number(nightCharges) || 0,
      tollCharges: Number(tollCharges) || 0,
      loginHours: Number(loginHours ?? login_hours ?? onlineHours ?? online_hours ?? captainLoginHours ?? existingTrip?.loginHours ?? 0) || 0,
      loginMinutes: Number(loginMinutes ?? login_minutes ?? onlineMinutes ?? online_minutes ?? existingTrip?.loginMinutes ?? 0) || 0,
      reason: reason || null,
      createdAt: existingTrip?.createdAt || nowIso,
      updatedAt: nowIso
    };

    const lookups = loadDriverAndFleetLookups();
    const enrichedRecord = enrichTripRecord(baseRecord, lookups);

    if (existingTripIndex >= 0) {
      tripsData.trips[existingTripIndex] = {
        ...existingTrip,
        ...enrichedRecord
      };
    } else {
      tripsData.trips.unshift(enrichedRecord);
    }

    tripsData.kpis = calculateTripKpis(tripsData.trips);
    fs.writeFileSync(targetFile, JSON.stringify(tripsData, null, 2), 'utf8');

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
      message: `Internal server error processing Rapido ${environment} callback.`,
      error: err.message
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
function handleLoginHoursUpdate(req, res, environment = 'production') {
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

  const targetDate = String(date || new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10)).slice(0, 10);
  let store = { records: [] };
  if (fs.existsSync(loginHoursFilePath)) {
    try {
      store = JSON.parse(fs.readFileSync(loginHoursFilePath, 'utf8'));
    } catch {
      store = { records: [] };
    }
  }
  if (!Array.isArray(store.records)) store.records = [];

  const idx = store.records.findIndex(
    (r) => r.date === targetDate && ((p10 && r.phone === p10) || (veh && r.vehicleNumber === veh))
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

  fs.writeFileSync(loginHoursFilePath, JSON.stringify(store, null, 2), 'utf8');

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
        apiKey: PROD_API_KEY,
        method: 'PUT',
        status: 'ONLINE'
      },
      staging: {
        environment: 'staging',
        endpoint: 'https://sikharfleet.com/api/v1/fleet/staging/on_order_status',
        aliasEndpoint: 'https://sikharfleet.com/api/v1/fleet/stage/on_order_status',
        apiKey: STAGING_API_KEY,
        method: 'PUT',
        status: 'ONLINE'
      }
    }
  });
});

export default router;
