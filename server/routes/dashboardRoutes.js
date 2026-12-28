import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { readJsonFile, writeJsonFile } from '../utils/jsonStore.js';

const router = express.Router();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dashboardDataPath = path.join(__dirname, '../data/dashboard.json');

// Read Dashboard metrics from local disk JSON
function getDashboardData() {
  return readJsonFile(dashboardDataPath);
}

// GET /api/dashboard - Returns executive dashboard metrics
router.get('/', (req, res) => {
  try {
    const data = getDashboardData();
    return res.json({ success: true, data });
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
