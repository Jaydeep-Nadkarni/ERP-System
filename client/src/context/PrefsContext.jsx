import { Fragment, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MotionConfig } from 'framer-motion';
import { get, put } from '../services/api';
import { useAuth } from './AuthContext';

/** Personal preferences — saved on the user's account (and cached on this device). */
export const DEFAULT_PREFS = {
  askAi: true, // show the floating Ask AI button (if the administrator allows it)
  density: 'comfortable', // comfortable | compact tables
  fontScale: 100, // % of the base font size
  pageSize: 50, // default rows per page in long lists
  landing: '/', // page opened after sign-in
  stickers: true, // Anjali Pink stickers
  motion: true, // animations
  dashboardHidden: [], // Overview widgets the user switched off
  dashboardOrder: [], // Overview widget order
  pinned: [], // pages pinned to the top of the sidebar
  sidebarHidden: [], // sidebar pages the user hid
  numberStyle: 'indian', // indian (1,00,000) | international (100,000)
  dateFormat: 'DD MMM YYYY',
};

const PrefsContext = createContext({ prefs: DEFAULT_PREFS, setPref: () => {}, setPrefs: () => {}, meta: {} });
const LS = 'erp.prefs';

export function PrefsProvider({ children }) {
  const { user } = useAuth();
  const [prefs, setState] = useState(() => {
    try { return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(LS) || '{}') }; } catch { return DEFAULT_PREFS; }
  });
  window.__erpNumberLocale = prefs.numberStyle === 'international' ? 'en-US' : 'en-IN';
  window.__erpDateFormat = prefs.dateFormat || 'DD MMM YYYY';
  const timer = useRef(null);
  const pending = useRef({});

  // the account copy wins when the user signs in (preferences follow the user between computers)
  useEffect(() => {
    if (user?.preferences && Object.keys(user.preferences).length) setState((p) => ({ ...p, ...user.preferences }));
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    localStorage.setItem(LS, JSON.stringify(prefs));
    const root = document.documentElement;
    root.style.fontSize = prefs.fontScale && prefs.fontScale !== 100 ? `${prefs.fontScale}%` : '';
    root.dataset.density = prefs.density;
    root.classList.toggle('no-motion', prefs.motion === false);
    root.classList.toggle('no-stickers', prefs.stickers === false);
    window.__erpNumberLocale = prefs.numberStyle === 'international' ? 'en-US' : 'en-IN';
    window.__erpDateFormat = prefs.dateFormat || 'DD MMM YYYY';
  }, [prefs]);

  const setPrefs = useCallback((patch) => {
    setState((p) => ({ ...p, ...patch }));
    if (!user) return;
    pending.current = { ...pending.current, ...patch };
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const body = pending.current; pending.current = {};
      put('/auth/preferences', body).catch(() => {});
    }, 600);
  }, [user]);
  const setPref = useCallback((key, value) => setPrefs({ [key]: value }), [setPrefs]);

  // system-wide switches set by the administrator
  const metaQ = useQuery({ queryKey: ['meta', 'info'], queryFn: () => get('/meta'), staleTime: 60_000, retry: false, enabled: !!user });
  const meta = metaQ.data || {};

  const value = useMemo(() => ({ prefs, setPref, setPrefs, meta }), [prefs, setPref, setPrefs, meta]);
  return <PrefsContext.Provider value={value}><MotionConfig reducedMotion={prefs.motion === false ? 'always' : 'user'}><Fragment key={`${prefs.numberStyle}|${prefs.dateFormat}`}>{children}</Fragment></MotionConfig></PrefsContext.Provider>;
}

export const usePrefs = () => useContext(PrefsContext);
/** Ask AI is visible only when the system allows it AND the user has not hidden it. */
export const useAskAiVisible = () => {
  const { prefs, meta } = usePrefs();
  return meta.ai?.askButton !== false && meta.ai?.enabled !== false && prefs.askAi !== false;
};
