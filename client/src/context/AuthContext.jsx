import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { get, post, setUnauthorizedHandler, tokenStore } from '../services/api';
import { signInWithPasskey } from '../services/passkey';

const SIGNED_OUT = 'erp.signedOut'; // set by "Sign out": do not ask for the fingerprint again by itself

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [passwordLogin, setPasswordLogin] = useState(false); // just signed in with a password on a remembered computer
  const qc = useQueryClient();

  const clear = useCallback(() => {
    tokenStore.clear();
    setUser(null);
    qc.clear();
  }, [qc]);

  useEffect(() => {
    setUnauthorizedHandler(clear);
    if (!tokenStore.get()) { setLoading(false); return; }
    get('/auth/me').then(setUser).catch(clear).finally(() => setLoading(false));
  }, [clear]);

  const accept = useCallback((res, remember) => {
    tokenStore.set(res.token, remember);
    sessionStorage.removeItem(SIGNED_OUT);
    setUser(res.user);
    return res.user;
  }, []);

  const login = useCallback(async (username, password, remember) => {
    const res = await post('/auth/login', { username, password });
    setPasswordLogin(!!remember);
    return accept(res, remember);
  }, [accept]);

  const loginWithFingerprint = useCallback(async () => accept(await signInWithPasskey(), true), [accept]);
  const clearPasswordLogin = useCallback(() => setPasswordLogin(false), []);

  const logout = useCallback(async () => {
    try { await post('/auth/logout'); } catch { /* token may already be invalid */ }
    sessionStorage.setItem(SIGNED_OUT, '1');
    setPasswordLogin(false);
    clear();
  }, [clear]);

  const refresh = useCallback(() => get('/auth/me').then(setUser), []);

  const can = useCallback((...perms) => {
    if (!user) return false;
    if (user.permissions.includes('*')) return true;
    return perms.some((p) => user.permissions.includes(p));
  }, [user]);

  const value = useMemo(() => ({ user, loading, login, loginWithFingerprint, passwordLogin, clearPasswordLogin, logout, refresh, can }), [user, loading, login, loginWithFingerprint, passwordLogin, clearPasswordLogin, logout, refresh, can]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** True when the login page may ask for the fingerprint by itself (session expired, not signed out by hand). */
export const mayAutoPrompt = () => !sessionStorage.getItem(SIGNED_OUT);

export const useAuth = () => useContext(AuthContext);
/** Returns true when the user holds ANY of the permissions. UI hint only — the API enforces. */
export const useCan = (...perms) => useAuth().can(...perms);
