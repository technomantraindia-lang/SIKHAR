export function normalizePlate(value) {
  return String(value || '').trim().toUpperCase().replace(/\s+/g, '');
}

// Finds a vehicle by registration number or ID, ignoring spaces and letter case.
export function findVehicle(vehicles, idOrPlate) {
  const wanted = normalizePlate(idOrPlate);
  if (!wanted) return undefined;
  return (vehicles || []).find(v => normalizePlate(v.registration) === wanted || normalizePlate(v.id) === wanted);
}
