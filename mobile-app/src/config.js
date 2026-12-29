// Address of the Sikhar Fleet backend (the same one the website uses).
// For local development set EXPO_PUBLIC_API_URL in mobile-app/.env, see README.md.
export const SERVER_URL = (process.env.EXPO_PUBLIC_API_URL || 'https://sikharfleet.com').replace(/\/+$/, '');
export const API_BASE = `${SERVER_URL}/api`;
export const HUB_PHONE = '+919818778654';
