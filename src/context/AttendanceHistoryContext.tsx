import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { HistorySnapshot } from '../types';
import { useApp } from './AppContext';
import { fetchAttendanceHistory } from '../services/api';
import { loadHistory, saveHistory } from '../services/storage';

interface HistoryContextValue {
  snapshot: HistorySnapshot | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  ensureLoaded: () => void;
}
const Context = createContext<HistoryContextValue | null>(null);

/** Mounted only inside the authenticated shell. One shared, organization-scoped snapshot. */
export function AttendanceHistoryProvider({ children }: { children: ReactNode }) {
  const { orgConfig, isOnline, isLive, username, syncStatus } = useApp();
  const [snapshot, setSnapshot] = useState(() => loadHistory(orgConfig.scriptUrl));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requested = useRef(false);
  const busy = useRef(false);
  const refreshAgain = useRef(false);
  const refreshTrigger = useRef({ isOnline, lastSyncedAt: syncStatus.lastSyncedAt });
  const mounted = useRef(true);
  const generation = useRef(0);
  const connection = useRef(orgConfig.scriptUrl);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const refresh = useCallback(async function refreshHistory() {
    if (busy.current) { refreshAgain.current = true; return; }
    if (!isLive || !username) return;
    if (!isOnline) { setError('Offline. Showing saved history if available; connect to refresh.'); return; }
    const current = ++generation.current;
    busy.current = true;
    setLoading(true);
    setError(null);
    try {
      const next = await fetchAttendanceHistory(orgConfig);
      if (!mounted.current || current !== generation.current) return;
      setSnapshot(next);
      if (!saveHistory(next)) setError('History loaded, but could not be saved for offline use on this device.');
    } catch (err) {
      if (mounted.current && current === generation.current) setError(err instanceof Error ? err.message : 'Could not load attendance history.');
    } finally {
      busy.current = false;
      if (mounted.current && current === generation.current) {
        setLoading(false);
        if (refreshAgain.current) { refreshAgain.current = false; void refreshHistory(); }
      }
    }
  }, [orgConfig.scriptUrl, orgConfig.apiKey, isOnline, isLive, username]);

  const ensureLoaded = useCallback(() => {
    if (requested.current) return;
    requested.current = true;
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (connection.current !== orgConfig.scriptUrl) {
      generation.current++;
      connection.current = orgConfig.scriptUrl;
      requested.current = false;
      setSnapshot(loadHistory(orgConfig.scriptUrl));
      setError(null);
    }
  }, [orgConfig.scriptUrl]);
  useEffect(() => {
    const previous = refreshTrigger.current;
    const reconnected = isOnline && !previous.isOnline;
    const newlySynced = !!syncStatus.lastSyncedAt && syncStatus.lastSyncedAt !== previous.lastSyncedAt;
    refreshTrigger.current = { isOnline, lastSyncedAt: syncStatus.lastSyncedAt };
    if (requested.current && (reconnected || newlySynced)) void refresh();
  }, [isOnline, syncStatus.lastSyncedAt, refresh]);

  return <Context.Provider value={{ snapshot, loading, error, refresh, ensureLoaded }}>{children}</Context.Provider>;
}

export function useAttendanceHistory() {
  const value = useContext(Context);
  if (!value) throw new Error('Attendance history requires its provider');
  useEffect(() => value.ensureLoaded(), [value.ensureLoaded]);
  return value;
}
