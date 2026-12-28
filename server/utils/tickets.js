import { getTodayDateOnly } from './dates.js';
import { nextSequence } from './ids.js';
import { normalizePlate } from './plates.js';

const SLA_MINUTES = { P1: 60, P2: 240, P3: 1440 };

export function ticketTimeLabel() {
  const now = new Date();
  return `${now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}, ${now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}`;
}

function formatMinutes(minutes) {
  if (minutes >= 1440) return `${Math.floor(minutes / 1440)}d ${Math.floor((minutes % 1440) / 60)}h`;
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m` : `${minutes}m`;
}

export function isClosedTicket(ticket) {
  return ticket.status === 'Resolved' || ticket.status === 'Closed';
}

// Counts the response time down from when the ticket was raised.
export function updateSla(ticket) {
  const created = Date.parse(ticket.createdAt);
  if (isClosedTicket(ticket) || Number.isNaN(created)) return ticket;
  const limit = SLA_MINUTES[ticket.priority] || SLA_MINUTES.P2;
  const left = limit - Math.floor((Date.now() - created) / 60000);
  ticket.slaBreached = left < 0;
  ticket.sla = left < 0 ? `Breached by ${formatMinutes(-left)}` : `${formatMinutes(left)} remaining`;
  return ticket;
}

export function updateTicketKpis(data) {
  const tickets = (data.tickets || []).map(updateSla);
  const today = getTodayDateOnly();
  data.kpis = {
    openTickets: tickets.filter(t => ['Open', 'In Review', 'Waiting for Driver'].includes(t.status)).length,
    p1Critical: tickets.filter(t => t.priority === 'P1' && !isClosedTicket(t)).length,
    slaBreached: tickets.filter(t => t.slaBreached && !isClosedTicket(t)).length,
    resolvedToday: tickets.filter(t => isClosedTicket(t) && t.resolvedOn === today).length,
    avgResolution: data.kpis?.avgResolution || '2h 18m'
  };
}

// Adds a complete ticket to the list. Used by the ticket desk, the driver app and trip disputes.
export function createTicket(data, {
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
  maintenanceType = null,
  linkedRecords = {}
}) {
  data.tickets = data.tickets || [];
  const id = `ESC-${nextSequence(data.tickets.map(t => t.id), /^ESC-(\d+)$/, 1025)}`;
  const finalOwner = owner === 'Auto Assign' ? (team === 'Finance' ? 'Priya' : team === 'Driver Support' ? 'Rahul' : 'Mohit') : owner;
  const time = ticketTimeLabel();
  const plate = normalizePlate(vehicle);
  const fromDriver = String(source || '').toLowerCase().includes('driver');

  const ticket = {
    id,
    driver,
    driverId: driverId || undefined,
    driverPhone: driverPhone || '',
    vehicle: plate || 'Not assigned',
    vehicleModel: vehicleModel || 'Fleet Vehicle',
    category,
    priority,
    status: 'Open',
    owner: finalOwner,
    team,
    createdAt: new Date().toISOString(),
    location: location || 'Gurgaon Yard',
    problem,
    impact: impact || (maintenanceType ? `${maintenanceType} Maintenance / Repair Ticket raised.` : 'Operational review initiated.'),
    source,
    maintenanceType,
    evidence: [],
    messages: [
      {
        id: `msg-init-${id}`,
        sender: fromDriver ? 'driver' : 'admin',
        senderName: fromDriver ? `Driver: ${driver}` : `Admin (${finalOwner})`,
        type: 'text',
        text: fromDriver
          ? `[Vehicle: ${plate || 'Not specified'}${maintenanceType ? ` · ${maintenanceType} Issue` : ''}] ${problem}`
          : `Escalation logged for ${driver} (${plate || 'No vehicle'}): ${problem}`,
        timestamp: time.split(', ')[1],
        fullTime: time,
        status: 'delivered'
      }
    ],
    journey: [
      {
        step: 1,
        title: 'Raise and triage',
        desc: `Ticket raised from ${source}. Triaged to ${priority} (${team}).`,
        status: 'completed',
        timestamp: time,
        actor: fromDriver ? driver : 'Admin'
      },
      {
        step: 2,
        title: 'Assign and respond',
        desc: `Routed to ${team}; assigned to ${finalOwner}. SLA timer started.`,
        status: 'completed',
        timestamp: time,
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
    linkedRecords: { vehicle: plate || undefined, ...linkedRecords },
    timeline: [
      {
        time,
        user: fromDriver ? `${driver} (Driver App)` : 'Admin',
        text: `Ticket ${id} created for ${driver} (${plate || 'No vehicle'}) under category "${category}"${maintenanceType ? ` [${maintenanceType} Maintenance]` : ''}.`
      }
    ]
  };
  updateSla(ticket);
  data.tickets.unshift(ticket);
  updateTicketKpis(data);
  return ticket;
}
