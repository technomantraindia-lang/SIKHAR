const COLUMNS = {
  partnerTripId: ['partnertripid', 'tripid', 'orderid', 'rapidoorderid'],
  source: ['source', 'platform', 'partner'],
  vehicle: ['vehicle', 'vehiclenumber', 'registration', 'vehicleno'],
  driver: ['driver', 'drivername', 'captain', 'captainname'],
  driverPhone: ['driverphone', 'phone', 'mobile', 'captainphone'],
  pickupLocation: ['pickup', 'pickuplocation', 'from'],
  dropLocation: ['drop', 'droplocation', 'to'],
  startTime: ['starttime', 'date', 'tripdate'],
  endTime: ['endtime'],
  distanceKm: ['distancekm', 'distance'],
  grossFare: ['grossfare', 'fare', 'tripfare', 'gross'],
  tollTax: ['tolltax', 'toll', 'tollcharges'],
  partnerFee: ['partnerfee', 'commission', 'platformfee'],
  status: ['status']
};
const NUMBERS = ['distanceKm', 'grossFare', 'tollTax', 'partnerFee'];

function parseRows(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') { row.push(cell); cell = ''; }
    else if (char === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (char !== '\r') cell += char;
  }
  row.push(cell);
  rows.push(row);
  return rows.filter(cells => cells.some(value => value.trim()));
}

// Reads a partner statement saved as CSV. Vehicle, driver and fare columns are required.
export function parseTripStatement(text) {
  const [header = [], ...rows] = parseRows(String(text).replace(/^\uFEFF/, ''));
  const names = header.map(name => name.toLowerCase().replace(/[^a-z]/g, ''));
  const positions = Object.fromEntries(
    Object.entries(COLUMNS).map(([field, aliases]) => [field, names.findIndex(name => aliases.includes(name))])
  );
  const missing = [['vehicle', 'Vehicle'], ['driver', 'Driver'], ['grossFare', 'Gross Fare']]
    .filter(([field]) => positions[field] < 0)
    .map(([, label]) => label);
  if (missing.length) throw new Error(`The file has no column for: ${missing.join(', ')}.`);
  if (rows.length === 0) throw new Error('The file has no trips.');

  return rows.map(cells => {
    const trip = {};
    Object.entries(positions).forEach(([field, position]) => {
      const value = position >= 0 ? String(cells[position] || '').trim() : '';
      if (value) trip[field] = NUMBERS.includes(field) ? Number(value.replace(/[^0-9.-]/g, '')) || 0 : value;
    });
    return trip;
  });
}
