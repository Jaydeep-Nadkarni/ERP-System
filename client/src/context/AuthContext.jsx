import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { get, post, setUnauthorizedHandler, tokenStore } from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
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

  const login = useCallback(async (username, password, remember) => {
    const res = await post('/auth/login', { username, password });
    tokenStore.set(res.token, remember);
    setUser(res.user);
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    try { await post('/auth/logout'); } catch { /* token may already be invalid */ }
    clear();
  }, [clear]);

  const refresh = useCallback(() => get('/auth/me').then(setUser), []);

  const can = useCallback((...perms) => {
    if (!user) return false;
    if (user.permissions.includes('*')) return true;
    return perms.some((p) => user.permissions.includes(p));
  }, [user]);

  const value = useMemo(() => ({ user, loading, login, logout, refresh, can }), [user, loading, login, logout, refresh, can]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
/** Returns true when the user holds ANY of the permissions. UI hint only — the API enforces. */
export const useCan = (...perms) => useAuth().can(...perms);
