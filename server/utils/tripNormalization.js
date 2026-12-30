import path from 'path';
import { fileURLToPath } from 'url';
import { toDateOnly } from './dates.js';
import { matchesDriver } from './driverMatch.js';
import { readJsonCached } from './jsonStore.js';

export const DEFAULT_DAILY_SLABS = [
  { minAmount: 0, maxAmount: 2499, driverPercent: 20, sikharPercent: 80 },
  { minAmount: 2500, maxAmount: 2999, driverPercent: 25, sikharPercent: 75 },
  { minAmount: 3000, maxAmount: 3499, driverPercent: 28, sikharPercent: 72 },
  { minAmount: 3500, maxAmount: 3999, driverPercent: 35, sikharPercent: 65 },
  { minAmount: 4000, maxAmount: null, driverPercent: 40, sikharPercent: 60 }
];

export function resolveDailySlabSplit(dailyAmount, slabs = DEFAULT_DAILY_SLABS, fallbackDriverPct = 20, fallbackSikharPct = 80) {
  const list = Array.isArray(slabs)
    ? slabs
        .filter((s) => s && (s.driverPercent !== undefined || s.sikharPercent !== undefined))
        .map((s) => {
          const minAmount = Math.max(0, Number(s.minAmount) || 0);
          const maxAmount =
            s.maxAmount === '' || s.maxAmount === null || s.maxAmount === undefined
              ? null
              : Number(s.maxAmount);
          const driverPercent = Math.min(
            100,
            Math.max(0, Number(s.driverPercent ?? 100 - Number(s.sikharPercent || 0)) || 0)
          );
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
  // Reverse lookup guarantees decimal collections like ₹2,499.50 stay in the ₹0–₹2,499 slab cleanly.
  const matched = [...list].reverse().find((s) => amt >= s.minAmount) || list[0];
  const label =
    matched.maxAmount === null
      ? `₹${matched.minAmount.toLocaleString('en-IN')}+`
      : `₹${matched.minAmount.toLocaleString('en-IN')}–₹${matched.maxAmount.toLocaleString('en-IN')}`;

  return {
    driverPercent: matched.driverPercent,
    sikharPercent: matched.sikharPercent,
    appliedSlab: { ...matched, label }
  };
}

export function getTripDateOnly(trip) {
  return toDateOnly(trip?.createdAt || trip?.updatedAt || trip?.invoiceDate || trip?.startTime || trip?.endTime);
}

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
  const parsed = readJsonCached(path.join(DATA_DIR, filename), {});
  return Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.[rootKey]) ? parsed[rootKey] : []);
}

/**
 * Build lookup maps from drivers.json and fleet.json indexed by 10-digit phone and plate.
 */
export function loadDriverAndFleetLookups() {
  const drivers = readJsonList('drivers.json', 'drivers');
  const vehicles = readJsonList('fleet.json', 'vehicles');
  const leases = readJsonList('leases.json', 'leases');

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

  return { driverByPhone, fleetByPhone, fleetByPlate, leases };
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

function getTripSlabKey(trip, matchedDriver, rawPlate) {
  const dateOnly = getTripDateOnly(trip) || 'undated';
  const phoneKey = normalizePhone10(trip?.driverPhone || matchedDriver?.phone);
  if (phoneKey) return `${dateOnly}::phone:${phoneKey}`;
  if (rawPlate) return `${dateOnly}::plate:${rawPlate}`;
  const drvName = String(trip?.driver || matchedDriver?.name || trip?.id || '').trim().toLowerCase();
  return `${dateOnly}::driver:${drvName}`;
}

function findCustomSlabsForTrip(leases, trip, matchedDriver, dateOnly) {
  if (!Array.isArray(leases) || leases.length === 0) return DEFAULT_DAILY_SLABS;
  const driverRef = {
    id: matchedDriver?.id || trip?.driverId,
    phone: trip?.driverPhone || matchedDriver?.phone,
    name: matchedDriver?.name || trip?.driver
  };
  const revLease = leases.find((l) => {
    if (!l || String(l.dealType || '').toLowerCase().includes('fixed')) return false;
    if (!String(l.dealType || '').toLowerCase().includes('revenue')) return false;
    if (l.status !== 'Active' && l.status !== 'Ended') return false;
    if (!matchesDriver(driverRef, l)) return false;
    const start = toDateOnly(l.startDate);
    const end = toDateOnly(l.endDate);
    if (dateOnly && start && dateOnly < start) return false;
    if (dateOnly && end && dateOnly > end) return false;
    return true;
  });
  return Array.isArray(revLease?.revenueSlabs) && revLease.revenueSlabs.length > 0
    ? revLease.revenueSlabs
    : DEFAULT_DAILY_SLABS;
}

export function buildDailyTripCollections(trips = [], lookups = null) {
  const resolvedLookups = lookups || loadDriverAndFleetLookups();
  const { driverByPhone } = resolvedLookups;
  const totalsByKey = new Map();

  for (const trip of trips) {
    if (!trip || typeof trip !== 'object') continue;
    const cat = classifyTripStatus(trip.status);
    if (cat !== 'completed') continue;
    if (String(trip.splitType || '').toLowerCase().includes('fixed lease')) continue;

    const phoneKey = normalizePhone10(trip.driverPhone);
    const matchedDriver = phoneKey ? driverByPhone.get(phoneKey) : null;
    const tripPlate = extractVehiclePlate(trip.vehicle);
    const driverVehiclePlate = extractVehiclePlate(matchedDriver?.vehicle);
    const rawPlate = String(extractVehiclePlate(trip.vehicleNumber) || tripPlate || driverVehiclePlate || '')
      .toUpperCase()
      .replace(/\s+/g, '');

    const key = getTripSlabKey(trip, matchedDriver, rawPlate);
    const gross = Number(trip.grossFare ?? trip.tripFare ?? trip.netFare ?? 0) || 0;
    totalsByKey.set(key, Math.round(((totalsByKey.get(key) || 0) + gross) * 100) / 100);
  }

  return totalsByKey;
}

export function enrichTripRecord(trip, lookups = null, dailyTotalsByKey = null) {
  if (!trip || typeof trip !== 'object') return trip;

  const resolvedLookups = lookups || loadDriverAndFleetLookups();
  const { driverByPhone, fleetByPhone, fleetByPlate, leases } = resolvedLookups;
  const tripPlate = extractVehiclePlate(trip.vehicle);

  const isRapidoWebhook =
    String(trip.platform || '').toLowerCase().includes('rapido') ||
    Boolean(trip.rapidoOrderId) ||
    String(trip.id || '').startsWith('RD') ||
    String(trip.id || '').startsWith('ORD-');

  const phoneKey = normalizePhone10(trip.driverPhone);
  const matchedDriver = phoneKey ? driverByPhone.get(phoneKey) : null;
  const driverVehiclePlate = extractVehiclePlate(matchedDriver?.vehicle);
  const rawPlate = String(extractVehiclePlate(trip.vehicleNumber) || tripPlate || driverVehiclePlate || '')
    .toUpperCase()
    .replace(/\s+/g, '');
  const matchedFleet = (rawPlate && fleetByPlate.get(rawPlate)) || (phoneKey && fleetByPhone.get(phoneKey)) || null;

  const category = classifyTripStatus(trip.status);
  const grossFare = Number(trip.grossFare ?? trip.tripFare ?? 0) || 0;
  const tollTax = Number(trip.tollTax ?? trip.tollCharges ?? 0) || 0;
  const partnerFee = Number(trip.partnerFee ?? 0) || 0;
  const explicitFixedLease = String(trip.splitType || '').toLowerCase().includes('fixed lease');

  let netFare = category === 'cancelled'
    ? 0
    : Number(Math.max(0, grossFare - tollTax - partnerFee).toFixed(2));
  let driverShare = 0;
  let sikharShare = 0;
  let driverSharePercent = 0;
  let sikharSharePercent = 0;
  let appliedSlab = null;
  let splitType = trip.splitType || '';

  const dateOnly = getTripDateOnly(trip);
  const slabKey = getTripSlabKey(trip, matchedDriver, rawPlate);
  const dailyGrossCollection = dailyTotalsByKey
    ? Number(dailyTotalsByKey.get(slabKey) ?? (category === 'completed' ? grossFare : 0))
    : (category === 'completed' ? grossFare : 0);

  if (category === 'cancelled') {
    netFare = 0;
    driverShare = 0;
    sikharShare = 0;
    splitType = 'Cancelled';
  } else if (explicitFixedLease) {
    driverShare = category === 'live' ? 0 : netFare;
    sikharShare = 0;
    driverSharePercent = 100;
    sikharSharePercent = 0;
    splitType = 'Fixed Lease (100% Driver)';
  } else {
    const slabs = findCustomSlabsForTrip(leases, trip, matchedDriver, dateOnly);
    const resolved = resolveDailySlabSplit(dailyGrossCollection > 0 ? dailyGrossCollection : grossFare, slabs);
    driverSharePercent = resolved.driverPercent;
    sikharSharePercent = resolved.sikharPercent;
    appliedSlab = resolved.appliedSlab;

    if (category === 'live') {
      driverShare = 0;
      sikharShare = 0;
      splitType = `Pending Completion (${driverSharePercent}% / ${sikharSharePercent}% Slab)`;
    } else {
      const shareBase = isRapidoWebhook ? grossFare : Math.max(0, netFare || grossFare);
      driverShare = Math.round(shareBase * (driverSharePercent / 100) * 100) / 100;
      sikharShare = Math.round((shareBase - driverShare) * 100) / 100;
      splitType = `Daily Slab (${driverSharePercent}% / ${sikharSharePercent}%)`;
    }
  }

  if (!isRapidoWebhook) {
    return {
      ...trip,
      vehicle: tripPlate || extractVehiclePlate(trip.vehicleNumber) || 'Rapido Fleet',
      distanceKm: Number.isFinite(Number(trip.distanceKm)) ? Number(Number(trip.distanceKm).toFixed(2)) : 0,
      grossFare,
      tollTax,
      partnerFee,
      netFare,
      splitType,
      driverShare,
      sikharShare,
      driverSharePercent,
      sikharSharePercent,
      appliedSlab,
      dailyGrossCollection
    };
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
    splitType,
    driverShare,
    sikharShare,
    driverSharePercent,
    sikharSharePercent,
    appliedSlab,
    dailyGrossCollection,
    settlementStatus: trip.settlementStatus || (category === 'cancelled' ? 'Cancelled' : category === 'completed' ? 'Completed (Slab)' : 'Pending'),
    notes: trip.notes || (trip.reason ? `Reason: ${trip.reason}` : 'Live Rapido / Zaptric webhook feed')
  };
}

export function enrichTripsCollection(trips = [], lookups = null) {
  const resolvedLookups = lookups || loadDriverAndFleetLookups();
  const dailyTotalsByKey = buildDailyTripCollections(trips, resolvedLookups);
  return (trips || []).map((t) => enrichTripRecord(t, resolvedLookups, dailyTotalsByKey));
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

    if (cat === 'completed' || cat === 'disputed') {
      grossRevenue += Number(t.grossFare ?? t.tripFare ?? 0) || 0;
      driverEarnings += Number(t.driverShare) || 0;
      sikharShare += Number(t.sikharShare) || 0;
    }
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
