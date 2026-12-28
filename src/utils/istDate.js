// Calendar date in India as YYYY-MM-DD. toISOString() alone gives yesterday until 5:30 in the morning.
export function istDateOnly(date = new Date()) {
  return new Date(date.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
