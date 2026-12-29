const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

// Makes every text inside a record safe to place in an HTML page that is built as a string.
export function escapeHtml(value) {
  if (typeof value === 'string') return value.replace(/[&<>"']/g, char => ENTITIES[char]);
  if (Array.isArray(value)) return value.map(escapeHtml);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, escapeHtml(item)]));
  }
  return value;
}
