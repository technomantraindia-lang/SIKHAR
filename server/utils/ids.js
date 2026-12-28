let lastStamp = 0;

// Short suffix for IDs such as INV-26-MJQ2K3F1. It is a full timestamp in base 36 that
// always moves forward, so two records never share an ID (the last digits of the clock repeat).
export function uniqueSuffix() {
  lastStamp = Math.max(Date.now(), lastStamp + 1);
  return lastStamp.toString(36).toUpperCase();
}

// Next number after the highest one in use, so a deleted record never causes a repeat.
export function nextSequence(ids, pattern, floor = 0) {
  return (ids || []).reduce((highest, id) => {
    const match = String(id || '').match(pattern);
    return match ? Math.max(highest, Number(match[1])) : highest;
  }, floor) + 1;
}
