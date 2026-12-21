import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, '../data');

/**
 * Normalize phone numbers to their last 10 digits for reliable matching
 * across "+91 98101 23456" and "9810123456" formats.
 */
export function normalizePhone10(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

/**
 * Map both Sikhar manual statuses and Rapido webhook statuses into unified categories.
 */
export function classifyTripStatus(status) {
  const s = String(status || '').toLowerCase().trim();
  if (!s) return 'live';
  if (s.includes('disput')) return 'disputed';
  if (s.includes('cancel') || s === 'aborted' || s === 'reassigned') return 'cancelled';
  if (s === 'completed' || s === 'dropped') return 'completed';
  if (s === 'live' || s === 'accepted' || s === 'arrived' || s === 'started' || s === 'on_trip') return 'live';
  return 'live';
}

/**
 * Compute distance in KM cleanly.
 * Live Rapido callbacks send estimatedDistance already in KM (e.g. 2.55, 21.38),
 * whereas docs/staging samples send meters (e.g. 4000).
 */
export function computeDistanceKm(estimatedDistance, existingDistanceKm) {
  const est = Number(estimatedDistance);
  if (Number.isFinite(est) && est > 0) {
    const km = est > 250 ? est / 1000 : est;
    return Number(km.toFixed(2));
  }
  const existing = Number(existingDistanceKm);
  if (Number.isFinite(existing) && existing > 0) {
    return Number(existing.toFixed(2));
  }
  return 0;
}

function readJsonList(filename, rootKey) {
  try {
    const raw = fs.readFileSync(path.join(DATA_DIR, filename), 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.[rootKey]) ? parsed[rootKey] : []);
  } catch {
    return [];
  }
}

/**
 * Build lookup maps from drivers.json and fleet.json indexed by 10-digit phone and plate.
 */
export function loadDriverAndFleetLookups() {
  const drivers = readJsonList('drivers.json', 'drivers');
  const vehicles = readJsonList('fleet.json', 'vehicles');

  const driverByPhone = new Map();
  for (const d of drivers) {
    const phoneKey = normalizePhone10(d.phone || d.mobile);
    if (phoneKey) driverByPhone.set(phoneKey, d);
  }

  const fleetByPhone = new Map();
  const fleetByPlate = new Map();
  for (const v of vehicles) {
    const phoneKey = normalizePhone10(v.driverPhone);
    if (phoneKey) fleetByPhone.set(phoneKey, v);
    const plateKey = String(v.registration || v.id || '').toUpperCase().replace(/\s+/g, '');
    if (plateKey) fleetByPlate.set(plateKey, v);
  }

  return { driverByPhone, fleetByPhone, fleetByPlate };
}

function formatIstTimestamp(isoValue) {
  if (!isoValue) return '—';
  const dt = new Date(isoValue);
  if (Number.isNaN(dt.getTime())) return String(isoValue);
  return dt.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
}

/**
 * Enrich and normalize a trip record (preserving raw webhook properties while
 * ensuring consistent fields for Trips Control Tower KPIs, filters, and UI cards).
 */
function extractVehiclePlate(val) {
  if (!val) return '';
  if (typeof val === 'object') {
    return String(val.registration || val.plate || val.vehicleNumber || '').trim();
  }
  return String(val).trim();
}

export function enrichTripRecord(trip, lookups = null) {
  if (!trip || typeof trip !== 'object') return trip;

  const tripPlate = extractVehiclePlate(trip.vehicle);

  const isRapidoWebhook =
    String(trip.platform || '').toLowerCase().includes('rapido') ||
    Boolean(trip.rapidoOrderId) ||
    String(trip.id || '').startsWith('RD') ||
    String(trip.id || '').startsWith('ORD-');

  if (!isRapidoWebhook) {
    return {
      ...trip,
      vehicle: tripPlate || extractVehiclePlate(trip.vehicleNumber) || 'Rapido Fleet',
      distanceKm: Number.isFinite(Number(trip.distanceKm)) ? Number(Number(trip.distanceKm).toFixed(2)) : 0
    };
  }

  const { driverByPhone, fleetByPhone, fleetByPlate } = lookups || loadDriverAndFleetLookups();
  const phoneKey = normalizePhone10(trip.driverPhone);
  const matchedDriver = phoneKey ? driverByPhone.get(phoneKey) : null;
  const driverVehiclePlate = extractVehiclePlate(matchedDriver?.vehicle);
  const rawPlate = String(extractVehiclePlate(trip.vehicleNumber) || tripPlate || driverVehiclePlate || '').toUpperCase().replace(/\s+/g, '');
  const matchedFleet = (rawPlate && fleetByPlate.get(rawPlate)) || (phoneKey && fleetByPhone.get(phoneKey)) || null;

  const category = classifyTripStatus(trip.status);
  const grossFare = Number(trip.grossFare ?? trip.tripFare ?? 0) || 0;
  const tollTax = Number(trip.tollTax ?? trip.tollCharges ?? 0) || 0;
  const partnerFee = Number(trip.partnerFee ?? 0) || 0;

  let netFare = Number(trip.netFare);
  let driverShare = Number(trip.driverShare);
  let sikharShare = Number(trip.sikharShare);

  if (!Number.isFinite(netFare) || !Number.isFinite(driverShare) || !Number.isFinite(sikharShare)) {
    if (category === 'cancelled') {
      netFare = 0;
      driverShare = 0;
      sikharShare = 0;
    } else {
      netFare = Number(Math.max(0, grossFare - tollTax - partnerFee).toFixed(2));
      const captainEarnings = Number(trip.captainEarnings) || 0;
      if (captainEarnings > 0) {
        driverShare = Number(captainEarnings.toFixed(2));
        sikharShare = Number(Math.max(0, netFare - driverShare).toFixed(2));
      } else {
        driverShare = Number((netFare * 0.75).toFixed(2));
        sikharShare = Number((netFare * 0.25).toFixed(2));
      }
    }
  }

  const distanceKm = computeDistanceKm(trip.estimatedDistance, trip.distanceKm);
  const startIso = trip.createdAt || trip.updatedAt;
  const endIso = category === 'live' ? null : trip.updatedAt;

  return {
    ...trip,
    partnerTripId: trip.partnerTripId || trip.rapidoOrderId || trip.id,
    source: trip.source || 'Rapido',
    vehicle: tripPlate || extractVehiclePlate(trip.vehicleNumber) || matchedFleet?.registration || driverVehiclePlate || 'Rapido Fleet',
    vehicleModel: trip.vehicleModel || matchedFleet?.model || matchedDriver?.vehicle?.model || 'Partner Fleet Vehicle',
    driver: trip.driver || matchedDriver?.name || matchedFleet?.driver || (trip.driverPhone ? `Captain (${trip.driverPhone})` : 'Rapido Captain'),
    driverPhone: trip.driverPhone || matchedDriver?.phone || matchedFleet?.driverPhone || '—',
    startTime: trip.startTime || formatIstTimestamp(startIso),
    endTime: trip.endTime || (endIso ? formatIstTimestamp(endIso) : '—'),
    duration: trip.duration || (category === 'live' ? 'In Transit' : category === 'cancelled' ? 'Cancelled' : 'Completed'),
    distanceKm,
    grossFare,
    tollTax,
    partnerFee,
    netFare,
    splitType: trip.splitType || (Number(trip.captainEarnings) > 0 ? 'Rapido Settlement' : 'Revenue Share (75/25)'),
    driverShare,
    sikharShare,
    settlementStatus: trip.settlementStatus || (category === 'completed' && Number(trip.captainEarnings) > 0 ? 'Settled' : category === 'cancelled' ? 'Cancelled' : 'Pending'),
    notes: trip.notes || (trip.reason ? `Reason: ${trip.reason}` : 'Live Rapido / Zaptric webhook feed')
  };
}

/**
 * Recompute unified KPI summary counts across both manual and Rapido webhook trips.
 */
export function calculateTripKpis(trips = []) {
  let liveTrips = 0;
  let completedTrips = 0;
  let cancelledTrips = 0;
  let disputedTrips = 0;
  let totalDistanceKm = 0;
  let grossRevenue = 0;
  let driverEarnings = 0;
  let sikharShare = 0;

  for (const t of trips) {
    const cat = classifyTripStatus(t.status);
    if (cat === 'live') liveTrips++;
    else if (cat === 'completed') completedTrips++;
    else if (cat === 'cancelled') cancelledTrips++;
    else if (cat === 'disputed') disputedTrips++;

    const dist = Number(t.distanceKm);
    if (Number.isFinite(dist) && dist > 0) totalDistanceKm += dist;

    if (cat !== 'cancelled') {
      grossRevenue += Number(t.grossFare ?? t.tripFare ?? 0) || 0;
    }
    driverEarnings += Number(t.driverShare) || 0;
    sikharShare += Number(t.sikharShare) || 0;
  }

  return {
    totalTrips: trips.length,
    liveTrips,
    completedTrips,
    cancelledTrips,
    disputedTrips,
    totalDistanceKm: Number(totalDistanceKm.toFixed(1)),
    grossRevenue: Math.round(grossRevenue),
    driverEarnings: Math.round(driverEarnings),
    sikharShare: Math.round(sikharShare)
  };
}
