import { getTodayDateOnly, toDateOnly } from './dates.js';

// A document stays valid through its expiry date. The stored status goes stale as days pass,
// so it is worked out from the date every time.
export function withLiveValidity(document) {
  const expiry = toDateOnly(document?.expiryDate);
  if (!expiry) return document;
  const daysRemaining = Math.round((Date.parse(expiry) - Date.parse(getTodayDateOnly())) / 86400000);
  const status = daysRemaining < 0 ? 'Breached' : daysRemaining <= 30 ? 'Expiring Soon' : 'Valid';
  return { ...document, daysRemaining, status };
}
