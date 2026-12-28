export function normalizePhone10(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

// Phone first, then driver ID, then name. Driver IDs have been reused,
// so when both sides have a phone number the phone alone decides.
export function matchesDriver(driver, record) {
  if (!driver || !record) return false;
  const driverPhone = normalizePhone10(driver.phone);
  const recordPhone = normalizePhone10(record.driverPhone || record.customerPhone || record.phone);
  if (driverPhone && recordPhone) return driverPhone === recordPhone;

  const driverId = String(driver.id || '').trim().toLowerCase();
  if (driverId && [record.driverId, record.customerId].some(id => String(id || '').trim().toLowerCase() === driverId)) return true;

  const driverName = String(driver.name || '').trim().toLowerCase();
  const recordName = String(record.driverName || record.customerName || record.driver || record.name || '').trim().toLowerCase();
  return Boolean(driverName && recordName && driverName === recordName);
}
