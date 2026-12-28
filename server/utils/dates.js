// Calendar dates in this system are India dates (IST, UTC+5:30), whatever timezone the server uses.

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const MONTHS = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };

// Returns YYYY-MM-DD, or '' when the value holds no date.
export function toDateOnly(value) {
  if (!value) return '';
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? '' : new Date(value.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
  }
  const str = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  if (/^\d{4}-\d{2}-\d{2}T/.test(str) && (str.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(str))) {
    const parsed = new Date(str);
    if (!Number.isNaN(parsed.getTime())) {
      return new Date(parsed.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
    }
  }
  const isoMatch = str.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) return isoMatch[1];
  const dmyMatch = str.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})/);
  if (dmyMatch) {
    const mon = MONTHS[dmyMatch[2].slice(0, 3).toLowerCase()];
    if (mon) return `${dmyMatch[3]}-${mon}-${String(dmyMatch[1]).padStart(2, '0')}`;
  }
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return '';
  return new Date(parsed.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function getTodayDateOnly() {
  return new Date(Date.now() + IST_OFFSET_MS).toISOString().slice(0, 10);
}
