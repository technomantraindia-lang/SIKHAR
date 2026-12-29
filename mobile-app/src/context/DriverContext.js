import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { fetchProfile, fetchSummary, logoutDriver, setApiToken, setSessionExpiredHandler } from '../services/api';
import { readToken, removeToken, saveToken } from '../services/session';

const DriverContext = createContext(null);
const SYNC_AFTER_MS = 10000;

// status: 'loading' | 'signedOut' | 'signedIn' | 'offline' (a saved session, but the server was not reached)
export function DriverProvider({ children }) {
  const [status, setStatus] = useState('loading');
  const [driver, setDriver] = useState(null);
  const [summary, setSummary] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [expired, setExpired] = useState(false);
  // Replies that arrive after a sign-out belong to an older session and are ignored.
  const session = useRef(0);
  // Only the newest load may update the screen.
  const loadNumber = useRef(0);
  const loadedAt = useRef(0);

  const clear = useCallback(() => {
    session.current += 1;
    setApiToken('');
    setDriver(null);
    setSummary(null);
    setError('');
    setStatus('signedOut');
    return removeToken().catch(() => {});
  }, []);

  const load = useCallback(async () => {
    const current = session.current;
    loadNumber.current += 1;
    const number = loadNumber.current;
    loadedAt.current = Date.now();
    // The summary can charge today's rent, so the wallet balance (in the profile) is read after it.
    const [rental] = await Promise.allSettled([fetchSummary()]);
    if (current !== session.current || number !== loadNumber.current) return;
    const [profile] = await Promise.allSettled([fetchProfile()]);
    if (current !== session.current || number !== loadNumber.current) return;
    if (profile.status === 'fulfilled') setDriver(profile.value);
    if (rental.status === 'fulfilled') setSummary(rental.value);
    const failed = [profile, rental].find(result => result.status === 'rejected');
    setError(failed ? failed.reason.message : '');
    setStatus(previous => (profile.status === 'fulfilled' || previous === 'signedIn' ? 'signedIn' : 'offline'));
  }, []);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  /** Quiet reload when the driver moves to another page, so changes made by the office show up. */
  const sync = useCallback(() => {
    if (Date.now() - loadedAt.current > SYNC_AFTER_MS) load();
  }, [load]);

  const start = useCallback(async () => {
    setStatus('loading');
    const saved = await readToken().catch(() => null);
    if (!saved) return setStatus('signedOut');
    setApiToken(saved);
    return load();
  }, [load]);

  useEffect(() => {
    setSessionExpiredHandler(() => {
      setExpired(true);
      clear();
    });
    start();
  }, [clear, start]);

  useEffect(() => {
    if (status !== 'signedIn') return undefined;
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') load(); });
    return () => subscription.remove();
  }, [status, load]);

  const signIn = useCallback(async ({ token, user }) => {
    session.current += 1;
    setApiToken(token);
    // Without storage the driver still gets in, but has to sign in again next time.
    await saveToken(token).catch(() => {});
    setExpired(false);
    setDriver(user);
    setStatus('signedIn');
    load();
  }, [load]);

  const signOut = useCallback(() => {
    // Signing out must work offline too, so the server is only informed.
    logoutDriver().catch(() => {});
    setExpired(false);
    return clear();
  }, [clear]);

  const value = useMemo(
    () => ({ status, driver, summary, refreshing, error, expired, refresh, sync, retry: start, signIn, signOut }),
    [status, driver, summary, refreshing, error, expired, refresh, sync, start, signIn, signOut]
  );
  return <DriverContext.Provider value={value}>{children}</DriverContext.Provider>;
}

export const useDriver = () => useContext(DriverContext);
