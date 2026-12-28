import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { withLiveValidity } from '../utils/compliance.js';
import { getTodayDateOnly, toDateOnly } from '../utils/dates.js';
import { readJsonCached, readJsonFile, writeJsonFile } from '../utils/jsonStore.js';
import { normalizePlate } from '../utils/plates.js';
import { classifyTripStatus } from '../utils/tripNormalization.js';
import { buildFinanceOverview } from './financeRoutes.js';
import { getLiveFleetState } from './fleetRoutes.js';

const router = express.Router();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, '../data');
const dashboardDataPath = path.join(DATA_DIR, 'dashboard.json');

// Read Dashboard metrics from local disk JSON
function getDashboardData() {
  return readJsonFile(dashboardDataPath);
}

function lastDays(count) {
  const today = Date.parse(getTodayDateOnly());
  return Array.from({ length: count }, (_, i) => new Date(today - (count - 1 - i) * 86400000).toISOString().slice(0, 10));
}

// Vehicle counts and open alerts, small enough for the page header to refresh often
function buildStatus(compliance) {
  const state = getLiveFleetState();
  const count = (status) => state.vehicles.filter((v) => v.status === status).length;
  const fleet = {
    total: state.vehicles.length,
    onRoad: count('On Road'),
    atWorkshop: count('At Workshop'),
    breakdown: count('Breakdown'),
    driverOnLeave: count('Driver On Leave'),
    readyToDeploy: count('Ready to Deploy')
  };
  fleet.idle = fleet.total - fleet.onRoad - fleet.atWorkshop - fleet.breakdown - fleet.driverOnLeave - fleet.readyToDeploy;

  const alerts = state.actionRequired.map(({ id, label, count: total, status, targetRoute }) => ({ id, label, count: total, status, targetRoute }));
  const pendingChallans = (compliance.challans || []).filter((c) => c.status === 'Pending Payment').length;
  alerts.push(
    { id: 'act-challans', label: 'Challans Pending', count: pendingChallans, status: 'warn', targetRoute: 'compliance' },
    { id: 'act-workshop', label: 'Vehicles at Workshop', count: fleet.atWorkshop, status: 'warn', targetRoute: 'maintenance' },
    { id: 'act-breakdown', label: 'Vehicles in Breakdown', count: fleet.breakdown, status: 'bad', targetRoute: 'fleet' }
  );
  return { fleet, vehicles: state.vehicles, alerts: alerts.filter((alert) => alert.count > 0) };
}

function readCompliance() {
  return readJsonCached(path.join(DATA_DIR, 'compliance.json'), { documents: [], challans: [] });
}

// Share of registered vehicles that finished at least one trip on each day
function buildUtilization(days, vehicles) {
  const plates = new Set(vehicles.map((v) => normalizePlate(v.registration)).filter(Boolean));
  const used = new Map(days.map((date) => [date, new Set()]));
  const trips = readJsonCached(path.join(DATA_DIR, 'trips.json'), { trips: [] }).trips || [];
  for (const trip of trips) {
    if (classifyTripStatus(trip.status) !== 'completed') continue;
    const day = used.get(toDateOnly(trip.endTime) || toDateOnly(trip.startTime));
    const plate = normalizePlate(trip.vehicleNumber || trip.vehicle);
    if (day && plates.has(plate)) day.add(plate);
  }
  return days.map((date) => ({
    date,
    vehicles: used.get(date).size,
    pct: plates.size ? Math.round((used.get(date).size / plates.size) * 1000) / 10 : 0
  }));
}

function buildReminders(compliance) {
  return (compliance.documents || [])
    .map(withLiveValidity)
    .filter((doc) => Number(doc.daysRemaining) >= 0 && doc.expiryDate)
    .sort((a, b) => a.daysRemaining - b.daysRemaining)
    .slice(0, 4)
    .map((doc) => ({
      id: doc.id,
      title: `${doc.type} renewal`,
      vehicle: doc.vehicle || doc.driver || '',
      date: toDateOnly(doc.expiryDate),
      daysRemaining: doc.daysRemaining
    }));
}

function buildLiveOverview() {
  const compliance = readCompliance();
  const { fleet, vehicles, alerts } = buildStatus(compliance);
  const days = lastDays(7);
  return {
    date: days[6],
    fleet,
    alerts,
    utilization: buildUtilization(days, vehicles),
    ...buildFinanceOverview(days),
    reminders: buildReminders(compliance)
  };
}

// GET /api/dashboard/status - Vehicle counts and open alerts for the page header
router.get('/status', (req, res) => {
  try {
    const { fleet, alerts } = buildStatus(readCompliance());
    return res.json({ success: true, data: { fleet, alerts } });
  } catch (error) {
    console.error('Dashboard status error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load fleet status.' });
  }
});

// GET /api/dashboard - Returns executive dashboard metrics. `live` is worked out from current records.
router.get('/', (req, res) => {
  try {
    const data = getDashboardData();
    return res.json({ success: true, data: { ...data, live: buildLiveOverview() } });
  } catch (error) {
    console.error('Dashboard read error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load executive dashboard data.' });
  }
});

// POST /api/dashboard/quick-action - Simulates actions like day close or alert acknowledgement
router.post('/quick-action', (req, res) => {
  try {
    const { actionType, payload } = req.body || {};
    const data = getDashboardData();

    if (actionType === 'ACK_ALERT') {
      if (data.recentAlerts) {
        data.recentAlerts.items = (data.recentAlerts.items || []).filter(a => a.id !== payload?.alertId);
        data.recentAlerts.count = data.recentAlerts.items.length;
      }
      writeJsonFile(dashboardDataPath, data);
    }

    return res.json({ success: true, message: 'Action executed successfully.', data });
  } catch {
    return res.status(500).json({ success: false, message: 'Action failed.' });
  }
});

export default router;
