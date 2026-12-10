import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { HealthInfo, PublicSettings, SourceInfo } from '../../../shared/api';
import { api } from '../lib/api';

export interface ToastItem {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'error';
}

interface AppContextValue {
  settings: PublicSettings;
  health: HealthInfo | null;
  sources: SourceInfo[];
  booting: boolean;
  online: boolean;
  toasts: ToastItem[];
  refreshSources: () => Promise<void>;
  refreshHealth: () => Promise<void>;
  patchSettings: (patch: Partial<PublicSettings>) => Promise<void>;
  notify: (message: string, tone?: ToastItem['tone']) => void;
  dismissToast: (id: number) => void;
}

const DEFAULT_SETTINGS: PublicSettings = {
  siteName: '极光影视',
  tagline: '把散落的片源，收进一束光。',
  playback: {
    preferProxy: true,
    autoPlayNext: true,
    rememberProgress: true,
    seekStep: 10,
  },
  imageProxy: true,
  ambientLight: true,
  autoUpdateSources: true,
};

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<PublicSettings>(DEFAULT_SETTINGS);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [sources, setSources] = useState<SourceInfo[]>([]);
  const [booting, setBooting] = useState(true);
  const [online, setOnline] = useState(true);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastId = useRef(0);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const notify = useCallback(
    (message: string, tone: ToastItem['tone'] = 'info') => {
      const id = ++toastId.current;
      setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
      window.setTimeout(() => dismissToast(id), tone === 'error' ? 5200 : 3000);
    },
    [dismissToast],
  );

  const refreshSources = useCallback(async () => {
    try {
      const list = await api.sources();
      setSources(list);
      setOnline(true);
    } catch (error) {
      setOnline(false);
      throw error;
    }
  }, []);

  const refreshHealth = useCallback(async () => {
    try {
      setHealth(await api.health());
      setOnline(true);
    } catch {
      setOnline(false);
    }
  }, []);

  const patchSettings = useCallback(async (patch: Partial<PublicSettings>) => {
    const next = await api.patchSettings(patch);
    setSettings(next);
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [nextSettings, nextSources, nextHealth] = await Promise.all([
          api.settings(),
          api.sources(),
          api.health(),
        ]);
        if (!alive) return;
        setSettings(nextSettings);
        setSources(nextSources);
        setHealth(nextHealth);
        setOnline(true);
      } catch {
        if (alive) setOnline(false);
      } finally {
        if (alive) setBooting(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const value = useMemo<AppContextValue>(
    () => ({
      settings,
      health,
      sources,
      booting,
      online,
      toasts,
      refreshSources,
      refreshHealth,
      patchSettings,
      notify,
      dismissToast,
    }),
    [settings, health, sources, booting, online, toasts, refreshSources, refreshHealth, patchSettings, notify, dismissToast],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const value = useContext(AppContext);
  if (!value) throw new Error('useApp must be used inside AppProvider');
  return value;
}
