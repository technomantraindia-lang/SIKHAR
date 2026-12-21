import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { reconcileDailyLeaseInvoices } from './rentalRoutes.js';

const router = express.Router();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const escalationsDataPath = path.join(__dirname, '../data/escalations.json');

const fleetDataPath = path.join(__dirname, '../data/fleet.json');
const maintenanceDataPath = path.join(__dirname, '../data/maintenance.json');
const driversDataPath = path.join(__dirname, '../data/drivers.json');
const leasesDataPath = path.join(__dirname, '../data/leases.json');
const assignmentsDataPath = path.join(__dirname, '../data/assignments.json');

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  } catch (err) {
    console.error(`Error reading ${path.basename(filePath)}:`, err.message);
    return fallback;
  }
}

function writeJsonSafe(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
}

function getTodayIstDateStr() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function addDaysToYmd(ymd, days) {
  const baseMs = Date.parse(`${String(ymd).slice(0, 10)}T00:00:00+05:30`);
  if (Number.isNaN(baseMs)) return getTodayIstDateStr();
  const target = new Date(baseMs + Math.max(0, Number(days) || 0) * 86400000);
  return target.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function computeSwapDaysUsed(startDate) {
  if (!startDate) return 1;
  const startStr = String(startDate).slice(0, 10);
  const startMs = Date.parse(`${startStr}T00:00:00+05:30`);
  const nowMs = Date.parse(`${getTodayIstDateStr()}T00:00:00+05:30`);
  if (Number.isNaN(startMs) || Number.isNaN(nowMs)) return 1;
  return Math.max(1, Math.floor((nowMs - startMs) / 86400000) + 1);
}

function normalizePlate(plate) {
  return String(plate || '').trim().toUpperCase();
}

function normalizePhone10(phone) {
  return String(phone || '').replace(/\D/g, '').slice(-10);
}

function findMatchingDriver(drivers = [], { driverId, driverPhone, driverName }) {
  const cleanId = String(driverId || '').trim().toLowerCase();
  const cleanPhone10 = normalizePhone10(driverPhone);
  const cleanName = String(driverName || '').trim().toLowerCase();
  const list = drivers || [];

  if (cleanId) {
    const byId = list.find((d) => String(d.id || '').trim().toLowerCase() === cleanId);
    if (byId) return byId;
  }
  if (cleanName && cleanPhone10) {
    const byNameAndPhone = list.find(
      (d) =>
        String(d.name || '').trim().toLowerCase() === cleanName &&
        normalizePhone10(d.phone) === cleanPhone10
    );
    if (byNameAndPhone) return byNameAndPhone;
  }
  if (cleanName) {
    const byName = list.find((d) => String(d.name || '').trim().toLowerCase() === cleanName);
    if (byName) return byName;
  }
  if (cleanPhone10) {
    const byPhone = list.find((d) => normalizePhone10(d.phone) === cleanPhone10);
    if (byPhone) return byPhone;
  }
  return null;
}

function recomputeFleetSummaryMetrics(fleetData) {
  if (!fleetData?.summary?.metrics) return;
  const vehicles = fleetData.vehicles || [];
  const total = vehicles.length;
  const onRoad = vehicles.filter((v) => String(v.status || '').toLowerCase() === 'on road').length;
  const atWorkshop = vehicles.filter((v) => ['at workshop', 'in maintenance', 'under repair', 'breakdown'].includes(String(v.status || '').toLowerCase())).length;
  const readyToDeploy = vehicles.filter((v) => {
    const s = String(v.status || '').toLowerCase();
    return s === 'ready to deploy' || (!s && (!v.driver || v.driver === 'Unassigned'));
  }).length;
  if (fleetData.summary.metrics.totalFleet) fleetData.summary.metrics.totalFleet.value = total;
  if (fleetData.summary.metrics.onRoad) fleetData.summary.metrics.onRoad.value = onRoad;
  if (fleetData.summary.metrics.atWorkshop) fleetData.summary.metrics.atWorkshop.value = atWorkshop;
  if (fleetData.summary.metrics.readyToDeploy) fleetData.summary.metrics.readyToDeploy.value = readyToDeploy;
}

function recomputeMaintenanceKpis(maintData) {
  if (!maintData) return;
  const cards = maintData.jobCards || [];
  maintData.kpis = {
    ...(maintData.kpis || {}),
    serviceDue: cards.filter((j) => j.stageIndex === 1).length,
    openJobCards: cards.filter((j) => j.stageIndex >= 1 && j.stageIndex <= 9).length,
    atWorkshop: cards.filter((j) => j.stageIndex >= 3 && j.stageIndex <= 6).length,
    billsPending: cards.filter((j) => j.stageIndex >= 7 && j.stageIndex <= 8).length,
    readyToDeploy: cards.filter((j) => j.stageIndex === 10).length
  };
}

function getAvailableSwapVehiclesList() {
  const fleetData = readJsonSafe(fleetDataPath, { vehicles: [] });
  const leaseData = readJsonSafe(leasesDataPath, { leases: [] });
  const driverData = readJsonSafe(driversDataPath, { drivers: [] });
  const maintData = readJsonSafe(maintenanceDataPath, { jobCards: [] });
  const assignData = readJsonSafe(assignmentsDataPath, { assignments: [] });
  const escData = getEscalationsData();

  const busyLeasePlates = new Set(
    (leaseData.leases || [])
      .filter((l) => ['active', 'pending activation', 'pending', 'reserved'].includes(String(l.status || '').toLowerCase()))
      .map((l) => normalizePlate(l.vehicleRegistration))
      .filter(Boolean)
  );
  const busyDriverPlates = new Set(
    (driverData.drivers || [])
      .flatMap((d) => [
        d.vehicle?.registration,
        d.todayVehicle?.registration,
        d.temporaryAssignment?.assignedVehicle?.registration
      ])
      .map(normalizePlate)
      .filter(Boolean)
  );
  const busyMaintPlates = new Set(
    (maintData.jobCards || [])
      .filter((j) => Number(j.stageIndex || 0) >= 1 && Number(j.stageIndex || 0) < 10)
      .map((j) => normalizePlate(j.vehicle))
      .filter(Boolean)
  );
  const busyAssignPlates = new Set(
    (assignData.assignments || [])
      .filter((a) => !['ended', 'completed', 'cancelled', 'returned'].includes(String(a.status || '').toLowerCase()))
      .flatMap((a) => [a.vehicleRegistration, a.registration, a.tempVehicleRegistration])
      .map(normalizePlate)
      .filter(Boolean)
  );
  const busyEscalationPlates = new Set(
    (escData.tickets || [])
      .filter((t) => t.status !== 'Resolved' && t.status !== 'Closed')
      .flatMap((t) => [
        t.maintenanceState?.active ? t.vehicle : null,
        t.swapAssignment?.active ? t.swapAssignment.vehicleRegistration : null
      ])
      .map(normalizePlate)
      .filter(Boolean)
  );

  return (fleetData.vehicles || [])
    .filter((v) => {
      const reg = normalizePlate(v.registration);
      if (!reg) return false;
      const st = String(v.status || '').trim().toLowerCase();
      if (['at workshop', 'in maintenance', 'under repair', 'breakdown', 'on road', 'assigned', 'suspended', 'retired', 'decommissioned'].includes(st)) {
        return false;
      }
      const drv = String(v.driver || '').trim().toLowerCase();
      if (drv && drv !== 'unassigned') return false;
      if (
        busyLeasePlates.has(reg) ||
        busyDriverPlates.has(reg) ||
        busyMaintPlates.has(reg) ||
        busyAssignPlates.has(reg) ||
        busyEscalationPlates.has(reg)
      ) {
        return false;
      }
      return true;
    })
    .map((v) => ({
      id: v.id,
      registration: v.registration,
      model: v.model || v.category || 'Fleet Vehicle',
      category: v.category || v.model || 'Fleet',
      type: v.type || 'CNG',
      status: v.status || 'Ready to Deploy'
    }));
}

function enrichTicketWithLiveSwapDays(ticket) {
  if (!ticket) return ticket;
  if (ticket.swapAssignment && ticket.swapAssignment.active) {
    ticket.swapAssignment.daysUsed = computeSwapDaysUsed(ticket.swapAssignment.startDate);
  }
  return ticket;
}

// Helper to read data safely
function getEscalationsData() {
  try {
    const raw = fs.readFileSync(escalationsDataPath, 'utf-8');
    return JSON.parse(raw);
  } catch (err) {
    console.error('Error reading escalations.json:', err.message);
    return { kpis: {}, categories: [], tickets: [] };
  }
}

// Helper to write data safely
function saveEscalationsData(data) {
  fs.writeFileSync(escalationsDataPath, JSON.stringify(data, null, 2), 'utf-8');
}

// Helper to recalculate KPIs
function updateKpiCounts(data) {
  const tickets = data.tickets || [];
  const openCount = tickets.filter(t => ['Open', 'In Review', 'Waiting for Driver'].includes(t.status)).length;
  const p1Count = tickets.filter(t => t.priority === 'P1' && t.status !== 'Resolved' && t.status !== 'Closed').length;
  const breachedCount = tickets.filter(t => t.slaBreached && t.status !== 'Closed').length;
  const resolvedCount = tickets.filter(t => t.status === 'Resolved' || t.status === 'Closed').length;

  data.kpis = {
    openTickets: openCount,
    p1Critical: p1Count,
    slaBreached: breachedCount,
    resolvedToday: resolvedCount,
    avgResolution: data.kpis?.avgResolution || '2h 18m'
  };
}

// Helper to ensure each ticket has conversation messages
function ensureTicketMessages(ticket) {
  if (Array.isArray(ticket.messages) && ticket.messages.length > 0) {
    return ticket.messages;
  }
  const driverName = ticket.driver || 'Driver';
  const ownerName = ticket.owner || 'Mohit (Fleet Ops)';
  
  ticket.messages = [
    {
      id: `msg-seed-1-${ticket.id}`,
      sender: 'driver',
      senderName: `Driver: ${driverName}`,
      type: 'text',
      text: ticket.problem || 'Hello Sir, facing an operational issue with the vehicle.',
      timestamp: '10:14 AM',
      fullTime: 'Today, 10:14 AM',
      status: 'delivered'
    },
    {
      id: `msg-seed-2-${ticket.id}`,
      sender: 'driver',
      senderName: `Driver: ${driverName}`,
      type: 'voice',
      text: 'Voice note: Explaining breakdown sound and location landmark near cyber hub.',
      audioUrl: null,
      duration: 5.5,
      timestamp: '10:16 AM',
      fullTime: 'Today, 10:16 AM',
      status: 'delivered'
    },
    {
      id: `msg-seed-3-${ticket.id}`,
      sender: 'admin',
      senderName: `Admin (${ownerName})`,
      type: 'text',
      text: `Understood ${driverName}. I have received your voice note and logged high-priority ticket ${ticket.id}. Roadside assistance dispatch has been notified.`,
      timestamp: '10:19 AM',
      fullTime: 'Today, 10:19 AM',
      status: 'delivered'
    },
    {
      id: `msg-seed-4-${ticket.id}`,
      sender: 'admin',
      senderName: `Admin (${ownerName})`,
      type: 'voice',
      text: 'Voice note: Please stay inside safety perimeter, mechanic is 8 minutes away.',
      audioUrl: null,
      duration: 4.2,
      timestamp: '10:21 AM',
      fullTime: 'Today, 10:21 AM',
      status: 'delivered'
    }
  ];
  return ticket.messages;
}

// GET /api/escalations - Retrieve list of escalations + KPIs + categories
router.get('/', (req, res) => {
  try {
    const data = getEscalationsData();
    const { status, priority, category, search, driver, driverId, phone, slaBreached } = req.query;

    let filtered = [...(data.tickets || [])];

    if (status && status !== 'all') {
      const s = status.toLowerCase();
      filtered = filtered.filter(t => String(t.status || '').toLowerCase().replace(/\s+/g, '') === s.replace(/\s+/g, ''));
    }

    if (priority && priority !== 'all') {
      filtered = filtered.filter(t => String(t.priority || '').toUpperCase() === priority.toUpperCase());
    }

    if (category && category !== 'all') {
      filtered = filtered.filter(t => String(t.category || '').toLowerCase() === category.toLowerCase());
    }

    if (slaBreached === 'true') {
      filtered = filtered.filter(t => Boolean(t.slaBreached) && t.status !== 'Closed' && t.status !== 'Resolved');
    }

    if (driverId || phone || driver) {
      const cleanId = String(driverId || '').trim().toLowerCase();
      const cleanPhone10 = normalizePhone10(phone);
      const cleanName = String(driver || '').trim().toLowerCase();
      filtered = filtered.filter((t) => {
        if (cleanId && t.driverId) {
          return String(t.driverId).trim().toLowerCase() === cleanId;
        }
        if (cleanId && cleanName && String(t.driver || '').trim().toLowerCase() === cleanName) {
          return true;
        }
        if (cleanName && String(t.driver || '').trim().toLowerCase() === cleanName) return true;
        const tPhone10 = normalizePhone10(t.driverPhone);
        return Boolean(cleanPhone10 && tPhone10 && tPhone10 === cleanPhone10 && (!cleanName || !t.driver));
      });
    }

    if (search && search.trim() !== '') {
      const q = search.toLowerCase();
      filtered = filtered.filter(t =>
        (t.id && t.id.toLowerCase().includes(q)) ||
        (t.driver && t.driver.toLowerCase().includes(q)) ||
        (t.vehicle && t.vehicle.toLowerCase().includes(q)) ||
        (t.category && t.category.toLowerCase().includes(q)) ||
        (t.problem && t.problem.toLowerCase().includes(q)) ||
        (t.location && t.location.toLowerCase().includes(q)) ||
        (t.owner && t.owner.toLowerCase().includes(q))
      );
    }

    filtered.forEach(t => {
      ensureTicketMessages(t);
      enrichTicketWithLiveSwapDays(t);
    });

    return res.json({
      success: true,
      kpis: data.kpis,
      categories: data.categories,
      tickets: filtered,
      totalCount: (data.tickets || []).length
    });
  } catch (error) {
    console.error('Failed to get escalations:', error);
    res.status(500).json({ success: false, message: 'Internal server error reading escalations' });
  }
});

// GET /api/escalations/available-swap-vehicles - Retrieve free unassigned vehicles for maintenance swaps
router.get('/available-swap-vehicles', (req, res) => {
  try {
    const vehicles = getAvailableSwapVehiclesList();
    return res.json({
      success: true,
      vehicles
    });
  } catch (error) {
    console.error('Failed to load swap vehicles:', error);
    return res.status(500).json({ success: false, message: 'Failed to load available replacement vehicles.' });
  }
});

// GET /api/escalations/:id - Retrieve specific escalation ticket
router.get('/:id', (req, res) => {
  try {
    const data = getEscalationsData();
    const ticket = data.tickets.find(t => t.id.toUpperCase() === req.params.id.toUpperCase());

    if (!ticket) {
      return res.status(404).json({ success: false, message: `Escalation ${req.params.id} not found.` });
    }

    ensureTicketMessages(ticket);
    enrichTicketWithLiveSwapDays(ticket);

    return res.json({
      success: true,
      ticket
    });
  } catch (error) {
    console.error('Failed to get escalation by ID:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

// POST /api/escalations - Create a new escalation ticket
router.post('/', (req, res) => {
  try {
    const data = getEscalationsData();
    const {
      driver,
      driverId,
      driverPhone,
      vehicle,
      vehicleModel,
      category = 'Vehicle Breakdown',
      priority = 'P2',
      problem,
      impact,
      location,
      team = 'Fleet Operations',
      owner = 'Auto Assign',
      source = 'Admin Portal',
      maintenanceType = null
    } = req.body;

    if (!problem || !driver) {
      return res.status(400).json({
        success: false,
        message: 'Driver and Problem / Issue description are required.'
      });
    }

    // Auto-generate ticket ID (e.g. ESC-1026)
    const existingIds = data.tickets
      .map(t => parseInt(t.id.replace('ESC-', ''), 10))
      .filter(n => !isNaN(n));
    const nextNum = existingIds.length > 0 ? Math.max(...existingIds) + 1 : 1026;
    const newId = `ESC-${nextNum}`;

    const slaMap = {
      P1: '58m remaining',
      P2: '3h 50m remaining',
      P3: '23h 40m remaining'
    };

    const finalOwner = owner === 'Auto Assign' ? (team === 'Finance' ? 'Priya' : team === 'Driver Support' ? 'Rahul' : 'Mohit') : owner;

    const nowFormatted = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) + ', ' + new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
    const isDriverAppSource = String(source || '').toLowerCase().includes('driver');

    const newTicket = {
      id: newId,
      driver,
      driverId: driverId || undefined,
      driverPhone: driverPhone || '+91 98000 00000',
      vehicle: normalizePlate(vehicle) || 'Not assigned',
      vehicleModel: vehicleModel || 'Fleet Vehicle',
      category,
      priority,
      status: 'Open',
      owner: finalOwner,
      team,
      sla: slaMap[priority] || '3h 50m remaining',
      slaBreached: false,
      createdAt: new Date().toISOString(),
      location: location || 'Gurgaon Yard',
      problem,
      impact: impact || (maintenanceType ? `${maintenanceType} Maintenance / Repair Ticket raised.` : 'Operational review initiated.'),
      source: source || 'Admin Portal',
      maintenanceType: maintenanceType || null,
      evidence: [],
      messages: [
        {
          id: `msg-init-${newId}`,
          sender: isDriverAppSource ? 'driver' : 'admin',
          senderName: isDriverAppSource ? `Driver: ${driver}` : `Admin (${finalOwner})`,
          type: 'text',
          text: isDriverAppSource
            ? `[Vehicle: ${normalizePlate(vehicle) || 'Not specified'}${maintenanceType ? ` · ${maintenanceType} Issue` : ''}] ${problem}`
            : `Escalation logged for ${driver} (${normalizePlate(vehicle) || 'No vehicle'}): ${problem}`,
          timestamp: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
          fullTime: nowFormatted,
          status: 'delivered'
        }
      ],
      journey: [
        {
          step: 1,
          title: 'Raise and triage',
          desc: `Ticket raised from ${source || 'Admin Console'}. Triaged to ${priority} (${team}).`,
          status: 'completed',
          timestamp: nowFormatted,
          actor: isDriverAppSource ? driver : 'Admin'
        },
        {
          step: 2,
          title: 'Assign and respond',
          desc: `Routed to ${team}; assigned to ${finalOwner}. SLA timer started.`,
          status: 'completed',
          timestamp: nowFormatted,
          actor: finalOwner
        },
        {
          step: 3,
          title: 'Investigate and act',
          desc: 'Investigation and operational resolution pending.',
          status: 'in_progress',
          timestamp: 'In Progress',
          actor: finalOwner
        },
        {
          step: 4,
          title: 'Resolve, confirm and close',
          desc: 'Awaiting resolution actions and driver confirmation.',
          status: 'pending',
          timestamp: 'Pending',
          actor: finalOwner
        }
      ],
      linkedRecords: {
        vehicle: normalizePlate(vehicle) || undefined
      },
      timeline: [
        {
          time: nowFormatted,
          user: isDriverAppSource ? `${driver} (Driver App)` : 'Admin',
          text: `Ticket ${newId} created for ${driver} (${normalizePlate(vehicle) || 'No vehicle'}) under category "${category}"${maintenanceType ? ` [${maintenanceType} Maintenance]` : ''}.`
        }
      ]
    };

    data.tickets.unshift(newTicket);
    updateKpiCounts(data);
    saveEscalationsData(data);

    return res.status(201).json({
      success: true,
      message: `Escalation ${newId} created successfully.`,
      ticket: newTicket,
      kpis: data.kpis
    });
  } catch (error) {
    console.error('Failed to create escalation:', error);
    res.status(500).json({ success: false, message: 'Failed to create escalation ticket.' });
  }
});

// POST /api/escalations/:id/notes - Add note to timeline
router.post('/:id/notes', (req, res) => {
  try {
    const data = getEscalationsData();
    const ticket = data.tickets.find(t => t.id.toUpperCase() === req.params.id.toUpperCase());

    if (!ticket) {
      return res.status(404).json({ success: false, message: 'Ticket not found' });
    }

    const { note, user = 'Admin' } = req.body;
    if (!note || note.trim() === '') {
      return res.status(400).json({ success: false, message: 'Note text is required' });
    }

    const timeStr = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) + ', ' + new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });

    ticket.timeline.unshift({
      time: timeStr,
      user,
      text: note.trim()
    });

    saveEscalationsData(data);
    return res.json({ success: true, message: 'Note added successfully', timeline: ticket.timeline });
  } catch (error) {
    console.error('Error adding note:', error);
    res.status(500).json({ success: false, message: 'Failed to add note' });
  }
});

// GET /api/escalations/:id/messages - Retrieve chat messages between driver and admin
router.get('/:id/messages', (req, res) => {
  try {
    const data = getEscalationsData();
    const ticket = data.tickets.find(t => t.id.toUpperCase() === req.params.id.toUpperCase());

    if (!ticket) {
      return res.status(404).json({ success: false, message: 'Ticket not found' });
    }

    ensureTicketMessages(ticket);
    saveEscalationsData(data);

    return res.json({
      success: true,
      messages: ticket.messages || []
    });
  } catch (error) {
    console.error('Error fetching escalation messages:', error);
    res.status(500).json({ success: false, message: 'Failed to retrieve messages' });
  }
});

// POST /api/escalations/:id/messages - Send chat message (text or voice)
router.post('/:id/messages', (req, res) => {
  try {
    const data = getEscalationsData();
    const ticket = data.tickets.find(t => t.id.toUpperCase() === req.params.id.toUpperCase());

    if (!ticket) {
      return res.status(404).json({ success: false, message: 'Ticket not found' });
    }

    const {
      sender = 'admin', // 'admin' | 'driver'
      senderName,
      text = '',
      type = 'text', // 'text' | 'voice'
      audioUrl = null,
      duration = 0
    } = req.body;

    if (type === 'text' && !text.trim()) {
      return res.status(400).json({ success: false, message: 'Message text is required.' });
    }

    const timeStr = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
    const fullDateStr = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) + ', ' + timeStr;

    const finalSenderName = senderName || (sender === 'admin' ? `Admin (${ticket.owner || 'Operations'})` : `Driver (${ticket.driver})`);

    if (!Array.isArray(ticket.messages)) {
      ticket.messages = [];
    }

    const newMsg = {
      id: `msg-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      sender,
      senderName: finalSenderName,
      type,
      text: text.trim() || (type === 'voice' ? '🎙️ Voice note' : ''),
      audioUrl,
      duration: duration || (type === 'voice' ? 4 : 0),
      timestamp: timeStr,
      fullTime: fullDateStr,
      status: 'delivered'
    };

    ticket.messages.push(newMsg);

    // Also record in timeline for complete audit trail
    ticket.timeline.unshift({
      time: fullDateStr,
      user: finalSenderName,
      text: type === 'voice' ? `[Voice Note · ${Math.round(duration || 4)}s]: ${text || 'Audio message'}` : text.trim()
    });

    saveEscalationsData(data);

    return res.status(201).json({
      success: true,
      message: 'Message delivered',
      chatMessage: newMsg,
      messages: ticket.messages
    });
  } catch (error) {
    console.error('Error sending message:', error);
    res.status(500).json({ success: false, message: 'Failed to send message' });
  }
});

// PUT /api/escalations/:id - Update ticket status, priority, or owner
router.put('/:id', (req, res) => {
  try {
    const data = getEscalationsData();
    const ticketIndex = data.tickets.findIndex(t => t.id.toUpperCase() === req.params.id.toUpperCase());

    if (ticketIndex === -1) {
      return res.status(404).json({ success: false, message: 'Ticket not found' });
    }

    const ticket = data.tickets[ticketIndex];
    const { status, owner, priority, team, linkedRecords } = req.body;

    const timeStr = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) + ', ' + new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });

    if (status && status !== ticket.status) {
      ticket.timeline.unshift({
        time: timeStr,
        user: 'Admin',
        text: `Status updated from "${ticket.status}" to "${status}".`
      });
      ticket.status = status;

      if (status === 'Resolved' || status === 'Closed') {
        ticket.sla = 'Closed (Within SLA)';
        ticket.journey[2].status = 'completed';
        ticket.journey[3].status = 'completed';
        ticket.journey[3].timestamp = timeStr;
      } else if (status === 'In Review') {
        ticket.journey[2].status = 'in_progress';
      }
    }

    if (owner && owner !== ticket.owner) {
      ticket.timeline.unshift({
        time: timeStr,
        user: 'Admin',
        text: `Owner reassigned from "${ticket.owner}" to "${owner}".`
      });
      ticket.owner = owner;
    }

    if (priority && priority !== ticket.priority) {
      ticket.timeline.unshift({
        time: timeStr,
        user: 'Admin',
        text: `Priority changed from ${ticket.priority} to ${priority}.`
      });
      ticket.priority = priority;
    }

    if (team) ticket.team = team;
    if (linkedRecords) ticket.linkedRecords = { ...ticket.linkedRecords, ...linkedRecords };

    data.tickets[ticketIndex] = ticket;
    updateKpiCounts(data);
    saveEscalationsData(data);

    return res.json({
      success: true,
      message: `Escalation ${ticket.id} updated.`,
      ticket,
      kpis: data.kpis
    });
  } catch (error) {
    console.error('Failed to update escalation:', error);
    res.status(500).json({ success: false, message: 'Failed to update ticket.' });
  }
});

// POST /api/escalations/:id/send-maintenance - Move vehicle to Workshop/Maintenance from Escalation Master
router.post('/:id/send-maintenance', (req, res) => {
  try {
    const data = getEscalationsData();
    const ticket = data.tickets.find(t => t.id.toUpperCase() === req.params.id.toUpperCase());
    if (!ticket) {
      return res.status(404).json({ success: false, message: 'Ticket not found' });
    }

    const {
      severity = 'Minor',
      estimatedDays,
      workshop = 'Sikhar Central Hub Workshop',
      note = ''
    } = req.body;

    const cleanSeverity = String(severity).toLowerCase() === 'major' ? 'Major' : 'Minor';
    const estDaysNum = Math.max(1, Number(estimatedDays) || (cleanSeverity === 'Major' ? 3 : 1));
    const sentDate = getTodayIstDateStr();
    const expectedReturnDate = addDaysToYmd(sentDate, estDaysNum);
    const targetPlate = normalizePlate(req.body.vehicle || ticket.vehicle);

    if (!targetPlate || targetPlate === 'NOT ASSIGNED') {
      return res.status(400).json({ success: false, message: 'Vehicle registration number is required to send to maintenance.' });
    }

    ticket.vehicle = targetPlate;
    ticket.maintenanceType = cleanSeverity;

    // 1. Update fleet.json -> At Workshop (locked until Admin resolves in Escalation Master)
    const fleetData = readJsonSafe(fleetDataPath, { summary: { metrics: {} }, vehicles: [] });
    const fleetVehicle = (fleetData.vehicles || []).find((v) => normalizePlate(v.registration) === targetPlate);
    const prevStatus = fleetVehicle ? (fleetVehicle.status || 'On Road') : 'On Road';
    const prevDriver = fleetVehicle ? fleetVehicle.driver : ticket.driver;
    const prevDriverPhone = fleetVehicle ? fleetVehicle.driverPhone : ticket.driverPhone;

    if (fleetVehicle) {
      fleetVehicle.status = 'At Workshop';
      fleetVehicle.location = workshop;
      fleetVehicle.since = `In ${cleanSeverity} Maintenance (${sentDate})`;
      fleetVehicle.notes = note || `${cleanSeverity} Maintenance via Escalation ${ticket.id}. Est. ${estDaysNum} day(s), return ~${expectedReturnDate}.`;
      recomputeFleetSummaryMetrics(fleetData);
      writeJsonSafe(fleetDataPath, fleetData);
    }

    // 2. Create or update Job Card in maintenance.json
    const maintData = readJsonSafe(maintenanceDataPath, { kpis: {}, jobCards: [] });
    maintData.jobCards = maintData.jobCards || [];
    let existingJob = ticket.maintenanceState?.jobCardId
      ? maintData.jobCards.find((j) => j.id === ticket.maintenanceState.jobCardId)
      : null;

    if (!existingJob) {
      const nextNum = 101 + maintData.jobCards.length + Math.floor(Math.random() * 50);
      const jobCardId = `JC-2026-${String(nextNum).padStart(5, '0')}`;
      existingJob = {
        id: jobCardId,
        vehicle: targetPlate,
        vehicleModel: fleetVehicle?.model || fleetVehicle?.category || ticket.vehicleModel || 'Fleet Vehicle',
        driver: ticket.driver,
        driverPhone: ticket.driverPhone || '',
        stageIndex: 3,
        stageKey: 'workshop',
        stageName: 'Workshop Check-in',
        status: 'At Workshop',
        serviceType: cleanSeverity === 'Major' ? 'Major Repair / Escalation' : 'Minor Maintenance / Escalation',
        priority: cleanSeverity === 'Major' ? 'Urgent' : 'Normal',
        workshop,
        odometer: fleetVehicle?.odometer || '0 km',
        reportedDate: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
        expectedCompletion: `${estDaysNum} day(s) (${expectedReturnDate})`,
        complaint: ticket.problem,
        escalationId: ticket.id,
        checklist: {
          keysReceived: true,
          odometerVerified: true,
          batteryLevel: fleetVehicle?.battery || '100%',
          testDriveDone: false,
          qcPassed: false,
          billVerified: false,
          paymentDone: false
        },
        estimate: null,
        bill: null,
        payment: null,
        nextService: 'TBD on closure',
        notes: note || `Sent to ${cleanSeverity} maintenance from Escalation Master (${ticket.id}).`
      };
      maintData.jobCards.unshift(existingJob);
    } else {
      existingJob.stageIndex = 3;
      existingJob.stageKey = 'workshop';
      existingJob.stageName = 'Workshop Check-in';
      existingJob.status = 'At Workshop';
      existingJob.serviceType = cleanSeverity === 'Major' ? 'Major Repair / Escalation' : 'Minor Maintenance / Escalation';
      existingJob.priority = cleanSeverity === 'Major' ? 'Urgent' : 'Normal';
      existingJob.workshop = workshop;
      existingJob.expectedCompletion = `${estDaysNum} day(s) (${expectedReturnDate})`;
    }
    recomputeMaintenanceKpis(maintData);
    writeJsonSafe(maintenanceDataPath, maintData);

    // 3. Persist maintenanceState on ticket (keeps car locked until resolved)
    ticket.maintenanceState = {
      active: true,
      severity: cleanSeverity,
      estimatedDays: estDaysNum,
      sentAt: new Date().toISOString(),
      sentDate,
      expectedReturnDate,
      workshop,
      note,
      jobCardId: existingJob.id,
      vehicleFoundInFleet: Boolean(fleetVehicle),
      previousStatus: prevStatus,
      previousDriver: prevDriver,
      previousDriverPhone: prevDriverPhone,
      lockedUntilAdminResolves: true
    };
    if (ticket.status === 'Open') ticket.status = 'In Review';
    ticket.linkedRecords = {
      ...(ticket.linkedRecords || {}),
      vehicle: targetPlate,
      maintenanceJobId: existingJob.id
    };

    const timeStr = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) + ', ' + new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
    ticket.timeline = ticket.timeline || [];
    ticket.timeline.unshift({
      time: timeStr,
      user: 'Admin',
      text: `Vehicle ${targetPlate} sent to ${cleanSeverity} Maintenance (${workshop}) for est. ${estDaysNum} day(s) until ${expectedReturnDate}. Job Card: ${existingJob.id}. Locked in maintenance until Admin resolves ticket.`
    });

    ensureTicketMessages(ticket);
    ticket.messages.push({
      id: `msg-maint-${Date.now()}`,
      sender: 'admin',
      senderName: `Admin (${ticket.owner || 'Fleet Ops'})`,
      type: 'text',
      text: `Update: Vehicle ${targetPlate} has been checked into ${workshop} for ${cleanSeverity} Maintenance (estimated ${estDaysNum} day${estDaysNum > 1 ? 's' : ''}, expected till ${expectedReturnDate}).${cleanSeverity === 'Major' ? ' Replacement vehicle swap is handled from this desk.' : ''}`,
      timestamp: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
      fullTime: timeStr,
      status: 'delivered'
    });

    updateKpiCounts(data);
    saveEscalationsData(data);

    return res.json({
      success: true,
      message: `${targetPlate} sent to ${cleanSeverity} Maintenance (Job Card ${existingJob.id}).`,
      ticket,
      kpis: data.kpis
    });
  } catch (error) {
    console.error('Failed to send vehicle to maintenance:', error);
    return res.status(500).json({ success: false, message: 'Failed to send vehicle to maintenance.' });
  }
});

// POST /api/escalations/:id/swap-vehicle - Swap a free vehicle directly from Escalation Master for major maintenance
router.post('/:id/swap-vehicle', (req, res) => {
  try {
    const data = getEscalationsData();
    const ticket = data.tickets.find(t => t.id.toUpperCase() === req.params.id.toUpperCase());
    if (!ticket) {
      return res.status(404).json({ success: false, message: 'Ticket not found' });
    }

    const { swapRegistration, durationDays = 3, note = '' } = req.body;
    const cleanSwapPlate = normalizePlate(swapRegistration);
    if (!cleanSwapPlate) {
      return res.status(400).json({ success: false, message: 'Please select a free replacement vehicle to swap.' });
    }

    const availableList = getAvailableSwapVehiclesList();
    const isAlreadySameSwap = ticket.swapAssignment?.active && normalizePlate(ticket.swapAssignment.vehicleRegistration) === cleanSwapPlate;
    if (!isAlreadySameSwap && !availableList.some((v) => normalizePlate(v.registration) === cleanSwapPlate)) {
      return res.status(400).json({ success: false, message: `Vehicle ${cleanSwapPlate} is no longer free (it may be on a lease, swap, or at workshop).` });
    }

    const driverData = readJsonSafe(driversDataPath, { drivers: [] });
    const driverRec = findMatchingDriver(driverData.drivers || [], {
      driverId: ticket.driverId,
      driverPhone: ticket.driverPhone,
      driverName: ticket.driver
    });
    if (!driverRec) {
      return res.status(404).json({ success: false, message: `Driver record for "${ticket.driver}" not found in registry.` });
    }

    const fleetData = readJsonSafe(fleetDataPath, { summary: { metrics: {} }, vehicles: [] });
    const swapFleetVehicle = (fleetData.vehicles || []).find((v) => normalizePlate(v.registration) === cleanSwapPlate);
    if (!swapFleetVehicle) {
      return res.status(404).json({ success: false, message: `Replacement vehicle ${cleanSwapPlate} not found in fleet.` });
    }

    // Release previous swap vehicle if swapping from one replacement car to another
    if (ticket.swapAssignment?.active && normalizePlate(ticket.swapAssignment.vehicleRegistration) !== cleanSwapPlate) {
      const oldSwapPlate = normalizePlate(ticket.swapAssignment.vehicleRegistration);
      const oldFleetVehicle = (fleetData.vehicles || []).find((v) => normalizePlate(v.registration) === oldSwapPlate);
      if (oldFleetVehicle) {
        oldFleetVehicle.status = 'Ready to Deploy';
        oldFleetVehicle.driver = 'Unassigned';
        oldFleetVehicle.driverPhone = '';
        oldFleetVehicle.since = 'Swap replaced';
        oldFleetVehicle.notes = '';
      }
    }

    const duration = Math.max(1, Number(durationDays) || 1);
    const startDate = getTodayIstDateStr();
    const endDate = addDaysToYmd(startDate, duration);
    const origPlate = normalizePlate(ticket.vehicle) || normalizePlate(driverRec.vehicle?.registration) || 'Unassigned';
    const origVehicleObj = {
      registration: origPlate,
      model: ticket.vehicleModel || driverRec.vehicle?.model || 'Fleet Vehicle',
      type: driverRec.vehicle?.type || 'CNG'
    };
    const swapModel = swapFleetVehicle.model || swapFleetVehicle.category || 'Fleet Vehicle';
    const swapType = swapFleetVehicle.type || 'CNG';
    const severity = ticket.maintenanceType || ticket.maintenanceState?.severity || 'Major';
    const expectedReturnDate = ticket.maintenanceState?.expectedReturnDate || endDate;
    const reasonText = note || `${origPlate} in ${severity} maintenance (till ${expectedReturnDate}). Temporary swap for ${duration} day(s).`;

    // Mark swap vehicle On Road in fleet.json
    swapFleetVehicle.status = 'On Road';
    swapFleetVehicle.driver = driverRec.name || ticket.driver;
    swapFleetVehicle.driverPhone = driverRec.phone || ticket.driverPhone || '';
    swapFleetVehicle.since = `Temp Swap (${startDate})`;
    swapFleetVehicle.notes = `Temporary swap for ${origPlate} (${ticket.id})`;
    recomputeFleetSummaryMetrics(fleetData);
    writeJsonSafe(fleetDataPath, fleetData);

    // Clear any stale swap referencing this ticket from other drivers (e.g. shared phone records)
    for (const d of (driverData.drivers || [])) {
      if (d.id === driverRec.id) continue;
      if (d.todayVehicle?.escalationId === ticket.id) d.todayVehicle = null;
      if (d.temporaryAssignment?.escalationId === ticket.id) d.temporaryAssignment = null;
    }

    // Assign temporary replacement on driver record (authRoutes + Driver Portal pick this up)
    driverRec.todayVehicle = {
      registration: swapFleetVehicle.registration,
      model: swapModel,
      type: swapType,
      isTemporary: true,
      startDate,
      endDate,
      durationDays: duration,
      daysUsed: 1,
      maintenanceSeverity: severity,
      expectedReturnDate,
      escalationId: ticket.id,
      reason: reasonText,
      assignedBy: 'Escalation Master',
      assignedAt: new Date().toISOString(),
      originalVehicle: origVehicleObj
    };
    driverRec.temporaryAssignment = {
      status: 'Active',
      isTemporary: true,
      escalationId: ticket.id,
      startDate,
      endDate,
      durationDays: duration,
      maintenanceSeverity: severity,
      expectedReturnDate,
      reason: reasonText,
      originalVehicle: origVehicleObj,
      assignedVehicle: {
        registration: swapFleetVehicle.registration,
        model: swapModel,
        type: swapType
      }
    };
    writeJsonSafe(driversDataPath, driverData);

    // Keep driver's active lease running uninterrupted and ensure continuous daily invoices
    const leaseData = readJsonSafe(leasesDataPath, { summary: {}, leases: [] });
    let activeLeaseNumber = null;
    let leaseModified = false;
    for (const l of (leaseData.leases || [])) {
      if (String(l.status || '').toLowerCase() !== 'active') continue;
      const lPhone = normalizePhone10(l.driverPhone || l.customerPhone);
      const dPhone = normalizePhone10(driverRec.phone);
      const sameDriver =
        (l.driverId && String(l.driverId).toLowerCase() === String(driverRec.id).toLowerCase()) ||
        (lPhone && dPhone && lPhone === dPhone) ||
        (String(l.driverName || l.customerName || '').trim().toLowerCase() === String(driverRec.name || '').trim().toLowerCase());
      if (sameDriver) {
        l.activeSwap = {
          escalationId: ticket.id,
          swapVehicle: swapFleetVehicle.registration,
          swapModel,
          startDate,
          endDate,
          durationDays: duration,
          leaseContinues: true
        };
        activeLeaseNumber = l.leaseNumber || l.id;
        leaseModified = true;
      }
    }
    if (leaseModified) {
      writeJsonSafe(leasesDataPath, leaseData);
    }

    // Ensure today's daily invoice is generated and billed continuously even while swapped
    try {
      reconcileDailyLeaseInvoices();
    } catch (invErr) {
      console.warn('Continuous lease invoice check warning after swap:', invErr.message);
    }

    // Record swap assignment on ticket
    ticket.swapAssignment = {
      active: true,
      vehicleRegistration: swapFleetVehicle.registration,
      vehicleModel: swapModel,
      vehicleType: swapType,
      startDate,
      endDate,
      durationDays: duration,
      daysUsed: computeSwapDaysUsed(startDate),
      originalVehicle: origPlate,
      activeLeaseNumber,
      leaseContinues: true,
      assignedAt: new Date().toISOString(),
      note
    };
    if (ticket.status === 'Open') ticket.status = 'In Review';

    const timeStr = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) + ', ' + new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
    ticket.timeline = ticket.timeline || [];
    ticket.timeline.unshift({
      time: timeStr,
      user: 'Admin',
      text: `Swapped replacement car ${swapFleetVehicle.registration} (${swapModel}) to ${driverRec.name || ticket.driver} for ${duration} day(s) (${startDate} to ${endDate}) while ${origPlate} is in maintenance.`
    });

    ensureTicketMessages(ticket);
    ticket.messages.push({
      id: `msg-swap-${Date.now()}`,
      sender: 'admin',
      senderName: `Admin (${ticket.owner || 'Fleet Ops'})`,
      type: 'text',
      text: `Replacement Car Assigned: ${origPlate} is under ${severity} maintenance (till ${expectedReturnDate}). Please drive replacement vehicle ${swapFleetVehicle.registration} (${swapModel}) for ${duration} day(s).`,
      timestamp: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
      fullTime: timeStr,
      status: 'delivered'
    });

    updateKpiCounts(data);
    saveEscalationsData(data);

    return res.json({
      success: true,
      message: `Swapped ${swapFleetVehicle.registration} to ${driverRec.name || ticket.driver} for ${duration} day(s).`,
      ticket,
      kpis: data.kpis
    });
  } catch (error) {
    console.error('Failed to swap vehicle for escalation:', error);
    return res.status(500).json({ success: false, message: 'Failed to assign swap vehicle.' });
  }
});

// POST /api/escalations/:id/resolve - Mark ticket resolved and release maintenance / swap locks if confirmed
router.post('/:id/resolve', (req, res) => {
  try {
    const data = getEscalationsData();
    const ticket = data.tickets.find(t => t.id.toUpperCase() === req.params.id.toUpperCase());

    if (!ticket) {
      return res.status(404).json({ success: false, message: 'Ticket not found' });
    }

    const {
      resolutionNote = 'Issue addressed and verified with driver.',
      driverConfirmed = true,
      releaseMaintenanceVehicle = true,
      releaseSwapVehicle = true
    } = req.body;
    const timeStr = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) + ', ' + new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });

    const releaseSummary = [];
    const fleetData = readJsonSafe(fleetDataPath, { summary: { metrics: {} }, vehicles: [] });
    const leaseData = readJsonSafe(leasesDataPath, { leases: [] });
    const driverData = readJsonSafe(driversDataPath, { drivers: [] });
    const driverRec = findMatchingDriver(driverData.drivers || [], {
      driverId: ticket.driverId,
      driverPhone: ticket.driverPhone,
      driverName: ticket.driver
    });
    let fleetTouched = false;
    let driverTouched = false;

    const origPlate = normalizePlate(ticket.swapAssignment?.originalVehicle || ticket.vehicle);
    const hasSwap = Boolean(ticket.swapAssignment?.active);
    const hasMaint = Boolean(ticket.maintenanceState?.active);

    // 1. Release original vehicle from Maintenance (At Workshop) & automatically reassign back to driver
    if ((hasMaint || hasSwap) && releaseMaintenanceVehicle && origPlate && origPlate !== 'NOT ASSIGNED') {
      const fleetVehicle = (fleetData.vehicles || []).find((v) => normalizePlate(v.registration) === origPlate);
      const hasActiveLease = (leaseData.leases || []).some(
        (l) => normalizePlate(l.vehicleRegistration) === origPlate && ['active', 'pending activation'].includes(String(l.status || '').toLowerCase())
      );
      const targetDriverName = driverRec?.name || ticket.maintenanceState?.previousDriver || ticket.driver;
      const targetDriverPhone = driverRec?.phone || ticket.maintenanceState?.previousDriverPhone || ticket.driverPhone || '';
      const shouldReassignToDriver = Boolean(targetDriverName) || hasActiveLease;

      if (fleetVehicle) {
        if (shouldReassignToDriver) {
          fleetVehicle.status = 'On Road';
          fleetVehicle.driver = targetDriverName;
          fleetVehicle.driverPhone = targetDriverPhone;
          fleetVehicle.since = `Returned to driver (${getTodayIstDateStr()})`;
        } else {
          fleetVehicle.status = ticket.maintenanceState?.previousStatus && ticket.maintenanceState.previousStatus !== 'At Workshop'
            ? ticket.maintenanceState.previousStatus
            : 'Ready to Deploy';
          fleetVehicle.since = `Released (${getTodayIstDateStr()})`;
        }
        fleetVehicle.notes = `Maintenance cleared via Escalation ${ticket.id}`;
        fleetTouched = true;
      }

      if (driverRec && shouldReassignToDriver) {
        driverRec.vehicle = {
          registration: fleetVehicle?.registration || origPlate,
          model: fleetVehicle?.model || fleetVehicle?.category || ticket.vehicleModel || driverRec.vehicle?.model || 'Fleet Vehicle',
          type: fleetVehicle?.type || driverRec.vehicle?.type || 'CNG',
          status: 'Assigned 1:1'
        };
        if (driverRec.status !== 'On Leave' && driverRec.status !== 'Suspended') {
          driverRec.status = 'On Duty';
        }
        driverTouched = true;
      }

      if (ticket.maintenanceState?.jobCardId) {
        const maintData = readJsonSafe(maintenanceDataPath, { kpis: {}, jobCards: [] });
        const job = (maintData.jobCards || []).find((j) => j.id === ticket.maintenanceState.jobCardId);
        if (job) {
          job.stageIndex = 10;
          job.stageKey = 'ready';
          job.stageName = 'Ready to Deploy';
          job.status = 'Ready to Deploy';
          job.notes = `Released when Escalation ${ticket.id} was resolved.`;
          recomputeMaintenanceKpis(maintData);
          writeJsonSafe(maintenanceDataPath, maintData);
        }
      }

      if (ticket.maintenanceState) {
        ticket.maintenanceState.active = false;
        ticket.maintenanceState.releasedAt = new Date().toISOString();
      }
      releaseSummary.push(`${origPlate} reassigned to ${targetDriverName || 'driver'}`);
    }

    // 2. Release temporary swap car & restore driver normal assignment
    if (hasSwap && releaseSwapVehicle) {
      const swapPlate = normalizePlate(ticket.swapAssignment.vehicleRegistration);
      ticket.swapAssignment.daysUsed = computeSwapDaysUsed(ticket.swapAssignment.startDate);
      ticket.swapAssignment.active = false;
      ticket.swapAssignment.releasedAt = new Date().toISOString();

      const swapHasOwnLease = (leaseData.leases || []).some(
        (l) => normalizePlate(l.vehicleRegistration) === swapPlate && ['active', 'pending activation'].includes(String(l.status || '').toLowerCase())
      );
      const swapVehicle = (fleetData.vehicles || []).find((v) => normalizePlate(v.registration) === swapPlate);
      if (swapVehicle && !swapHasOwnLease) {
        swapVehicle.status = 'Ready to Deploy';
        swapVehicle.driver = 'Unassigned';
        swapVehicle.driverPhone = '';
        swapVehicle.since = `Swap returned (${getTodayIstDateStr()})`;
        swapVehicle.notes = '';
        fleetTouched = true;
      }

      for (const d of (driverData.drivers || [])) {
        const isOwner = driverRec && d.id === driverRec.id;
        const matchToday = d.todayVehicle && (
          d.todayVehicle.escalationId === ticket.id ||
          (isOwner && normalizePlate(d.todayVehicle.registration) === swapPlate)
        );
        const matchTemp = d.temporaryAssignment && (
          d.temporaryAssignment.escalationId === ticket.id ||
          (isOwner && normalizePlate(d.temporaryAssignment.assignedVehicle?.registration) === swapPlate)
        );
        if (matchToday) {
          d.todayVehicle = null;
          driverTouched = true;
        }
        if (matchTemp) {
          d.temporaryAssignment = null;
          driverTouched = true;
        }
      }

      if (Array.isArray(leaseData.leases)) {
        let leaseCleared = false;
        for (const l of leaseData.leases) {
          if (l.activeSwap && (l.activeSwap.escalationId === ticket.id || normalizePlate(l.activeSwap.swapVehicle) === swapPlate)) {
            delete l.activeSwap;
            leaseCleared = true;
          }
        }
        if (leaseCleared) writeJsonSafe(leasesDataPath, leaseData);
      }
      releaseSummary.push(`Swap ${swapPlate} returned (${ticket.swapAssignment.daysUsed} day(s) used)`);
    }

    if (driverTouched) {
      writeJsonSafe(driversDataPath, driverData);
    }
    if (fleetTouched) {
      recomputeFleetSummaryMetrics(fleetData);
      writeJsonSafe(fleetDataPath, fleetData);
    }

    ticket.status = 'Resolved';
    ticket.sla = 'Resolved (Closed)';
    ticket.resolution = {
      note: resolutionNote,
      resolvedAt: timeStr,
      driverConfirmed: Boolean(driverConfirmed),
      releasedActions: releaseSummary
    };

    if (Array.isArray(ticket.journey) && ticket.journey.length >= 4) {
      ticket.journey[2].status = 'completed';
      ticket.journey[3].status = 'completed';
      ticket.journey[3].desc = `Resolution recorded: ${resolutionNote}. Driver confirmation: ${driverConfirmed ? 'Verified ✓' : 'Pending'}.`;
      ticket.journey[3].timestamp = timeStr;
    }

    ticket.timeline = ticket.timeline || [];
    ticket.timeline.unshift({
      time: timeStr,
      user: 'Admin',
      text: `Ticket marked as Resolved: "${resolutionNote}".${releaseSummary.length > 0 ? ` [${releaseSummary.join('; ')}]` : ''} Driver confirmed: ${driverConfirmed ? 'Yes' : 'No'}.`
    });

    updateKpiCounts(data);
    saveEscalationsData(data);

    return res.json({
      success: true,
      message: `Escalation ${ticket.id} resolved successfully.${releaseSummary.length > 0 ? ` ${releaseSummary.join(', ')}.` : ''}`,
      ticket,
      kpis: data.kpis
    });
  } catch (error) {
    console.error('Failed to resolve escalation:', error);
    res.status(500).json({ success: false, message: 'Failed to resolve ticket' });
  }
});

export default router;
